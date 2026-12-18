// Crew: needs, state-derived job providers, priority/utility task claiming, A* locomotion, work effects, stumble.
import { T } from '../tuning';
import { cellIdx, cellX, cellY, clamp, FLOOR_LOCAL_Y, cellCenterXLocal, neighbor } from '../grid-utils';
import type { SimContext } from '../context';
import type { WorldState, CrewState, Task, TaskKind, TaskPriority, TaskTarget, MachineInstance } from '../types';
import { findUpstreamValve, leakingEdges, patchPipeEdge } from './conduits';
import { crewAirTemp } from './thermal';
import { walkableCells, nearestWalkableCell, findPath } from './nav';

// ------------------------------------------------------------------ helpers
function taskUtility(kind: TaskKind): number {
  return T.crewTaskUtility[kind] ?? 10;
}

function cellsOfMachine(world: WorldState, m: MachineInstance): number[] {
  const cells: number[] = [];
  for (let dy = 0; dy < m.h; dy++) for (let dx = 0; dx < m.w; dx++) cells.push(cellIdx(m.x + dx, m.y + dy, world.grid.w));
  return cells;
}

function nearestCellToMachine(world: WorldState, m: MachineInstance): number {
  return nearestWalkableCell(world, cellsOfMachine(world, m));
}

function warmestWalkableCell(world: WorldState): number {
  let best = -1;
  let bestT = -Infinity;
  for (const c of walkableCells(world)) {
    const t = crewAirTemp(world, c);
    if (t > bestT + 1e-9 || (Math.abs(t - bestT) <= 1e-9 && (best < 0 || c < best))) {
      bestT = t;
      best = c;
    }
  }
  return best;
}

/** Highest conductive liquid level on any cell that carries power wiring or a conductive machine. */
function maxElectricalWater(world: WorldState): { cell: number; l: number } {
  let bestCell = -1;
  let best = 0;
  const w = world.grid.w;
  const h = world.grid.h;
  const conductiveCell = new Array<boolean>(w * h).fill(false);
  for (const m of world.machines) {
    if (m && m.conductive) {
      for (let dy = 0; dy < m.h; dy++) for (let dx = 0; dx < m.w; dx++) conductiveCell[cellIdx(m.x + dx, m.y + dy, w)] = true;
    }
  }
  for (let c = 0; c < w * h; c++) {
    const electrical = world.grid.wires.power[c] !== 0 || conductiveCell[c];
    if (!electrical) continue;
    const l = world.elements.conductiveL[c] ?? 0;
    if (l > best + 1e-9) {
      best = l;
      bestCell = c;
    }
  }
  return { cell: bestCell, l: best };
}

// ------------------------------------------------------------------ task board primitives
interface WantedTask {
  kind: TaskKind;
  priority: TaskPriority;
  target: TaskTarget;
  workCell: number;
  durationS: number;
  label: string;
  forCrew?: number;
}

function ensureTask(world: WorldState, d: WantedTask, dedupeKey: string): Task {
  const board = world.taskBoard;
  const existingId = board.dedupe[dedupeKey];
  if (existingId) {
    const ex = board.tasks[existingId];
    if (ex) {
      ex.priority = d.priority;
      ex.workCell = d.workCell;
      ex.target = d.target;
      return ex;
    }
  }
  const id = board.nextId++;
  const t: Task = {
    id,
    kind: d.kind,
    priority: d.priority,
    target: d.target,
    dedupeKey,
    workCell: d.workCell,
    claimedBy: 0,
    forCrew: d.forCrew ?? 0,
    progress: 0,
    durationS: d.durationS,
    createdAt: world.tick,
    label: d.label,
  };
  board.tasks[id] = t;
  board.dedupe[dedupeKey] = id;
  return t;
}

function removeTask(world: WorldState, ctx: SimContext, taskId: number, byCrewDone: boolean): void {
  const board = world.taskBoard;
  const t = board.tasks[taskId];
  if (!t) return;
  if (board.dedupe[t.dedupeKey] === taskId) delete board.dedupe[t.dedupeKey];
  board.tasks[taskId] = null;
  if (t.claimedBy) {
    const cr = world.crew[t.claimedBy];
    if (cr && cr.taskId === taskId) cr.taskId = 0;
    if (!byCrewDone) ctx.emit({ type: 'crewTaskAborted', crewId: t.claimedBy, taskId, kind: t.kind });
  }
}

