// Debug helpers: deterministic state hash, mass/energy inventories, dev invariant checks.
import { hashString } from './data';
import { T } from './tuning';
import type { WorldState } from './types';
import { cellIdx } from './grid-utils';

/** FNV-1a hash of the full serialized world state (determinism / save-continue tests). */
export function hashWorld(world: WorldState): string {
  return hashString(JSON.stringify(world));
}

/** Total water in the system (kg): element cells + pipes + water tank + faucet consumption + drained. */
export function waterInventoryKg(world: WorldState): number {
  let sum = 0;
  for (const v of world.elements.liquids.water ?? []) sum += v;
  for (const e of world.pipes.edges) if (e) for (const c of e.contents) if (c.fluid === 'water') sum += c.kg;
  for (const m of world.machines) if (m?.tank && m.tank.fluid === 'water') sum += m.tank.kg;
  sum += Number(world.derived.faucetKg ?? 0);
  sum += Number(world.derived.drainedKg ?? 0);
  return sum;
}

export function totalLiquidInElements(world: WorldState): number {
  let s = 0;
  for (const arr of Object.values(world.elements.liquids)) for (const v of arr) s += v;
  return s;
}

export function totalFuelKg(world: WorldState): number {
  let s = 0;
  for (const m of world.machines) if (m?.tank && m.tank.fluid === 'fuel') s += m.tank.kg;
  return s;
}

/** Dev invariant checks → list of human-readable violations (empty = ok). */
export function checkInvariants(world: WorldState): string[] {
  const v: string[] = [];
  const n = world.grid.w * world.grid.h;
  const veh = world.vehicle;
  const finite = (x: number, name: string) => {
    if (typeof x !== 'number' || !isFinite(x)) v.push(`non-finite: ${name}`);
  };
  finite(veh.x, 'veh.x'); finite(veh.y, 'veh.y'); finite(veh.theta, 'veh.theta');
  finite(veh.vx, 'veh.vx'); finite(veh.vy, 'veh.vy'); finite(veh.omega, 'veh.omega');
  finite(veh.mass.totalKg, 'mass.totalKg'); finite(veh.mass.comLocal.x, 'mass.comX'); finite(veh.mass.comLocal.y, 'mass.comY');
  finite(veh.mass.inertiaKgM2, 'mass.inertia');

  for (const m of world.machines) {
    if (!m) continue;
    finite(m.health, `machine${m.id}.health`);
    if (m.health < -1e-9 || m.health > 1 + 1e-9) v.push(`health out of range: ${m.id} = ${m.health}`);
    if (m.portRole === 'load' && (m.powerRatio < -1e-9 || m.powerRatio > 1 + 1e-9)) v.push(`powerRatio out of range: ${m.id} = ${m.powerRatio}`);
    if (m.tank) {
      finite(m.tank.kg, `tank${m.id}.kg`);
      if (m.tank.kg < -1e-6 || m.tank.kg > m.tank.capacityKg + 1e-6) v.push(`tank out of range: ${m.id} = ${m.tank.kg}`);
    }
    if (m.battery) {
      finite(m.battery.socKWh, `battery${m.id}.soc`);
      if (m.battery.socKWh < -1e-6 || m.battery.socKWh > m.battery.capacityKWh + 1e-9) v.push(`battery soc out of range: ${m.battery.socKWh}`);
    }
  }
  for (const e of world.pipes.edges) {
    if (!e) continue;
    finite(e.integrity, `pipe${e.id}.integrity`);
    if (e.integrity < -1e-6 || e.integrity > 1 + 1e-6) v.push(`pipe integrity out of range: ${e.id} = ${e.integrity}`);
    let fill = 0;
    for (const c of e.contents) { finite(c.kg, `pipe${e.id}.kg`); fill += c.kg; }
    if (fill > e.capacityKg + 1e-4) v.push(`pipe over capacity: ${e.id} = ${fill}/${e.capacityKg}`);
    if (fill < -1e-9) v.push(`pipe negative content: ${e.id}`);
  }
  for (const node of world.thermal.nodes) {
    finite(node.tempC, `thermal${node.id}.tempC`);
    if (node.tempC < -120 || node.tempC > 400) v.push(`thermal temp abnormal: node ${node.id} = ${node.tempC}`);
  }
  for (let c = 0; c < n; c++) {
    const l = (world.elements.liquids.water[c] ?? 0) + (world.elements.liquids.waste[c] ?? 0);
    finite(l, `element${c}`);
    if (l < -1e-6) v.push(`negative liquid at cell ${c}`);
    if (l > world.elements.liquidCapL + 1e-4) v.push(`element over capacity at cell ${c}: ${l}`);
  }
  // task / claim consistency
  const board = world.taskBoard;
  for (let id = 1; id < board.tasks.length; id++) {
    const t = board.tasks[id];
    if (!t) continue;
    if (board.dedupe[t.dedupeKey] !== id) v.push(`dedupe mismatch for task ${id} (${t.dedupeKey})`);
    if (t.claimedBy) {
      const cr = world.crew[t.claimedBy];
      if (!cr) v.push(`task ${id} claimed by missing crew ${t.claimedBy}`);
      else if (cr.taskId !== id) v.push(`claim mismatch: task ${id} says crew ${cr.id}, crew has ${cr.taskId}`);
    }
  }
  for (const cr of world.crew) {
    if (!cr) continue;
    if (cr.taskId) {
      const t = board.tasks[cr.taskId];
      if (!t) v.push(`crew ${cr.id} points to missing task ${cr.taskId}`);
      else if (t.claimedBy !== cr.id) v.push(`crew ${cr.id} owns task ${t.id} but task claims ${t.claimedBy}`);
    }
  }
  for (const key of Object.keys(board.dedupe)) {
    const id = board.dedupe[key];
    if (!board.tasks[id]) v.push(`dedupe key ${key} points to missing task ${id}`);
  }
  // water conservation sanity (inventory non-negative & finite)
  const inv = waterInventoryKg(world);
  if (!isFinite(inv) || inv < -1e-6) v.push(`water inventory invalid: ${inv}`);
  return v;
}

export { T, cellIdx };
