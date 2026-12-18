// World meta systems: jack/mode transitions, weather ambient timeline, tips, POI arrival, objectives, pump, scenario end.
import { T } from '../tuning';
import { clamp } from '../grid-utils';
import type { SimContext } from '../context';
import type { WorldState, ScenarioSummary } from '../types';

export function stepWorldMeta(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const veh = world.vehicle;
  const ch = world.chassis;
  const sc = world.scenario;
  sc.elapsedS = world.tick / 60;

  // ---------------- 1) weather ambient interpolation
  const tl = world.weather.timeline;
  let idx = 0;
  for (let i = 0; i < tl.length; i++) if (tl[i].atS <= sc.elapsedS) idx = i;
  const cur = tl[idx];
  const prevAmb = idx > 0 ? tl[idx - 1].ambientC : cur.ambientC;
  const u = cur.transitionS > 0 ? clamp((sc.elapsedS - cur.atS) / cur.transitionS, 0, 1) : 1;
  world.weather.ambientC = prevAmb + (cur.ambientC - prevAmb) * u;
  world.weather.current = cur.current;
  world.weather.timelineIndex = idx;
  world.weather.windMps = 0;

  // ---------------- 2) jacks & mode transitions
  const jacks = veh.jacks;
  if (veh.mode === 'driving') {
    if (jacks.target === 'deployed') {
      if (Math.abs(veh.vx) < 0.5) {
        jacks.progress = Math.min(1, jacks.progress + dt / ch.jacks.deployTimeS);
        if (jacks.progress >= 1) {
          jacks.locked = true;
          veh.mode = 'parked';
          veh.cruise.enabled = false;
          veh.vx = 0;
          veh.vy = 0;
          veh.omega = 0;
          ctx.emit({ type: 'modeChanged', from: 'driving', to: 'parked' });
        }
      } else {
        jacks.progress = Math.max(0, jacks.progress - dt / ch.jacks.deployTimeS);
      }
    } else {
      jacks.progress = Math.max(0, jacks.progress - dt / ch.jacks.deployTimeS);
    }
  } else {
    // parked
    if (jacks.target === 'stowed') {
      jacks.progress = Math.max(0, jacks.progress - dt / ch.jacks.deployTimeS);
      if (jacks.progress <= 0) {
        jacks.locked = false;
        jacks.target = 'stowed';
        veh.mode = 'driving';
        ctx.emit({ type: 'modeChanged', from: 'parked', to: 'driving' });
      }
    } else {
      jacks.progress = 1;
    }
  }

  // ---------------- 3) route & POI
  world.route.localX = veh.x;
  const poiX = world.road.poiX;
  if (!world.route.arrivedPoiId && veh.x >= poiX) {
    world.route.arrivedPoiId = 'poi';
    ctx.emit({ type: 'arrivedAtPOI', poiId: 'poi' });
  }
  // auto-brake at journey's end (only before arrival is settled)
  if (!world.route.arrivedPoiId && veh.x >= poiX - 2) {
    world.flags.autoBrake = true;
    veh.cruise.enabled = false; // end-of-route auto-brake disengages cruise
  } else if (world.flags.autoBrake && world.route.arrivedPoiId && Math.abs(veh.vx) < 0.25) {
    world.flags.autoBrake = false;
  }

  // ---------------- 4) pump at POI (while parked)
  const pump = sc.pump;
  if (pump) {
    if (pump.running) {
      const tank = world.machines.find((m) => m && m.kind === 'waterTank' && m.tank)?.tank;
      if (tank && veh.mode === 'parked' && world.route.arrivedPoiId) {
        const add = Math.min(pump.rateKgPerS * dt, tank.capacityKg - tank.kg);
        tank.kg += add;
        pump.elapsedS += dt;
        if (tank.kg >= tank.capacityKg - 0.01) {
          tank.kg = tank.capacityKg;
          pump.running = false;
          ctx.emit({ type: 'pumpFinished' });
          ctx.emit({ type: 'alert', level: 'info', text: '净水箱已加满：水箱 240 kg，车身配重明显后移' });
        }
      } else {
        pump.running = false;
      }
    }
  }

  // ---------------- 5) tips
  if (sc.activeTip) {
    sc.activeTip.ageS += dt;
    if (sc.activeTip.ageS > 16) sc.activeTip = null;
  }
  if (!sc.activeTip || sc.activeTip.ageS > 3) {
    for (const tip of sc.tips) {
      const flagKey = 'tip_' + tip.id;
      if (tip.atS <= sc.elapsedS && !world.flags[flagKey]) {
        world.flags[flagKey] = true;
        sc.activeTip = { id: tip.id, text: tip.text, ageS: 0 };
        break;
      }
    }
  }

  // ---------------- 6) objectives
  const ob = sc.objectives;
  ob.arrive.value = clamp((veh.x - world.road.startX) / Math.max(1, poiX - world.road.startX), 0, 1);
  const arriveDone = !!world.route.arrivedPoiId;
  if (arriveDone !== ob.arrive.done) {
    ob.arrive.done = arriveDone;
    if (arriveDone) ob.arrive.value = 1;
    ctx.emit({ type: 'objectiveUpdated', key: 'arrive', value: ob.arrive.value, done: arriveDone });
  }
  const tank = world.machines.find((m) => m && m.kind === 'waterTank' && m.tank)?.tank;
  if (tank) {
    ob.refill.value = clamp(tank.kg / tank.capacityKg, 0, 1);
    const refillDone = tank.kg >= tank.capacityKg - 0.5;
    if (refillDone !== ob.refill.done) {
      ob.refill.done = refillDone;
      ctx.emit({ type: 'objectiveUpdated', key: 'refill', value: ob.refill.value, done: refillDone });
    }
  }

  // ---------------- 7) scenario end conditions
  if (sc.state === 'running') {
    const allDown = world.crew.every((c) => !c || c.needs.health <= 0);
    if (veh.mode === 'parked' && world.route.arrivedPoiId) {
      ob.park.done = true;
      ob.park.value = 1;
      ctx.emit({ type: 'objectiveUpdated', key: 'park', value: 1, done: true });
      endScenario(world, ctx, 'success', '成功驶抵芦湾营地并驻车');
    } else if (allDown) {
      endScenario(world, ctx, 'failed', '船员全部倒地');
    }
  }
}

