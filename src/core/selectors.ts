// Read-only selectors for render/ui/tests. Nothing here mutates the world.
import { T } from './tuning';
import { cellIdx, cellX, cellY } from './grid-utils';
import type { WorldState, MachineInstance, Task, PipeEdge, ThermalEdge, CrewState, RoadDef } from './types';
import { cabinAirTemp, crewAirTemp } from './systems/thermal';
import { createRoadSampler } from './systems/terrain';
import type { RoadSampler } from './systems/terrain';

// ---------------- road sampling (cached sampler; renderer & UI read the road profile through this selector)
let cachedRoadRef: RoadDef | null = null;
let cachedSampler: RoadSampler | null = null;
export function sampleRoad(world: WorldState, x: number) {
  if (cachedRoadRef !== world.road || !cachedSampler) {
    cachedRoadRef = world.road;
    cachedSampler = createRoadSampler(world.road);
  }
  return cachedSampler.sample(x);
}

// ---------------- vehicle / trip
export const speedMps = (w: WorldState) => Math.abs(w.vehicle.vx);
export const speedKmh = (w: WorldState) => Math.abs(w.vehicle.vx) * 3.6;
export const modeLabel = (w: WorldState) => (w.vehicle.mode === 'parked' ? '驻车' : '行进');

export function clockLabel(world: WorldState): string {
  // starts 18:00, 1 real second = 1 game second for HUD purposes
  const totalMin = 18 * 60 + Math.floor(world.scenario.elapsedS / 60);
  const hh = Math.floor(totalMin / 60) % 24;
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function routeProgress(world: WorldState): { x: number; poiX: number; remainM: number; segName: string } {
  return {
    x: world.vehicle.x,
    poiX: world.road.poiX,
    remainM: Math.max(0, world.road.poiX - world.vehicle.x),
    segName: '',
  };
}

// ---------------- machines
export function findMachineByKind(world: WorldState, kind: MachineInstance['kind']): MachineInstance | null {
  for (const m of world.machines) if (m && m.kind === kind) return m;
  return null;
}
export function machineCell(world: WorldState, m: MachineInstance): number {
  return cellIdx(m.x, m.y, world.grid.w);
}
export function machineCenterCell(world: WorldState, m: MachineInstance): { x: number; y: number } {
  return { x: m.x + m.w / 2, y: m.y + m.h / 2 };
}

// ---------------- valves / breaker
export interface ValveView {
  kind: 'pipe' | 'heat';
  edgeId: number;
  label: string; // 'V_water' | 'V_cab' | 'V_rad'
  open: boolean;
  name: string;
  key: string;
  cell: number; // representative cell for canvas hitbox
}
const VALVE_NAMES: Record<string, string> = { V_water: '净水阀', V_cab: '暖风阀', V_rad: '散热阀' };

export function getValves(world: WorldState): ValveView[] {
  const out: ValveView[] = [];
  const w = world.grid.w;
  for (const e of world.pipes.edges) {
    if (e && e.valve) {
      out.push({
        kind: 'pipe', edgeId: e.id, label: e.valve.label, open: e.valve.open,
        name: VALVE_NAMES[e.valve.label] ?? e.valve.label,
        key: e.valve.label === 'V_water' ? '1' : '1',
        cell: Math.round((e.a + e.b) / 2),
      });
    }
  }
  const heatCellFor = (edge: ThermalEdge): number => {
    // V_cab sits at cabinHeater cell, V_rad sits at radiator cell
    const m = edge.label === 'V_cab' ? findMachineByKind(world, 'cabinHeater') : findMachineByKind(world, 'radiator');
    const mm = findMachineByKind(world, 'engine');
    if (m) return cellIdx(m.x, m.y, w);
    if (mm) return cellIdx(mm.x, mm.y, w);
    return 0;
  };
  for (const e of world.thermal.edges) {
    if (e.kind === 'heatPipe' && e.valve) {
      out.push({
        kind: 'heat', edgeId: e.id, label: e.valve.label, open: e.valve.open,
        name: VALVE_NAMES[e.valve.label] ?? e.valve.label,
        key: e.valve.label === 'V_cab' ? '2' : '3',
        cell: heatCellFor(e),
      });
    }
  }
  // sort for display: water, cab, rad
  const order: Record<string, number> = { V_water: 0, V_cab: 1, V_rad: 2 };
  out.sort((a, b) => (order[a.label] ?? 9) - (order[b.label] ?? 9));
  return out;
}
export function getValveByLabel(world: WorldState, label: string): ValveView | null {
  return getValves(world).find((v) => v.label === label) ?? null;
}

export interface BreakerView {
  machineId: number;
  closed: boolean;
  tripped: boolean;
  awaitReset: boolean;
  fault: boolean;
  cell: number;
  tripProgress: number;
  label: string;
}
export function getBreaker(world: WorldState): BreakerView | null {
  const m = findMachineByKind(world, 'breaker');
  if (!m || !m.breaker) return null;
  const cell = cellIdx(m.x, m.y, world.grid.w);
  const comp = world.power.cellCircuit[cell] ?? 0;
  const fault = m.breaker.closed && !m.breaker.tripped && world.power.faults.some((f) => f.circuitId === comp);
  return {
    machineId: m.id,
    closed: m.breaker.closed,
    tripped: m.breaker.tripped,
    awaitReset: m.flags.awaitReset === true,
    fault,
    cell,
    tripProgress: m.breaker.closed && !m.breaker.tripped ? Math.min(1, m.breaker.tripIntegrator / (m.breaker.ratingKW * 1000 * m.breaker.tripTimeS)) : 0,
    label: m.breaker.tripped || m.flags.awaitReset ? '复位' : m.breaker.closed ? '断开' : '合闸',
  };
}

// ---------------- power summary
export interface PowerSummary {
  socKWh: number;
  capKWh: number;
  genW: number;
  demandW: number;
  servedW: number;
  faultW: number;
  chargeW: number;
  dischargeW: number;
  altW: number;
  loads: { name: string; kw: number; ratio: number; kind: string }[];
}
export function getPowerSummary(world: WorldState): PowerSummary {
  let soc = 0, cap = 0, gen = 0, demand = 0, served = 0, fault = 0, charge = 0, discharge = 0;
  for (const c of world.power.circuits) {
    soc += c.batterySOCkWh; cap += c.batteryCapKWh; gen += c.genW; demand += c.demandW; served += c.servedW;
    fault += c.faultW; charge += c.chargeW; discharge += c.dischargeW;
  }
  const loads: PowerSummary['loads'] = [];
  for (const m of world.machines) {
    if (m && m.portRole === 'load') loads.push({ name: m.name, kw: m.demandKW, ratio: m.powerRatio, kind: m.kind });
  }
  return { socKWh: soc, capKWh: cap, genW: gen, demandW: demand, servedW: served, faultW: fault, chargeW: charge, dischargeW: discharge, altW: world.vehicle.engine.alternatorLoadW, loads };
}

// ---------------- trim / mass
export interface TrimSummary {
  totalKg: number;
  comX: number;
  comY: number;
  trim: number; // + = rear heavy
  frontLoadN: number;
  rearLoadN: number;
  frontCompM: number;
  rearCompM: number;
  frontTravelM: number;
  rearTravelM: number;
  frontPct: number; // 0..1 share of vertical load on front
}
export function getTrim(world: WorldState): TrimSummary {
  const m = world.vehicle.mass;
  const total = Math.max(1, m.frontLoadN + m.rearLoadN);
  return {
    totalKg: m.totalKg, comX: m.comLocal.x, comY: m.comLocal.y, trim: m.trim,
    frontLoadN: m.frontLoadN, rearLoadN: m.rearLoadN,
    frontCompM: m.frontCompressionM, rearCompM: m.rearCompressionM,
    frontTravelM: world.chassis.frontAxle.travelM, rearTravelM: world.chassis.rearAxle.travelM,
    frontPct: m.frontLoadN / total,
  };
}

// ---------------- thermal
export function getTemps(world: WorldState): { engineC: number; cabinC: number; ambientC: number; warnC: number; derateC: number; maxC: number; engineNode: number } {
  const eng = findMachineByKind(world, 'engine');
  const node = eng && eng.tempNodeId >= 0 ? world.thermal.nodes[eng.tempNodeId] : null;
  return {
    engineC: node?.tempC ?? 0,
    cabinC: cabinAirTemp(world),
    ambientC: world.weather.ambientC,
    warnC: node?.derateC !== undefined ? (node.derateC - 8) : 95,
    derateC: node?.derateC ?? 106,
    maxC: node?.maxC ?? 132,
    engineNode: eng?.tempNodeId ?? -1,
  };
}

// ---------------- resources
export interface ResourceSummary {
  waterKg: number; waterCapKg: number;
  wasteKg: number; wasteCapKg: number;
  fuelKg: number; fuelCapKg: number;
}
export function getResources(world: WorldState): ResourceSummary {
  const wt = findMachineByKind(world, 'waterTank')?.tank;
  const st = findMachineByKind(world, 'wasteTank')?.tank;
  const ft = findMachineByKind(world, 'fuelTank')?.tank;
  return {
    waterKg: wt?.kg ?? 0, waterCapKg: wt?.capacityKg ?? 0,
    wasteKg: st?.kg ?? 0, wasteCapKg: st?.capacityKg ?? 0,
    fuelKg: ft?.kg ?? 0, fuelCapKg: ft?.capacityKg ?? 0,
  };
}

// ---------------- pipes
export interface PipeSummary {
  oldJointIntegrity: number;
  oldJointBurst: boolean;
  leaking: boolean;
  leakRateKgPerS: number;
  maxPressureBar: number;
  leakCell: number;
  valveOpen: boolean;
}
export function getPipeSummary(world: WorldState): PipeSummary {
  let old: PipeEdge | null = null;
  let leaking = false, leakRate = 0, maxP = 0, leakCell = -1;
  for (const e of world.pipes.edges) {
    if (!e) continue;
    if (e.label === '旧接头') old = e;
    if (e.leakRateKgPerS > 0) {
      leaking = true;
      leakRate += e.leakRateKgPerS;
      leakCell = e.spillCell;
    }
    maxP = Math.max(maxP, e.pressureBar);
  }
  return {
    oldJointIntegrity: old?.integrity ?? 1,
    oldJointBurst: !!old?.burst,
    leaking, leakRateKgPerS: leakRate, maxPressureBar: maxP, leakCell,
    valveOpen: getValveByLabel(world, 'V_water')?.open ?? false,
  };
}

// ---------------- crew / tasks
export function getCrewViews(world: WorldState): { id: number; name: string; shirt: string; hair: string; activity: string; pos: { x: number; y: number }; facing: number; cell: number; needs: CrewState['needs']; airC: number; taskLabel: string; stagger: number; workAnim: number }[] {
  const out = [];
  for (const cr of world.crew) {
    if (!cr) continue;
    const t = cr.taskId ? world.taskBoard.tasks[cr.taskId] : null;
    out.push({
      id: cr.id, name: cr.name, shirt: cr.shirt, hair: cr.hair, activity: cr.activity, pos: cr.pos, facing: cr.facing, cell: cr.cell,
      needs: cr.needs, airC: crewAirTemp(world, cr.cell), taskLabel: t ? t.label : '空闲', stagger: cr.staggerS, workAnim: cr.workAnimS,
    });
  }
  return out;
}
export function getActiveTasks(world: WorldState): Task[] {
  const out: Task[] = [];
  for (const t of world.taskBoard.tasks) if (t) out.push(t);
  out.sort((a, b) => a.priority - b.priority || a.id - b.id);
  return out;
}
export function getFires(world: WorldState): { cell: number; intensity: number; fuel: number }[] {
  return Object.keys(world.hazards.fires).map((k) => ({ cell: Number(k), intensity: world.hazards.fires[k].intensity, fuel: world.hazards.fires[k].fuel }));
}
export function cellOfXY(x: number, y: number, w: number = worldW()): number {
  return cellIdx(x, y, w);
}
function worldW(): number {
  return 12;
}
export { cellX, cellY, T };
