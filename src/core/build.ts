// Parked build & edit mode helpers (MVP-2 step 1): module place/remove/move, plant thermal topology rebuild,
// power/signal wire edge toggling, conduit pipe edge toggling. All mutations are plain JSON state (save-friendly).
import { BIT_N, BIT_E, BIT_S, BIT_W } from './constants';
import { MODULE_DEFS } from './data';
import { T } from './tuning';
import { cellIdx, cellX, cellY, neighbor } from './grid-utils';
import type { WorldState, MachineInstance, PipeEdge, ThermalEdge } from './types';

// ------------------------------------------------------------------ placement helpers
/** In-bounds cells covered by a module footprint anchored at bottom-left cell (x, y). */
export function footprintCells(world: WorldState, defId: string, x: number, y: number): number[] {
  const def = MODULE_DEFS[defId];
  if (!def) return [];
  const [w, h] = def.size;
  const gw = world.grid.w;
  const gh = world.grid.h;
  const out: number[] = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const cx = x + dx;
      const cy = y + dy;
      if (cx >= 0 && cy >= 0 && cx < gw && cy < gh) out.push(cellIdx(cx, cy, gw));
    }
  }
  return out;
}

/** Full footprint is inside the grid (no silent clipping)? */
export function fitsInGrid(world: WorldState, defId: string, x: number, y: number): boolean {
  const def = MODULE_DEFS[defId];
  if (!def) return false;
  const [w, h] = def.size;
  return x >= 0 && y >= 0 && x + w <= world.grid.w && y + h <= world.grid.h;
}

/** Validation for placing (or moving, via ignoreMachineId) a module at bottom-left cell (x, y). */
export function canPlaceModule(
  world: WorldState,
  defId: string,
  x: number,
  y: number,
  ignoreMachineId = 0,
): { ok: true } | { ok: false; reason: string } {
  const def = MODULE_DEFS[defId];
  if (!def) return { ok: false, reason: '未知的设备类型' };
  if (!fitsInGrid(world, defId, x, y)) return { ok: false, reason: '超出车厢范围' };
  const gw = world.grid.w;
  const [w, h] = def.size;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const c = cellIdx(x + dx, y + dy, gw);
      const mid = world.grid.machineAt[c];
      if (mid && mid !== ignoreMachineId) return { ok: false, reason: '该位置已被其他设备占用' };
      for (const it of world.items) {
        if (it && it.cell === c) return { ok: false, reason: '该格放有压舱物，请先搬走再放置' };
      }
      for (const cr of world.crew) {
        if (cr && (cr.cell === c || cr.cell + gw === c)) return { ok: false, reason: '船员正站在该位置，请等其走开或换个位置' };
      }
    }
  }
  return { ok: true };
}

function computePowerPort(defId: string, x: number, y: number, gw: number): number {
  const def = MODULE_DEFS[defId];
  if (!def) return -1;
  if (def.portRole === 'load' || def.portRole === 'source' || def.portRole === 'battery') {
    const off = def.powerPort ?? [0, 0];
    return cellIdx(x + off[0], y + off[1], gw);
  }
  if (def.portRole === 'breaker') return cellIdx(x, y, gw);
  return -1;
}