export function buildSummary(world: WorldState, result: 'success' | 'failed', reason: string): ScenarioSummary {
  const mass = world.vehicle.mass;
  const tank = world.machines.find((m) => m && m.kind === 'waterTank' && m.tank)?.tank;
  const fuel = world.machines.find((m) => m && m.kind === 'fuelTank' && m.tank)?.tank;
  const battery = world.machines.find((m) => m && m.battery)?.battery;
  let minTemp = 99;
  for (const c of world.crew) if (c) minTemp = Math.min(minTemp, c.needs.bodyTempC);
  const initCom = (world.derived.initialComX as number) ?? mass.comLocal.x;
  const initRear = (world.derived.initialRearLoadN as number) ?? mass.rearLoadN;
  const zeroFire = world.scenario.stats.firesStarted === 0;
  const zeroDerate = world.flags.everDerated !== true;
  const stars = result === 'success' ? 1 + (zeroFire ? 1 : 0) + (zeroDerate ? 1 : 0) : 0;
  const rank = stars >= 3 ? '公路之王' : stars === 2 ? '老司机' : stars === 1 ? '新手上路' : '未完待续';
  return {
    timeS: world.scenario.elapsedS,
    firesStarted: world.scenario.stats.firesStarted,
    shortCircuits: world.scenario.stats.shortCircuits,
    pipeBursts: world.scenario.stats.pipeBursts,
    breakerTrips: world.scenario.stats.breakerTrips,
    crewTasksDone: world.scenario.stats.crewTasksDone,
    minBodyTempC: minTemp === 99 ? 36.6 : minTemp,
    batterySOCkWh: battery?.socKWh ?? 0,
    waterKg: tank?.kg ?? 0,
    fuelKg: fuel?.kg ?? 0,
    waterStartKg: (world.derived.initialWaterKg as number) ?? 0,
    comShiftM: mass.comLocal.x - initCom,
    rearLoadDeltaN: mass.rearLoadN - initRear,
    result,
    reason,
    stars,
    rank,
    zeroFire,
    zeroDerate,
  };
}

function endScenario(world: WorldState, ctx: SimContext, result: 'success' | 'failed', reason: string): void {
  const sc = world.scenario;
  if (sc.state !== 'running') return;
  sc.state = result;
  sc.endReason = reason;
  const summary = buildSummary(world, result, reason);
  sc.summary = summary;
  ctx.emit({ type: 'scenarioEnded', result, summary });
}

export { T };
