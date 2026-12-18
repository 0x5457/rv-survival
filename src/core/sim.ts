// SimHost: deterministic fixed-step driver, scheduler table, command handling.
import { DT, SIM_HZ } from './constants';
import { createRoadSampler } from './systems/terrain';
import type { RoadSampler } from './systems/terrain';
import type { SimContext } from './context';
import type { WorldState, Command, DomainEvent, TickReport } from './types';
import { stepPhysics } from './systems/physics';
import { stepConduits, leakingEdges } from './systems/conduits';
import { stepPower } from './systems/power';
import { stepElements } from './systems/elements';
import { stepThermal } from './systems/thermal';
import { stepHazards } from './systems/hazards';
import { stepCrewAI, stepCrewLocomotion, stepCrewNeeds, stepCrewWork } from './systems/crew';
import { stepWorldMeta } from './systems/world';
import { cellIdx, clamp } from './grid-utils';
import { T } from './tuning';
import { MODULE_DEFS } from './data';
import { canPlaceModule, placeModule, removeMachine, moveMachine, toggleWireEdge, togglePipeEdge } from './build';

export { SIM_HZ };

/** Reset transient caches after load. All persistent fields are plain JSON and stay as-is. */
export function rebuildCaches(world: WorldState): void {
  world.power.faults = [];
  world.power.circuits = [];
  if (!world.elements.conductiveL || world.elements.conductiveL.length !== world.elements.w * world.elements.h) {
    world.elements.conductiveL = new Array(world.elements.w * world.elements.h).fill(0);
  }
  world.taskBoard.tasks = world.taskBoard.tasks ?? [null];
  world.taskBoard.dedupe = world.taskBoard.dedupe ?? {};
}

function reject(ctx: SimContext, cmd: Command, reason: string): void {
  ctx.emit({ type: 'commandRejected', command: cmd, reason });
}
function ack(ctx: SimContext, cmd: Command): void {
  ctx.emit({ type: 'commandAck', command: cmd });
}

