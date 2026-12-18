// Grid helpers for crew navigation (floor-row walking in MVP-1).
import { DX, DY } from '../constants';
import { cellX, cellY, manhattan } from '../grid-utils';
import type { WorldState } from '../types';

export function isWalkable(world: WorldState, cell: number): boolean {
  if (cell < 0 || cell >= world.grid.w * world.grid.h) return false;
  if (cellY(cell, world.grid.w) !== 0) return false;
  return world.grid.machineAt[cell] === 0;
}

export function walkableCells(world: WorldState): number[] {
  const out: number[] = [];
  for (let c = 0; c < world.grid.w * world.grid.h; c++) if (isWalkable(world, c)) out.push(c);
  return out;
}

/** Walkable cell with minimum Manhattan distance to any of targetCells (tie: lowest cell index). */
export function nearestWalkableCell(world: WorldState, targetCells: number[]): number {
  let best = -1;
  let bestD = Infinity;
  for (const w of walkableCells(world)) {
    for (const t of targetCells) {
      const d = manhattan(w, t, world.grid.w);
      if (d < bestD) {
        bestD = d;
        best = w;
      }
    }
  }
  return best;
}

/** A* on walkable cells (4-neighbour). Returns path including start and goal, or null. */
export function findPath(world: WorldState, from: number, to: number): number[] | null {
  if (!isWalkable(world, from) || !isWalkable(world, to)) return null;
  if (from === to) return [from];
  const w = world.grid.w;
  const h = world.grid.h;
  const n = w * h;
  const gScore = new Array<number>(n).fill(Infinity);
  const came = new Array<number>(n).fill(-1);
  const closed = new Array<boolean>(n).fill(false);
  const open: number[] = [from];
  gScore[from] = 0;
  const f = (c: number) => gScore[c] + manhattan(c, to, w) * 1.001;
  while (open.length > 0) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (f(open[i]) < f(open[bi])) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur === to) {
      const path: number[] = [cur];
      let c = cur;
      while (came[c] !== -1) {
        c = came[c];
        path.push(c);
      }
      path.reverse();
      return path;
    }
    closed[cur] = true;
    const cx = cellX(cur, w);
    const cy = cellY(cur, w);
    for (let d = 0; d < 4; d++) {
      const nx = cx + DX[d];
      const ny = cy + DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nb = ny * w + nx;
      if (closed[nb] || !isWalkable(world, nb)) continue;
      const tentative = gScore[cur] + 1;
      if (tentative < gScore[nb]) {
        came[nb] = cur;
        gScore[nb] = tentative;
        if (!open.includes(nb)) open.push(nb);
      }
    }
  }
  return null;
}