function completeTask(world: WorldState, ctx: SimContext, cr: CrewState, task: Task): void {
  cr.taskId = 0;
  cr.workAnimS = 0;
  cr.activity = 'idle';
  removeTask(world, ctx, task.id, true);
  ctx.emit({ type: 'crewTaskDone', crewId: cr.id, taskId: task.id, kind: task.kind });
  world.scenario.stats.crewTasksDone++;
}

function releaseCrewTask(cr: CrewState, world: WorldState, ctx: SimContext, aborted: boolean): void {
  if (!cr.taskId) return;
  const board = world.taskBoard;
  const t = board.tasks[cr.taskId];
  if (t) {
    if (t.claimedBy === cr.id) t.claimedBy = 0;
    if (aborted) ctx.emit({ type: 'crewTaskAborted', crewId: cr.id, taskId: t.id, kind: t.kind });
  }
  cr.taskId = 0;
  cr.workAnimS = 0;
}

// ------------------------------------------------------------------ job providers (state → wanted tasks)
function reconcileTasks(world: WorldState, ctx: SimContext): void {
  const board = world.taskBoard;
  const leaks = leakingEdges(world);
  const noLeaks = leaks.length === 0;
  const waterHazard = maxElectricalWater(world);
  const w = world.grid.w;

  const wanted: Record<string, WantedTask> = {};

  // 1) fires (prio 0)
  for (const key of Object.keys(world.hazards.fires).sort((a, b) => Number(a) - Number(b))) {
    const cell = Number(key);
    wanted[`fire:${cell}`] = {
      kind: 'extinguishFire', priority: 0, target: { kind: 'cell', cell },
      workCell: nearestWalkableCell(world, [cell]), durationS: 0.01, label: `灭火 @格${cell}`,
    };
  }

  // 2) leaks → close upstream manual valve (prio 1)
  for (const le of leaks) {
    const up = findUpstreamValve(world, le.id);
    if (up) {
      wanted[`valve:${up.edgeId}`] = {
        kind: 'shutValve', priority: 1, target: { kind: 'valve', valveKind: 'pipe', edgeId: up.edgeId },
        workCell: up.workCell, durationS: T.crewTaskDuration.shutValve, label: '关闭净水阀 V_water',
      };
    }
  }

  // 3) weak/burst pipes → patch (prio 2)
  for (const e of world.pipes.edges) {
    if (!e || e.kind !== 'water') continue;
    if (e.integrity < 0.8 && (e.burst || e.leakRateKgPerS > 0)) {
      wanted[`patch:${e.id}`] = {
        kind: 'patchPipe', priority: 2, target: { kind: 'pipeEdge', edgeId: e.id },
        workCell: nearestWalkableCell(world, [e.a, e.b]), durationS: T.crewTaskDuration.patchPipe,
        label: e.burst ? '抢修爆裂水管' : '修补旧接头',
      };
    }
  }

  // 4) breaker trip / reset
  for (const m of world.machines) {
    if (!m || !m.breaker) continue;
    const br = m.breaker;
    const comp = world.power.cellCircuit[cellIdx(m.x, m.y, w)] ?? 0;
    const faultHere = world.power.faults.some((f) => f.circuitId === comp);
    if (br.closed && !br.tripped && faultHere) {
      wanted[`trip:${m.id}`] = {
        kind: 'tripBreaker', priority: 1, target: { kind: 'machine', machineId: m.id },
        workCell: nearestCellToMachine(world, m), durationS: T.crewTaskDuration.tripBreaker, label: '断开主断路器 K',
      };
    }
    const wantsReset = !br.closed && (br.tripped || m.flags.awaitReset === true);
    if (wantsReset && world.power.faults.length === 0 && waterHazard.l < 0.3) {
      wanted[`reset:${m.id}`] = {
        kind: 'resetBreaker', priority: 2, target: { kind: 'machine', machineId: m.id },
        workCell: nearestCellToMachine(world, m), durationS: T.crewTaskDuration.resetBreaker, label: '复位主断路器 K',
      };
    }
  }

  // 5) dry the floor whenever residual water sits on live-able cells (and no leak is adding more)
  if (noLeaks && waterHazard.l > 0.3 && waterHazard.cell >= 0) {
    wanted['dry:floor'] = {
      kind: 'dryCell', priority: 2, target: { kind: 'cell', cell: waterHazard.cell },
      workCell: nearestWalkableCell(world, [waterHazard.cell]), durationS: 3.5, label: '擦干地板积水',
    };
  }

  // 6) per-crew needs & idle
  for (const cr of world.crew) {
    if (!cr) continue;
    const alive = cr.needs.health > 0;
    if (!alive) continue;
    if (cr.needs.hunger > T.crewHungerWarn) {
      wanted[`eat:${cr.id}`] = {
        kind: 'eat', priority: 3, target: { kind: 'cell', cell: cellIdx(4, 0) },
        workCell: cellIdx(4, 0), durationS: T.crewTaskDuration.eat, label: '吃点东西', forCrew: cr.id,
      };
    }
    const curTask = cr.taskId ? board.tasks[cr.taskId] : null;
    const warmingNow = !!curTask && curTask.kind === 'warmUp';
    if (cr.needs.bodyTempC < T.crewColdWarnC - 0.1 || warmingNow) {
      wanted[`warm:${cr.id}`] = {
        kind: 'warmUp', priority: 3, target: { kind: 'cell', cell: cr.cell },
        workCell: warmestWalkableCell(world), durationS: T.crewTaskDuration.warmUp, label: '烤火取暖', forCrew: cr.id,
      };
    }
    wanted[`idle:${cr.id}`] = {
      kind: 'idle', priority: 4, target: { kind: 'cell', cell: cr.cell },
      workCell: cr.cell, durationS: 0.5, label: '待命', forCrew: cr.id,
    };
  }

  // remove stale tasks
  for (let id = 1; id < board.tasks.length; id++) {
    const t = board.tasks[id];
    if (!t) continue;
    if (!(t.dedupeKey in wanted)) removeTask(world, ctx, id, false);
  }
  // create/refresh wanted tasks
  for (const key of Object.keys(wanted)) ensureTask(world, wanted[key], key);
}