/** Applies one command at tick start. Invalid commands are rejected (state untouched) and an event is emitted. */
export function applyCommand(world: WorldState, cmd: Command, ctx: SimContext): boolean {
  const veh = world.vehicle;
  switch (cmd.type) {
    case 'setCruiseSpeed': {
      veh.cruise.targetMps = clamp(cmd.mps, T.cruiseMinMps, T.cruiseMaxMps);
      ack(ctx, cmd);
      return true;
    }
    case 'cruiseOn': {
      if (veh.mode === 'parked') { reject(ctx, cmd, '驻车状态下无法开启巡航'); return false; }
      if (veh.gear === 'R' || veh.gear === 'N') { reject(ctx, cmd, '空挡或倒挡无法定速巡航，请先切回 D/L 挡'); return false; }
      if (!veh.engine.running) { reject(ctx, cmd, '引擎未运转'); return false; }
      veh.cruise.enabled = true;
      ack(ctx, cmd);
      return true;
    }
    case 'cruiseOff': {
      veh.cruise.enabled = false;
      ack(ctx, cmd);
      return true;
    }
    case 'holdBrake': {
      veh.manualBrake = cmd.down ? 1 : 0;
      ack(ctx, cmd);
      return true;
    }
    case 'setGear': {
      if (veh.mode === 'parked') { reject(ctx, cmd, '驻车时请先收回支腿再换挡'); return false; }
      veh.gear = cmd.gear;
      if (cmd.gear === 'R' || cmd.gear === 'N') veh.cruise.enabled = false;
      ack(ctx, cmd);
      return true;
    }
    case 'cycleGear': {
      if (veh.mode === 'parked') { reject(ctx, cmd, '驻车时请先收回支腿再换挡'); return false; }
      const next = veh.gear === 'L' ? 'D' : 'L';
      veh.gear = next;
      ack(ctx, cmd);
      return true;
    }
    case 'chooseFork': {
      reject(ctx, cmd, '当前路段没有岔路');
      return false;
    }
    case 'toggleValve': {
      if (cmd.valveKind === 'pipe') {
        const e = world.pipes.edges[cmd.edgeId];
        if (!e || !e.valve) { reject(ctx, cmd, '找不到该手动阀'); return false; }
        e.valve.open = !e.valve.open;
        ctx.emit({ type: 'valveChanged', valveKind: 'pipe', edgeId: e.id, open: e.valve.open });
        ack(ctx, cmd);
        return true;
      }
      const he = world.thermal.edges.find((e) => e.id === cmd.edgeId && e.valve);
      if (!he || !he.valve) { reject(ctx, cmd, '找不到该热管阀'); return false; }
      he.valve.open = !he.valve.open;
      ctx.emit({ type: 'valveChanged', valveKind: 'heat', edgeId: he.id, open: he.valve.open });
      ack(ctx, cmd);
      return true;
    }
    case 'toggleBreaker':
    case 'resetBreaker': {
      const m = world.machines[cmd.machineId];
      if (!m || !m.breaker) { reject(ctx, cmd, '找不到主断路器'); return false; }
      const br = m.breaker;
      const shouldClose = cmd.type === 'resetBreaker' ? true : !br.closed;
      if (shouldClose) {
        const comp = world.power.cellCircuit[cellIdx(m.x, m.y, world.grid.w)] ?? 0;
        if (world.power.faults.some((f) => f.circuitId === comp)) {
          reject(ctx, cmd, '回路仍有短路故障，请先断开排查');
          return false;
        }
        br.closed = true;
        br.tripped = false;
        br.tripIntegrator = 0;
        m.flags.awaitReset = false;
        ctx.emit({ type: 'breakerChanged', machineId: m.id, closed: true, tripped: false });
      } else {
        br.closed = false;
        br.tripped = false;
        br.tripIntegrator = 0;
        m.flags.awaitReset = false;
        ctx.emit({ type: 'breakerChanged', machineId: m.id, closed: false, tripped: false });
      }
      ack(ctx, cmd);
      return true;
    }
    case 'setJackTarget':
    case 'toggleJack': {
      const deployed = cmd.type === 'toggleJack' ? !(veh.jacks.target === 'deployed' || veh.mode === 'parked') : cmd.deployed;
      if (deployed) {
        if (veh.mode === 'parked') { ack(ctx, cmd); return true; }
        if (Math.abs(veh.vx) > 0.5) { reject(ctx, cmd, '请先刹停（车速 < 2 km/h）再展开支腿'); return false; }
        veh.jacks.target = 'deployed';
      } else {
        if (veh.mode === 'driving') { reject(ctx, cmd, '尚未驻车，无需收回支腿'); return false; }
        veh.jacks.target = 'stowed';
      }
      ack(ctx, cmd);
      return true;
    }
    case 'relocateBallast': {
      if (veh.mode !== 'parked') { reject(ctx, cmd, '只能在驻车时搬移压舱物'); return false; }
      const it = world.items[cmd.itemId];
      if (!it) { reject(ctx, cmd, '找不到要搬移的物品'); return false; }
      const toCell = cmd.toCell;
      if (toCell < 0 || toCell >= world.grid.w * world.grid.h) { reject(ctx, cmd, '目标格无效'); return false; }
      const ty = Math.floor(toCell / world.grid.w);
      if (ty !== 0 || world.grid.machineAt[toCell] !== 0) { reject(ctx, cmd, '只能放在空的地板格上'); return false; }
      for (const other of world.items) {
        if (other && other.id !== it.id && other.cell === toCell) { reject(ctx, cmd, '该位置已有物品'); return false; }
      }
      it.cell = toCell;
      ctx.emit({ type: 'ballastMoved', itemId: it.id, cell: toCell });
      ack(ctx, cmd);
      return true;
    }
    case 'sprayFire': {
      const cd = typeof world.flags.fireSprayCooldownS === 'number' ? world.flags.fireSprayCooldownS : 0;
      if (cd > 0) { reject(ctx, cmd, `灭火器冷却中（${cd.toFixed(1)}s）`); return false; }
      const fires = world.hazards.fires;
      let cell = cmd.cell;
      if (cell === undefined || !fires[String(cell)]) {
        let best = -1; let bestI = -1;
        for (const k of Object.keys(fires)) {
          const f = fires[k];
          if (f && f.intensity > bestI) { bestI = f.intensity; best = Number(k); }
        }
        cell = best;
      }
      const fc = fires[String(cell)];
      if (cell < 0 || !fc) { reject(ctx, cmd, '没有可扑灭的明火'); return false; }
      fc.intensity = Math.max(0, fc.intensity - T.fireSprayCut);
      world.flags.fireSprayCooldownS = T.fireSprayCooldownS;
      ctx.emit({ type: 'fireSprayed', cell, hit: true, cooldownS: T.fireSprayCooldownS });
      if (fc.intensity <= 0.02) {
        delete fires[String(cell)];
        ctx.emit({ type: 'fireOut', cell });
      }
      return true;
    }
    case 'startPump': {
      if (veh.mode !== 'parked' || !world.route.arrivedPoiId) { reject(ctx, cmd, '需要在芦湾营地驻车后才能抽水'); return false; }
      const tank = world.machines.find((m) => m && m.kind === 'waterTank' && m.tank)?.tank;
      if (!tank) { reject(ctx, cmd, '没有净水箱'); return false; }
      if (tank.kg >= tank.capacityKg - 0.01) { reject(ctx, cmd, '净水箱已经加满了'); return false; }
      if (world.scenario.pump) {
        world.scenario.pump.running = true;
        world.scenario.pump.active = true;
      }
      ctx.emit({ type: 'pumpStarted' });
      ack(ctx, cmd);
      return true;
    }
    case 'buildModule': {
      if (veh.mode !== 'parked') { reject(ctx, cmd, '只能在驻车时改装：先刹停并按 J 展开支腿'); return false; }
      const def = MODULE_DEFS[cmd.defId];
      if (!def) { reject(ctx, cmd, '未知的设备类型'); return false; }
      const chk = canPlaceModule(world, cmd.defId, cmd.x, cmd.y);
      if (!chk.ok) { reject(ctx, cmd, chk.reason); return false; }
      placeModule(world, cmd.defId, cmd.x, cmd.y);
      ctx.emit({ type: 'buildChanged', action: 'place', label: `已放置 ${def.name}（${def.massKg} kg）` });
      ack(ctx, cmd);
      return true;
    }
    case 'removeModule': {
      if (veh.mode !== 'parked') { reject(ctx, cmd, '只能在驻车时改装：先刹停并按 J 展开支腿'); return false; }
      const m = world.machines[cmd.machineId];
      if (!m) { reject(ctx, cmd, '找不到要拆除的设备'); return false; }
      const removedKg = Math.round(m.massKg + (m.tank?.kg ?? 0));
      removeMachine(world, cmd.machineId);
      ctx.emit({ type: 'buildChanged', action: 'remove', label: `已拆除 ${m.name}（-${removedKg} kg）` });
      ack(ctx, cmd);
      return true;
    }
    case 'moveModule': {
      if (veh.mode !== 'parked') { reject(ctx, cmd, '只能在驻车时改装：先刹停并按 J 展开支腿'); return false; }
      const m = world.machines[cmd.machineId];
      if (!m) { reject(ctx, cmd, '找不到要移动的设备'); return false; }
      const chk = canPlaceModule(world, m.defId, cmd.x, cmd.y, m.id);
      if (!chk.ok) { reject(ctx, cmd, chk.reason); return false; }
      if (m.x === cmd.x && m.y === cmd.y) { ack(ctx, cmd); return true; }
      moveMachine(world, cmd.machineId, cmd.x, cmd.y);
      ctx.emit({ type: 'buildChanged', action: 'move', label: `已移动 ${m.name} 至 (${cmd.x}, ${cmd.y})` });
      ack(ctx, cmd);
      return true;
    }
    case 'toggleWire': {
      if (veh.mode !== 'parked') { reject(ctx, cmd, '只能在驻车时布线：先刹停并按 J 展开支腿'); return false; }
      const state = toggleWireEdge(world, cmd.kind, cmd.a, cmd.b);
      if (state === null) { reject(ctx, cmd, '导线只能连接上下左右相邻的两格'); return false; }
      ctx.emit({ type: 'buildChanged', action: 'wire', label: `${cmd.kind === 'power' ? '电力线' : '信号线'}已${state ? '连通' : '拆除'}` });
      ack(ctx, cmd);
      return true;
    }
    case 'togglePipe': {
      if (veh.mode !== 'parked') { reject(ctx, cmd, '只能在驻车时铺管：先刹停并按 J 展开支腿'); return false; }
      const state = togglePipeEdge(world, cmd.kind, cmd.a, cmd.b);
      if (state === null) { reject(ctx, cmd, '水管只能连接上下左右相邻的两格'); return false; }
      ctx.emit({ type: 'buildChanged', action: 'pipe', label: `水管已${state ? '铺设' : '拆除'}` });
      ack(ctx, cmd);
      return true;
    }
    case 'issueCrewOrder': {
      ack(ctx, cmd);
      return true;
    }
    case 'setFlag': {
      reject(ctx, cmd, '不支持直接设置内部标志');
      return false;
    }
    case 'restartScenario': {
      ack(ctx, cmd);
      return true;
    }
    default:
      reject(ctx, cmd as Command, '未知指令');
      return false;
  }
}

