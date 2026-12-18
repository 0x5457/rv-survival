// Thermal network: pairwise limited heat exchange (conservative, stable), source accumulation, engine overheat thresholds.
import { T } from '../tuning';
import type { SimContext } from '../context';
import type { WorldState, ThermalEdge, ThermalNode } from '../types';

export function engineThermalNode(world: WorldState): number {
  for (const m of world.machines) if (m && m.kind === 'engine') return m.tempNodeId;
  return -1;
}

function edgeFlow(e: ThermalEdge, ta: number, tb: number, dt: number, nodes: ThermalNode[], speed: number): number {
  const na = nodes[e.a];
  const nb = nodes[e.b];
  let g = e.gWPerK;
  // radiator airflow: stronger at speed (parked airflow is weak), conductance only (no artificial cap)
  if (e.kind === 'radiator') g *= Math.min(1.15, Math.max(0.65, 0.65 + 0.035 * speed));
  const gEff = Math.min(g, (0.45 * Math.min(na.capacityJK, nb.capacityJK)) / dt);
  let q = gEff * (ta - tb); // W, positive a -> b
  if (e.maxHeatW !== undefined) {
    const cap = e.maxHeatW + (e.maxHeatWPerMps ?? 0) * speed;
    if (q > cap) q = cap;
    else if (q < -cap) q = -cap;
  }
  return q;
}

export function stepThermal(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const th = world.thermal;
  const nodes = th.nodes;
  const envId = th.envNode;
  const speed = Math.abs(world.vehicle.vx);

  // 0) environment sink follows weather
  const ambient = world.weather.ambientC;
  nodes[envId].tempC = ambient;
  th.env.airC = ambient;
  th.env.roadC = ambient;

  // 1) clear & accumulate heat sources
  for (const n of nodes) n.qInW = 0;
  for (const m of world.machines) {
    if (m && m.kind === 'engine' && m.tempNodeId >= 0) {
      nodes[m.tempNodeId].qInW += world.vehicle.engine.heatW;
    }
  }
  for (const f of world.power.faults) {
    const node = nodes[th.nodeOfCell[f.cell]];
    if (node) node.qInW += f.powerKW * 1000;
  }
  const fireKeys = Object.keys(world.hazards.fires);
  for (const key of fireKeys) {
    const fc = world.hazards.fires[key];
    const cell = Number(key);
    const node = nodes[th.nodeOfCell[cell]];
    if (node && fc) node.qInW += fc.intensity * T.fireHeatW;
  }

  // 2) apply source heat explicitly, then clear accumulators
  for (const n of nodes) {
    if (n.id === envId) {
      n.qInW = 0;
      continue;
    }
    if (n.qInW !== 0) {
      n.tempC += (n.qInW * dt) / n.capacityJK;
      n.qInW = 0;
    }
  }

  // 3) pairwise exchange (fixed order, conservative)
  for (const e of th.edges) {
    if (e.kind === 'heatPipe' && e.valve && !e.valve.open) continue;
    const na = nodes[e.a];
    const nb = nodes[e.b];
    const q = edgeFlow(e, na.tempC, nb.tempC, dt, nodes, speed);
    if (q === 0) continue;
    if (e.a !== envId) na.tempC -= (q * dt) / na.capacityJK;
    if (e.b !== envId) nb.tempC += (q * dt) / nb.capacityJK;
  }

  // 4) thresholds: engine overheat → derate flag with hysteresis + warn events
  const engNode = engineThermalNode(world);
  const engMachine = world.machines.find((m) => m && m.kind === 'engine') ?? null;
  if (engNode >= 0 && engMachine) {
    const node = nodes[engNode];
    const eng = world.vehicle.engine;
    const warn = node.tempC >= (node.derateC ?? T.engineOverheatDerateC) - 8;
    if (warn && !engMachine.flags.warned) {
      engMachine.flags.warned = true;
      ctx.emit({ type: 'machineOverheat', machineId: engMachine.id, tempC: node.tempC, stage: 'warn' });
    } else if (!warn && engMachine.flags.warned && node.tempC < (node.derateC ?? T.engineOverheatDerateC) - 14) {
      engMachine.flags.warned = false;
    }
    const derateC = node.derateC ?? T.engineOverheatDerateC;
    if (!eng.derated && node.tempC >= derateC) {
      eng.derated = true;
      world.flags.everDerated = true;
      ctx.emit({ type: 'engineDerated', on: true, tempC: node.tempC });
    } else if (eng.derated && node.tempC <= derateC - T.engineDerateHysteresisC) {
      eng.derated = false;
      ctx.emit({ type: 'engineDerated', on: false, tempC: node.tempC });
    }
    if (node.tempC >= (node.maxC ?? T.engineOverheatMaxC) && !engMachine.flags.crit) {
      engMachine.flags.crit = true;
      ctx.emit({ type: 'machineOverheat', machineId: engMachine.id, tempC: node.tempC, stage: 'damage' });
    } else if (node.tempC < (node.maxC ?? T.engineOverheatMaxC) - 8) {
      engMachine.flags.crit = false;
    }
  }
}

/** Average air temperature (C) of the two cells a crew member occupies at floor cell `cell`. */
export function crewAirTemp(world: WorldState, cell: number): number {
  const w = world.grid.w;
  const th = world.thermal;
  const foot = th.nodeOfCell[cell];
  const head = th.nodeOfCell[cell + w];
  if (foot === undefined) return 20;
  const tf = th.nodes[foot]?.tempC ?? 20;
  const thd = head !== undefined ? th.nodes[head]?.tempC ?? tf : tf;
  return tf * 0.6 + thd * 0.4;
}

/** Average air temperature of the whole cabin (all cell nodes). */
export function cabinAirTemp(world: WorldState): number {
  const nodes = world.thermal.nodes;
  let s = 0;
  let c = 0;
  for (const id of world.thermal.nodeOfCell) {
    const n = nodes[id];
    if (!n) continue;
    s += n.tempC;
    c++;
  }
  return c > 0 ? s / c : 20;
}
