// Global constants — pure data, safe to import anywhere.
export const SIM_HZ = 60;
export const DT = 1 / SIM_HZ;

export const CELL_M = 0.5;
export const GRID_W = 12;
export const GRID_H = 4;

export const VIEW_W = 640;
export const VIEW_H = 360;
export const PX_PER_CELL = 32;
export const PX_PER_M = 64;

export const MAX_CATCHUP_STEPS = 5;

export const SAVE_VERSION = 1;
export const SAVE_FORMAT = 'rv-save' as const;

// Direction bitmask: from a cell toward N/E/S/W. E edge belongs to its west cell, N edge to its south cell.
export const BIT_N = 1;
export const BIT_E = 2;
export const BIT_S = 4;
export const BIT_W = 8;
export const DIR_NAMES = ['N', 'E', 'S', 'W'] as const;
export const DX = [0, 1, 0, -1] as const;
export const DY = [1, 0, -1, 0] as const;
export const OPP = [2, 3, 0, 1] as const; // N<->S, E<->W

export const HULL_LOSS_CELLS = 32; // boundary cell count (for docs)
