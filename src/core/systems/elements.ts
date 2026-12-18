// Liquid cellular automaton: shared cell capacity, potential = fill difference + effective-gravity bias (gLocal).
import { DX, DY } from '../constants';
import { T } from '../tuning';
import type { SimContext } from '../context';
import type { WorldState } from '../types';

export function stepElements(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const el = world.elements;
  const w = el.w;
  const h = el.h;
  const n = w * h;
  const cap = el.liquidCapL;
  const water = el.liquids.water;
  const waste = el.liquids.waste;

  // 1) relieve overflow (e.g., leak injected into a full cell): push excess upward first, then any neighbour with room
  for (let c = 0; c < n; c++) {
    let fill = water[c] + waste[c];
    if (fill <= cap + 1e-9) continue;
    let excess = fill - cap;
    const x = c % w;
    const y = Math.floor(c / w);
    const order = [0, 1, 3, 2]; // N first (up), then E, W, S
    for (const d of order) {
      if (excess <= 1e-9) break;
      const nx = x + DX[d];
      const ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nb = ny * w + nx;
      const room = cap - (water[nb] + waste[nb]);
      if (room <= 1e-9) continue;
      const move = Math.min(room, excess);
      const share = fill > 0 ? move / fill : 0;
      const mw = water[c] * share;
      const mws = waste[c] * share;
      water[c] -= mw; waste[c] -= mws;
      water[nb] += mw; waste[nb] += mws;
      excess -= move; fill -= move;
    }
    if (excess > 1e-9) {
      // nowhere to go: clamp (keeps arrays within capacity; logged invariant tolerances allow only overflow)
      const share = cap / (water[c] + waste[c]);
      water[c] *= share; waste[c] *= share;
    }
  }

  // 2) potential-driven flow
  const g = world.vehicle.gLocal;
  const gMag = Math.hypot(g.x, g.y) || 1;
  const downX = g.x / gMag;
  const downY = g.y / gMag;
  const reverse = ctx.tick % 2 === 1;
  const dirOrder = reverse ? [2, 3, 1, 0] : [2, 1, 3, 0]; // S, (W|E), (E|W), N
  const colStart = ctx.tick % 2; // alternate column sweep (bias reduction)

  for (let y = 0; y < h; y++) {
    for (let xi = 0; xi < w; xi++) {
      const x = colStart === 0 ? xi : w - 1 - xi;
      const c = y * w + x;
      for (const d of dirOrder) {
        const nx = x + DX[d];
        const ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nb = ny * w + nx;
        let fillC = water[c] + waste[c];
        if (fillC <= 1e-9) break;
        const fillN = water[nb] + waste[nb];
        const room = cap - fillN;
        if (room <= 1e-9) continue;
        const dot = DX[d] * downX + DY[d] * downY;
        const delta = (fillC - fillN) / cap + T.liquidGravityWeight * dot;
        if (delta <= T.liquidDeadband) continue;
        const move = Math.min(fillC * T.liquidMaxMoveFrac, room, T.liquidFlowLps * delta * dt);
        if (move <= 1e-9) continue;
        const fw = water[c] / fillC;
        const mw = move * fw;
        const mws = move - mw;
        water[c] -= mw; waste[c] -= mws;
        water[nb] += mw; waste[nb] += mws;
      }
    }
  }

  // 3) derived conductive liquid cache
  for (let c = 0; c < n; c++) el.conductiveL[c] = water[c] + waste[c];
}

/** Total liquid kg on the floor of a cell (for selectors). */
export function cellLiquidL(world: WorldState, cell: number): number {
  const el = world.elements;
  return (el.liquids.water[cell] ?? 0) + (el.liquids.waste[cell] ?? 0);
}