// ------------------------------------------------------------------ crew AI (5 Hz)
function distToCell(world: WorldState, cr: CrewState, cell: number): number {
  return Math.abs(cellX(cr.cell, world.grid.w) - cellX(cell, world.grid.w)) + Math.abs(cellY(cr.cell, world.grid.w) - cellY(cell, world.grid.w));
}

function crewCellHasFire(world: WorldState, cr: CrewState): boolean {
  if (world.hazards.fires[String(cr.cell)]) return true;
  const head = neighbor(cr.cell, 0, world.grid.w, world.grid.h);
  return head >= 0 && !!world.hazards.fires[String(head)];
}

function stepCrewAI(world: WorldState, ctx: SimContext): void {
  reconcileTasks(world, ctx);
  const board = world.taskBoard;

  for (const cr of world.crew) {
    if (!cr) continue;
    if (cr.needs.health <= 0) {
      releaseCrewTask(cr, world, ctx, false);
      cr.activity = 'down';
      continue;
    }
    // fire under feet → flee to nearest safe walkable cell
    if (crewCellHasFire(world, cr)) {
      releaseCrewTask(cr, world, ctx, true);
      let best = -1;
      let bestD = Infinity;
      for (const c of walkableCells(world)) {
        const head = neighbor(c, 0, world.grid.w, world.grid.h);
        if (world.hazards.fires[String(c)] || (head >= 0 && world.hazards.fires[String(head)])) continue;
        const d = distToCell(world, cr, c);
        if (d < bestD || (d === bestD && (best < 0 || c < best))) {
          bestD = d;
          best = c;
        }
      }
      if (best >= 0 && best !== cr.cell) {
        const p = findPath(world, cr.cell, best);
        if (p) {
          cr.path = p;
          cr.pathIndex = 1;
        }
      }
      continue;
    }

    let cur: Task | null = cr.taskId ? board.tasks[cr.taskId] : null;
    if (cur && cur.claimedBy !== cr.id) cur = null;

    let bestTask: Task | null = null;
    let bestScore = -Infinity;
    let curScore = -Infinity;
    for (let id = 1; id < board.tasks.length; id++) {
      const t = board.tasks[id];
      if (!t) continue;
      if (t.claimedBy !== 0 && t.claimedBy !== cr.id) continue;
      if (t.forCrew !== 0 && t.forCrew !== cr.id) continue;
      if (cur && cur.claimedBy === 0 && cur.id === t.id) cur.claimedBy = cr.id;
      const score = taskUtility(t.kind) - distToCell(world, cr, t.workCell) * 1.5;
      if (t === cur) curScore = score;
      const better =
        !bestTask ||
        t.priority < bestTask.priority ||
        (t.priority === bestTask.priority &&
          (score > bestScore + 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && t.id < bestTask.id)));
      if (better) {
        bestTask = t;
        bestScore = score;
      }
    }
    if (!bestTask) {
      if (cur) releaseCrewTask(cr, world, ctx, false);
      continue;
    }

    let switchTo = false;
    if (!cur) switchTo = true;
    else if (bestTask.id !== cur.id) {
      if (bestTask.priority < cur.priority) switchTo = true;
      else if (bestTask.priority === cur.priority && bestScore > curScore + 22) switchTo = true;
    }
    if (switchTo) {
      const preempt = !!cur && bestTask.priority < cur.priority;
      if (cur && cur.claimedBy === cr.id) cur.claimedBy = 0;
      if (preempt) cr.reactS = T.crewReactDelayS;
      bestTask.claimedBy = cr.id;
      cr.taskId = bestTask.id;
      cr.path = [];
      cr.pathIndex = 0;
      cr.workAnimS = 0;
      ctx.emit({ type: 'crewTaskAssigned', crewId: cr.id, taskId: bestTask.id, kind: bestTask.kind, label: bestTask.label });
    } else if (cur) {
      cur.claimedBy = cr.id;
    }
  }
}

