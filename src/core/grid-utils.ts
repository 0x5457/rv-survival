import { CELL_M, GRID_W, GRID_H, DX, DY } from './constants';
import type { Cell, Vec2 } from './types';

export const cellX = (cell: Cell, w: number = GRID_W): number => cell % w;
export const cellY = (cell: Cell, w: number = GRID_W): number => Math.floor(cell / w);
export const cellIdx = (x: number, y: number, w: number = GRID_W): number => y * w + x;
export const inGrid = (x: number, y: number, w: number = GRID_W, h: number = GRID_H): boolean =>
  x >= 0 && y >= 0 && x < w && y < h;

/** Neighbor cell in direction d (0=N,1=E,2=S,3=W), or -1 if out of bounds. */
export function neighbor(cell: Cell, d: number, w: number = GRID_W, h: number = GRID_H): number {
  const x = cellX(cell, w) + DX[d];
  const y = cellY(cell, w) + DY[d];
  return inGrid(x, y, w, h) ? y * w + x : -1;
}

/** Chassis-local meters of a cell's center (origin = grid center, +x front, +y up). */
export function cellCenterLocal(cell: Cell, w: number = GRID_W, h: number = GRID_H): Vec2 {
  return {
    x: (cellX(cell, w) + 0.5 - w / 2) * CELL_M,
    y: (cellY(cell, w) + 0.5 - h / 2) * CELL_M,
  };
}

export function cellCenterXLocal(cell: Cell, w: number = GRID_W): number {
  return (cellX(cell, w) + 0.5 - w / 2) * CELL_M;
}

/** Chassis-local y of the floor surface (bottom of row 0). */
export const FLOOR_LOCAL_Y = -(GRID_H / 2) * CELL_M; // −1.0 m

export function manhattan(a: Cell, b: Cell, w: number = GRID_W): number {
  return Math.abs(cellX(a, w) - cellX(b, w)) + Math.abs(cellY(a, w) - cellY(b, w));
}

export function edgeKey(a: Cell, b: Cell): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}
