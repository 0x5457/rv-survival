// Fire hazards: ignition from persistent short circuits, fuel consumption, deterministic-ish spread via rng('fire'),
// spread prevented into flooded cells, extinguish handling, machine burn damage.
import { T } from '../tuning';
import { neighbor, clamp } from '../grid-utils';
import { drawRng } from '../rng';
import type { SimContext } from '../context';
import type { WorldState } from '../types';

/** Fuel available for a cell to start/keep a fire (structure + machine + wire insulation). */
export function cellFireFuel(world: WorldState, cell: number): number {
  let fuel = 0;
  const st = world.grid.struct[cell];
  if (st === 'backwall' || st === 'floor' || st === 'window' || st === 'ladder' || st === 'door') fuel += T.fireFuelBackwall;
  if (world.grid.machineAt[cell]) fuel += T.fireFuelMachine;
  const wm = world.grid.wires;
  if ((wm.power[cell] ?? 0) !== 0 || (wm.signal[cell] ?? 0) !== 0) fuel += T.fireFuelWire;
  return fuel;
}

export function igniteCell(world: WorldState, ctx: SimContext, cell: number, cause: 'short' | 'overheat' | 'spread'): void {
  const key = String(cell);
  if (world.hazards.fires[key]) return;
  const fuel = cellFireFuel(world, cell);
  if (fuel <= 0.02) return;
  world.hazards.fires[key] = { intensity: T.fireIgniteIntensity, fuel };
  ctx.emit({ type: 'fireStarted', cell, cause });
  world.scenario.stats.firesStarted++;
}

export function extinguishCell(world: WorldState, ctx: SimContext, cell: number): void {
  const key = String(cell);
  if (world.hazards.fires[key]) {
    delete world.hazards.fires[key];
    ctx.emit({ type: 'fireOut', cell });
  }
}

export function stepHazards(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const hz = world.hazards;
  const fires = hz.fires;
  const w = world.grid.w;
  const h = world.grid.h;
  if (typeof world.flags.fireSprayCooldownS === 'number' && world.flags.fireSprayCooldownS > 0) {
    world.flags.fireSprayCooldownS = Math.max(0, world.flags.fireSprayCooldownS - dt);
  }

  // 1) ignition from persistent short-circuit faults
  for (const f of world.power.faults) {
    const durationS = (world.tick - f.startedTick) / 60;
    if (durationS >= T.shortIgniteDelayS && !fires[String(f.cell)] && cellFireFuel(world, f.cell) > 0.02) {
      igniteCell(world, ctx, f.cell, 'short');
    }
  }

  // 2) burning cells: grow, consume fuel, spread, damage occupants, burn out
  const keys = Object.keys(fires)
    .map(Number)
    .sort((a, b) => a - b);
  for (const cell of keys) {
    const fc = fires[String(cell)];
    if (!fc) continue;
    fc.intensity = Math.min(1, fc.intensity + T.fireIntensityGrow * dt);
    fc.fuel = Math.max(0, fc.fuel - T.fireBurnRate * fc.intensity * dt);

    const mid = world.grid.machineAt[cell];
    if (mid) {
      const m = world.machines[mid];
      if (m) m.health = clamp(m.health - T.fireDamageRate * fc.intensity * dt, 0, 1);
    }

    for (let d = 0; d < 4; d++) {
      const nb = neighbor(cell, d, w, h);
      if (nb < 0) continue;
      if (fires[String(nb)]) continue;
      if ((world.elements.conductiveL[nb] ?? 0) > 1.0) continue;
      if (cellFireFuel(world, nb) <= 0.05) continue;
      const p = T.fireSpreadBase * fc.intensity * dt;
      if (drawRng(world.rng, 'fire') < p) {
        igniteCell(world, ctx, nb, 'spread');
        ctx.emit({ type: 'fireSpread', from: cell, to: nb });
      }
    }

    if (fc.fuel <= 0 || fc.intensity <= 0.015) {
      delete fires[String(cell)];
      ctx.emit({ type: 'fireOut', cell });
    }
  }
}