// ------------------------------------------------------------------ needs (5 Hz)
function stepCrewNeeds(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const board = world.taskBoard;
  for (const cr of world.crew) {
    if (!cr) continue;
    const task = cr.taskId ? board.tasks[cr.taskId] : null;
    const airT = crewAirTemp(world, cr.cell);
    const coldStress = clamp((T.crewColdOnsetC - airT) / T.crewColdSpanC, 0, 1);
    const heatStress = clamp((airT - T.crewHeatOnsetC) / 15, 0, 1);
    const target = 36.6 - T.crewColdDropC * coldStress - 2.5 * heatStress;
    if (task && task.kind === 'warmUp' && cr.activity === 'working') {
      // huddling by the heater: warm up regardless of cabin air (no ambient relaxation while actively warming)
      cr.needs.bodyTempC = Math.min(36.8, cr.needs.bodyTempC + T.crewWarmRateCPerS * dt);
    } else {
      cr.needs.bodyTempC += ((target - cr.needs.bodyTempC) * dt) / T.crewBodyTempTauS;
    }
    if (!(task && task.kind === 'eat' && cr.activity === 'working')) {
      cr.needs.hunger = clamp(cr.needs.hunger + T.crewHungerPerS * dt, 0, 1);
    }
    if (cr.activity === 'working' || cr.activity === 'moving') {
      cr.needs.stamina = clamp(cr.needs.stamina - T.crewStaminaWorkPerS * dt, 0, 1);
    } else {
      cr.needs.stamina = clamp(cr.needs.stamina + T.crewStaminaRestPerS * dt, 0, 1);
    }
    let mTarget = 0.78;
    if (cr.needs.bodyTempC < T.crewColdWarnC - 0.4) mTarget -= 0.2;
    if (cr.needs.hunger > 0.85) mTarget -= 0.12;
    if (world.hazards.fires[String(cr.cell)]) mTarget -= 0.2;
    cr.needs.morale = clamp(cr.needs.morale + (mTarget - cr.needs.morale) * 0.06 * dt, 0, 1);

    let dmg = 0;
    if (cr.needs.bodyTempC < T.crewColdHurtC) dmg += T.crewHealthColdPerS * dt;
    const f1 = world.hazards.fires[String(cr.cell)];
    const f2 = world.hazards.fires[String(cr.cell + world.grid.w)];
    if (f1 || f2) dmg += T.crewHealthFirePerS * dt * Math.max(f1?.intensity ?? 0, f2?.intensity ?? 0);
    if (airT > 48) dmg += 0.03 * dt;
    if (dmg > 0) {
      cr.needs.health = clamp(cr.needs.health - dmg, 0, 1);
      if (cr.needs.health <= 0) {
        cr.needs.health = 0;
        const alreadyDown = cr.activity === 'down';
        releaseCrewTask(cr, world, ctx, false);
        cr.activity = 'down';
        cr.path = [];
        if (!alreadyDown) ctx.emit({ type: 'crewDown', crewId: cr.id });
      }
    } else if (cr.needs.health < 1) {
      cr.needs.health = clamp(cr.needs.health + 0.002 * dt, 0, 1);
    }
  }
}