/** Creates & registers a new machine instance from a module def (fresh state: empty tanks, 0.6 kWh spare battery). */
export function placeModule(world: WorldState, defId: string, x: number, y: number): MachineInstance {
  const def = MODULE_DEFS[defId];
  if (!def) throw new Error(`unknown module def ${defId}`);
  const gw = world.grid.w;
  const id = world.machines.length;
  const [w, h] = def.size;
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) world.grid.machineAt[cellIdx(x + dx, y + dy, gw)] = id;
  let tempNodeId = -1;
  if (def.thermal) {
    tempNodeId = world.thermal.nodes.length;
    world.thermal.nodes.push({
      id: tempNodeId,
      kind: 'machine',
      label: def.id,
      tempC: Math.max(0, world.weather.ambientC),
      capacityJK: def.thermal.capacityJK,
      qInW: 0,
      warnC: def.thermal.warnC,
      derateC: def.thermal.derateC,
      maxC: def.thermal.maxC,
      machineId: id,
    });
    world.thermal.machineNode[String(id)] = tempNodeId;
  }
  const m: MachineInstance = {
    id,
    defId,
    kind: def.kind,
    name: def.name,
    x,
    y,
    w,
    h,
    massKg: def.massKg,
    enabled: true,
    health: 1,
    powerRatio: def.portRole === 'load' ? 0 : 1,
    tempNodeId,
    work: { progress: 0, active: false, rate: 0 },
    flags: {},
    portRole: def.portRole,
    powerPort: computePowerPort(defId, x, y, gw),
    demandKW: def.demandKW ?? 0,
    priority: def.priority ?? 2,
    conductive: def.conductive ?? false,
  };
  if (def.tank) m.tank = { fluid: def.tank.fluid, kg: 0, capacityKg: def.tank.capacityKg, tempC: 20 };
  if (def.battery) {
    m.battery = {
      socKWh: 0.6,
      capacityKWh: def.battery.capacityKWh,
      maxChargeKW: def.battery.maxChargeKW,
      maxDischargeKW: def.battery.maxDischargeKW,
      roundTrip: def.battery.roundTrip,
    };
  }
  if (def.breaker) {
    m.breaker = { closed: true, tripped: false, ratingKW: def.breaker.ratingKW, tripTimeS: def.breaker.tripTimeS, tripIntegrator: 0 };
  }
  world.machines.push(m);
  rebuildPlantTopology(world);
  world.power.faults = [];
  return m;
}

/** Removes a machine: clears cells, disposes its thermal node & plant links, vents any tank contents. */
export function removeMachine(world: WorldState, machineId: number): boolean {
  const m = world.machines[machineId];
  if (!m) return false;
  const gw = world.grid.w;
  for (let dy = 0; dy < m.h; dy++) {
    for (let dx = 0; dx < m.w; dx++) {
      const c = cellIdx(m.x + dx, m.y + dy, gw);
      if (world.grid.machineAt[c] === machineId) world.grid.machineAt[c] = 0;
    }
  }
  if (m.tempNodeId >= 0) {
    const nodeId = m.tempNodeId;
    world.thermal.edges = world.thermal.edges.filter((e) => e.a !== nodeId && e.b !== nodeId);
    const node = world.thermal.nodes[nodeId];
    if (node) {
      node.machineId = undefined;
      node.label = 'removed';
      node.capacityJK = 1e9;
      node.tempC = world.weather.ambientC;
      node.qInW = 0;
      node.warnC = undefined;
      node.derateC = undefined;
      node.maxC = undefined;
    }
    delete world.thermal.machineNode[String(machineId)];
  }
  world.machines[machineId] = null;
  rebuildPlantTopology(world);
  world.power.faults = [];
  world.power.circuits = [];
  return true;
}

/** Moves a machine to a new anchor cell, preserving its internal state (tank contents, SOC, breaker...). */
export function moveMachine(world: WorldState, machineId: number, x: number, y: number): boolean {
  const m = world.machines[machineId];
  if (!m) return false;
  const gw = world.grid.w;
  for (let dy = 0; dy < m.h; dy++) {
    for (let dx = 0; dx < m.w; dx++) {
      const c = cellIdx(m.x + dx, m.y + dy, gw);
      if (world.grid.machineAt[c] === machineId) world.grid.machineAt[c] = 0;
    }
  }
  m.x = x;
  m.y = y;
  for (let dy = 0; dy < m.h; dy++) for (let dx = 0; dx < m.w; dx++) world.grid.machineAt[cellIdx(x + dx, y + dy, gw)] = machineId;
  m.powerPort = computePowerPort(m.defId, x, y, gw);
  rebuildPlantTopology(world);
  world.power.faults = [];
  world.power.circuits = [];
  return true;
}