export class SimHost {
  world: WorldState;
  sampler: RoadSampler;
  private pending: Command[] = [];

  constructor(world: WorldState) {
    this.world = world;
    this.sampler = createRoadSampler(world.road);
    rebuildCaches(world);
  }

  enqueue(cmd: Command): void {
    this.pending.push(cmd);
  }

  /** Apply queued commands immediately (between ticks). Returns the command domain events. Safe when paused. */
  applyPending(): DomainEvent[] {
    if (this.pending.length === 0) return [];
    const cmds = this.pending;
    this.pending = [];
    const events: DomainEvent[] = [];
    const ctx: SimContext = {
      tick: this.world.tick, dt: DT, events, sampler: this.sampler, emit: (e) => { events.push(e); },
    };
    for (const c of cmds) applyCommand(this.world, c, ctx);
    return events;
  }

  /** Enqueue + run until the command has been processed (convenience for tests & UI-driven scripts). */
  dispatch(cmd: Command): TickReport {
    this.pending.push(cmd);
    return this.step();
  }

  step(): TickReport {
    const world = this.world;
    const t = world.tick;
    const events: DomainEvent[] = [];
    const emit = (e: DomainEvent) => {
      events.push(e);
    };
    const sub = (dt: number): SimContext => ({ tick: t, dt, events, sampler: this.sampler, emit });
    const ctx = sub(DT);

    // Phase 0 — Commands
    const cmds = this.pending;
    this.pending = [];
    for (const c of cmds) applyCommand(world, c, ctx);

    // Phase 1 — Physics (60 Hz)
    stepPhysics(world, ctx);

    // Phase 2/3/4/5/6 — Networks, Elements, Thermal, Hazards
    if (t % 3 === 0) {
      // 20 Hz
      stepConduits(world, sub(DT * 3));
      stepPower(world, sub(DT * 3));
      stepElements(world, sub(DT * 3));
      stepHazards(world, sub(DT * 3));
    }
    if (t % 6 === 0) stepThermal(world, sub(DT * 6)); // 10 Hz

    // Phase 7 — Crew
    if (t % 12 === 0) {
      stepCrewNeeds(world, sub(DT * 12)); // 5 Hz
      stepCrewAI(world, sub(DT * 12));
    }
    stepCrewLocomotion(world, ctx); // 60 Hz
    if (t % 3 === 0) stepCrewWork(world, sub(DT * 3)); // 20 Hz

    // Phase 8 — Meta / World (60 Hz)
    stepWorldMeta(world, ctx);

    world.tick = t + 1;
    return { tick: t, events };
  }
}

export { leakingEdges };