// ------------------------------------------------------------------ locomotion (60 Hz)
function stepCrewLocomotion(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const hz = world.hazards;
  hz.joltCooldownS = Math.max(0, hz.joltCooldownS - dt);

  if (world.vehicle.jolt > T.crewJoltThreshold && hz.joltCooldownS <= 0 && !world.vehicle.jacks.locked) {
    hz.joltCooldownS = T.crewJoltCooldownS;
    for (const cr of world.crew) {
      if (!cr || cr.needs.health <= 0) continue;
      cr.staggerS = T.crewStaggerS;
      ctx.emit({ type: 'crewStagger', crewId: cr.id });
      world.scenario.stats.staggers++;
    }
  }

  const gw = world.grid.w;
  for (const cr of world.crew) {
    if (!cr) continue;
    if (cr.needs.health <= 0) {
      cr.activity = 'down';
      cr.path = [];
      continue;
    }
    if (cr.reactS > 0) {
      cr.reactS = Math.max(0, cr.reactS - dt);
      cr.activity = 'idle';
      continue;
    }
    if (cr.staggerS > 0) {
      cr.staggerS = Math.max(0, cr.staggerS - dt);
      cr.activity = 'stagger';
      continue;
    }
    const task = cr.taskId ? world.taskBoard.tasks[cr.taskId] : null;
    if (!task) {
      if (!(cr.path.length > 0 && cr.pathIndex < cr.path.length)) {
        cr.activity = 'idle';
        continue;
      }
      moveAlongPath(world, cr, dt);
      continue;
    }
    const workCell = task.workCell;
    const atWork = cr.cell === workCell && cr.pathIndex >= cr.path.length;
    if (atWork) {
      cr.pos.x = cellCenterXLocal(cr.cell, gw);
      cr.pos.y = FLOOR_LOCAL_Y;
      cr.path = [];
      cr.pathIndex = 0;
      if (task.kind === 'idle') {
        cr.activity = 'idle';
      } else {
        cr.activity = 'working';
        cr.workAnimS += dt;
      }
      continue;
    }
    // (re)compute path if missing or target changed
    if (cr.path.length === 0 || cr.path[cr.path.length - 1] !== workCell || cr.pathIndex >= cr.path.length) {
      const p = findPath(world, cr.cell, workCell);
      if (!p) {
        releaseCrewTask(cr, world, ctx, true);
        cr.activity = 'idle';
        continue;
      }
      cr.path = p;
      cr.pathIndex = 1;
      if (p.length === 1) {
        cr.path = [];
        cr.pathIndex = 0;
        cr.activity = task.kind === 'idle' ? 'idle' : 'working';
        continue;
      }
    }
    moveAlongPath(world, cr, dt);
  }
}

function moveAlongPath(world: WorldState, cr: CrewState, dt: number): void {
  const gw = world.grid.w;
  if (cr.path.length === 0 || cr.pathIndex >= cr.path.length) {
    cr.activity = 'idle';
    return;
  }
  const target = cr.path[cr.pathIndex];
  const tx = cellCenterXLocal(target, gw);
  const dx = tx - cr.pos.x;
  const step = T.crewSpeedMps * dt;
  cr.activity = 'moving';
  cr.pos.y = FLOOR_LOCAL_Y;
  if (Math.abs(dx) > 1e-9) cr.facing = dx > 0 ? 1 : -1;
  if (Math.abs(dx) <= step) {
    cr.pos.x = tx;
    cr.cell = target;
    cr.pathIndex++;
    if (cr.pathIndex >= cr.path.length) {
      // arrived at last node
      const task = cr.taskId ? world.taskBoard.tasks[cr.taskId] : null;
      if (task) {
        cr.path = [];
        cr.pathIndex = 0;
      } else {
        cr.path = [];
        cr.pathIndex = 0;
        cr.activity = 'idle';
      }
    }
  } else {
    const prevX = cr.pos.x;
    cr.pos.x += Math.sign(dx) * step;
    const curX = cellCenterXLocal(cr.cell, gw);
    const midX = (curX + tx) / 2;
    if ((tx > curX && prevX <= midX && cr.pos.x > midX) || (tx < curX && prevX >= midX && cr.pos.x < midX)) {
      cr.cell = target;
    }
  }
}