// ------------------------------------------------------------------ plant thermal topology (heat pipes / radiator / heater edges)
/**
 * Re-links role-based thermal edges from the current engine / radiator / cabinHeater machines:
 *   engine --[heatPipe V_rad]-- radiator --[radiator]-- env
 *   engine --[heatPipe V_cab, maxHeatW]-- cabinHeater --[heater]-- each 4-neighbour cell of its footprint
 * Valve open states persist across rebuilds when the valve label still exists. Node indices live on machines.
 */
export function rebuildPlantTopology(world: WorldState): void {
  const th = world.thermal;
  let radOpen = true;
  let cabOpen = false;
  let radFound = false;
  let cabFound = false;
  for (const e of th.edges) {
    if (e.kind === 'heatPipe' && e.valve) {
      if (e.valve.label === 'V_rad') {
        radOpen = e.valve.open;
        radFound = true;
      } else if (e.valve.label === 'V_cab') {
        cabOpen = e.valve.open;
        cabFound = true;
      }
    }
  }
  th.edges = th.edges.filter((e) => !(e.kind === 'heatPipe' || e.kind === 'radiator' || e.kind === 'heater'));
  const eng = world.machines.find((m) => m && m.kind === 'engine') ?? null;
  const rad = world.machines.find((m) => m && m.kind === 'radiator') ?? null;
  const heater = world.machines.find((m) => m && m.kind === 'cabinHeater') ?? null;
  if (!eng || eng.tempNodeId < 0) return;
  const engNode = eng.tempNodeId;
  const add = (a: number, b: number, g: number, kind: ThermalEdge['kind'], extra: Partial<ThermalEdge> = {}): void => {
    const e: ThermalEdge = { id: th.nextEdgeId++, a, b, gWPerK: g, kind, valve: null, ...extra };
    th.edges.push(e);
  };
  if (rad && rad.tempNodeId >= 0) {
    add(engNode, rad.tempNodeId, T.heatPipeRadG, 'heatPipe', {
      valve: { open: radFound ? radOpen : true, control: 'manual', label: 'V_rad' },
      label: 'V_rad',
    });
    add(rad.tempNodeId, th.envNode, T.radiatorG, 'radiator', { label: 'radiator' });
  }
  if (heater && heater.tempNodeId >= 0) {
    add(engNode, heater.tempNodeId, T.heatPipeCabG, 'heatPipe', {
      valve: { open: cabFound ? cabOpen : false, control: 'manual', label: 'V_cab' },
      maxHeatW: T.cabPipeMaxW,
      label: 'V_cab',
    });
    const gw = world.grid.w;
    const foot = new Set<number>();
    for (let dy = 0; dy < heater.h; dy++) for (let dx = 0; dx < heater.w; dx++) foot.add(cellIdx(heater.x + dx, heater.y + dy, gw));
    const adj = new Set<number>();
    for (const c of foot) {
      for (let d = 0; d < 4; d++) {
        const nb = neighbor(c, d, gw, world.grid.h);
        if (nb >= 0 && !foot.has(nb)) adj.add(nb);
      }
    }
    for (const c of Array.from(adj).sort((a, b) => a - b)) add(heater.tempNodeId, th.nodeOfCell[c], T.heaterToCellG, 'heater', {});
  }
}

// ------------------------------------------------------------------ edge (wire / pipe) editing
function edgeBit(fromX: number, fromY: number, toX: number, toY: number): { a: number; b: number } | null {
  if (toX === fromX + 1 && toY === fromY) return { a: BIT_E, b: BIT_W };
  if (toX === fromX - 1 && toY === fromY) return { a: BIT_W, b: BIT_E };
  if (toX === fromX && toY === fromY + 1) return { a: BIT_N, b: BIT_S };
  if (toX === fromX && toY === fromY - 1) return { a: BIT_S, b: BIT_N };
  return null;
}

function areAdjacent(world: WorldState, a: number, b: number): { ax: number; ay: number; bx: number; by: number } | null {
  const gw = world.grid.w;
  const gh = world.grid.h;
  const ax = cellX(a, gw);
  const ay = cellY(a, gw);
  const bx = cellX(b, gw);
  const by = cellY(b, gw);
  if (ax < 0 || ay < 0 || ax >= gw || ay >= gh || bx < 0 || by < 0 || bx >= gw || by >= gh) return null;
  if (Math.abs(ax - bx) + Math.abs(ay - by) !== 1) return null;
  return { ax, ay, bx, by };
}

function setMaskEdge(mask: number[], a: number, b: number, ax: number, ay: number, bx: number, by: number, on: boolean): void {
  const bits = edgeBit(ax, ay, bx, by);
  if (!bits) return;
  if (on) {
    mask[a] |= bits.a;
    mask[b] |= bits.b;
  } else {
    mask[a] &= ~bits.a;
    mask[b] &= ~bits.b;
  }
}

/** Toggles a power / signal wire edge between two orthogonally adjacent cells. Returns the new state, or null if invalid. */
export function toggleWireEdge(world: WorldState, kind: 'power' | 'signal', a: number, b: number): boolean | null {
  const adj = areAdjacent(world, a, b);
  if (!adj) return null;
  const mask = world.grid.wires[kind];
  const bits = edgeBit(adj.ax, adj.ay, adj.bx, adj.by);
  if (!bits) return null;
  const exists = (mask[a] & bits.a) !== 0 && (mask[b] & bits.b) !== 0;
  setMaskEdge(mask, a, b, adj.ax, adj.ay, adj.bx, adj.by, !exists);
  return !exists;
}

/**
 * Toggles a conduit pipe edge (water / waste / exhaust) between two orthogonally adjacent cells.
 * On: creates a fresh PipeEdge synced with the grid masks. Off: removes the edge (venting any liquid contents into its spill cell).
 */
export function togglePipeEdge(world: WorldState, kind: 'water' | 'waste' | 'exhaust', a: number, b: number): boolean | null {
  const adj = areAdjacent(world, a, b);
  if (!adj) return null;
  const gw = world.grid.w;
  let ca = a;
  let cb = b;
  if (cellY(cb, gw) < cellY(ca, gw) || (cellY(cb, gw) === cellY(ca, gw) && cellX(cb, gw) < cellX(ca, gw))) {
    const t = ca;
    ca = cb;
    cb = t;
  }
  const edges = world.pipes.edges;
  let existing: PipeEdge | null = null;
  for (const e of edges) {
    if (e && e.kind === kind && e.a === ca && e.b === cb) {
      existing = e;
      break;
    }
  }
  if (existing) {
    for (const c of existing.contents) {
      if ((c.fluid === 'water' || c.fluid === 'waste') && c.kg > 0) {
        const arr = world.elements.liquids[c.fluid];
        if (arr) arr[existing.spillCell] = (arr[existing.spillCell] ?? 0) + c.kg;
      }
    }
    const idx = edges.indexOf(existing);
    if (idx >= 0) edges[idx] = null;
    setMaskEdge(world.grid.pipes[kind], a, b, adj.ax, adj.ay, adj.bx, adj.by, false);
    return false;
  }
  const id = world.pipes.nextId++;
  const edge: PipeEdge = {
    id,
    kind,
    a: ca,
    b: cb,
    capacityKg: T.pipeCapacityKg,
    flowRateKgPerS: T.pipeFlowRateKgPerS,
    contents: [],
    integrity: 1,
    valve: null,
    spillCell: ca,
    pressureBar: T.pipePressureBase,
    leakRateKgPerS: 0,
    burst: false,
    component: 0,
    distToSink: 0,
    blocked: false,
    pressureBoost: 0,
  };
  while (edges.length <= id) edges.push(null);
  edges[id] = edge;
  setMaskEdge(world.grid.pipes[kind], a, b, adj.ax, adj.ay, adj.bx, adj.by, true);
  return true;
}