// ------------------------------------------------------------------ work effects (20 Hz)
function stepCrewWork(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const board = world.taskBoard;
  for (const cr of world.crew) {
    if (!cr) continue;
    if (cr.activity !== 'working') continue;
    const task = cr.taskId ? board.tasks[cr.taskId] : null;
    if (!task) {
      cr.activity = 'idle';
      continue;
    }
    if (cr.staggerS > 0 || cr.reactS > 0) continue;
    let finished = false;
    if (task.durationS > 0) task.progress = clamp(task.progress + dt / task.durationS, 0, 1);

    switch (task.kind) {
      case 'extinguishFire': {
        if (task.target.kind !== 'cell') { finished = true; break; }
        const key = String(task.target.cell);
        const fc = world.hazards.fires[key];
        if (!fc) { finished = true; break; }
        fc.intensity = Math.max(0, fc.intensity - T.fireExtinguishRate * dt);
        task.progress = clamp(1 - fc.intensity / T.fireIgniteIntensity, 0, 1);
        if (fc.intensity <= 0.02) {
          delete world.hazards.fires[key];
          ctx.emit({ type: 'fireOut', cell: task.target.cell });
          finished = true;
        }
        break;
      }
      case 'shutValve': {
        if (task.progress >= 1) {
          if (task.target.kind === 'valve') {
            const e = world.pipes.edges[task.target.edgeId];
            if (e && e.valve) {
              e.valve.open = false;
              ctx.emit({ type: 'valveChanged', valveKind: 'pipe', edgeId: e.id, open: false });
            }
          }
          finished = true;
        }
        break;
      }
      case 'tripBreaker': {
        if (task.progress >= 1) {
          if (task.target.kind === 'machine') {
            const m = world.machines[task.target.machineId];
            if (m && m.breaker) {
              m.breaker.closed = false;
              m.breaker.tripped = false;
              m.breaker.tripIntegrator = 0;
              m.flags.awaitReset = true;
              ctx.emit({ type: 'breakerChanged', machineId: m.id, closed: false, tripped: false });
            }
          }
          finished = true;
        }
        break;
      }
      case 'resetBreaker': {
        if (task.progress >= 1) {
          if (task.target.kind === 'machine') {
            const m = world.machines[task.target.machineId];
            if (m && m.breaker) {
              m.breaker.closed = true;
              m.breaker.tripped = false;
              m.breaker.tripIntegrator = 0;
              m.flags.awaitReset = false;
              ctx.emit({ type: 'breakerChanged', machineId: m.id, closed: true, tripped: false });
            }
          }
          finished = true;
        }
        break;
      }
      case 'patchPipe': {
        if (task.progress >= 1) {
          if (task.target.kind === 'pipeEdge') {
            patchPipeEdge(world, task.target.edgeId);
            ctx.emit({ type: 'pipeRepaired', pipeEdgeId: task.target.edgeId });
          }
          finished = true;
        }
        break;
      }
      case 'dryCell': {
        if (task.progress >= 1) {
          let drained = 0;
          for (let x = 0; x < world.elements.w; x++) {
            const c = cellIdx(x, 0, world.elements.w);
            const wl = (world.elements.liquids.water[c] ?? 0) + (world.elements.liquids.waste[c] ?? 0);
            if (wl > 0) {
              drained += wl;
              world.elements.liquids.water[c] = 0;
              world.elements.liquids.waste[c] = 0;
              world.elements.conductiveL[c] = 0;
            }
          }
          world.derived.drainedKg = ((world.derived.drainedKg as number) ?? 0) + drained;
          finished = true;
        }
        break;
      }
      case 'eat': {
        if (task.progress >= 1) {
          cr.needs.hunger = 0.08;
          finished = true;
        }
        break;
      }
      case 'warmUp': {
        if (task.progress >= 1 || cr.needs.bodyTempC >= 36.2) finished = true;
        break;
      }
      case 'idle':
        finished = false;
        break;
    }
    if (finished) completeTask(world, ctx, cr, task);
  }
}

export { stepCrewNeeds, stepCrewAI, stepCrewLocomotion, stepCrewWork, warmestWalkableCell, maxElectricalWater };
