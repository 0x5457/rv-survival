// Core data structures — every field inside WorldState is plain JSON-friendly data (no Map/Set/class/typed arrays).
import type { PipeKind, WireKind, FluidId, MachineKind, StructKind, Gear, VehicleMode, TaskKind, TaskPriority, TaskTarget, DomainEvent, Command } from './types-enums';

export type * from './types-enums';

export type Tick = number;
export type EntityId = number; // dense array index, 1-based; 0 = none
export type Cell = number; // y * w + x
export type Vec2 = { x: number; y: number };

// ---------------------------------------------------------------- chassis / vehicle
export interface AxleDef {
  anchorLocal: Vec2; // chassis-local meters (origin = grid center, +x front, +y up)
  travelM: number;
  kSpringNPerM: number;
  cDampNsPerM: number;
  wheelRadiusM: number;
  drive: boolean;
  muScale: number;
}

export interface EngineDef {
  maxKW: number;
  idleMechKW: number;
  idleHeatW: number;
  heatPerKW: number;
  heatPerAltW: number;
  fuelPerKWsKg: number;
  idleFuelKgPerS: number;
  derateFactor: number;
  altMaxW: number;
  altPerKW: number;
  regenMaxW: number;
  windMaxW: number;
  windCoefWPerMps2: number;
}

export interface JackDef {
  deployTimeS: number;
  anchorFrontX: number;
  anchorRearX: number;
}

export interface ChassisDef {
  gridW: number;
  gridH: number;
  baseMassKg: number;
  baseInertiaKgM2: number;
  baseComLocal: Vec2;
  frontAxle: AxleDef;
  rearAxle: AxleDef;
  engine: EngineDef;
  jacks: JackDef;
  dragCdA: number;
  rollingResistance: number;
  aeroDensity: number;
  maxDriveForceN: Record<Gear, number>;
}

export interface CruiseState {
  enabled: boolean;
  targetMps: number;
  throttle: number;
  brake: number;
  integ: number;
  prevErr: number;
}

export interface EngineState {
  running: boolean;
  rpm: number;
  throttle: number;
  mechKW: number;
  heatW: number;
  alternatorAvailW: number;
  electricalLoadW: number;
  alternatorLoadW: number;
  loadFactor: number;
  fuelKgPerS: number;
  derated: boolean;
  cutIgnition: boolean;
  regenAvailW: number;
}

export interface AxleState {
  compressionM: number;
  compressionVel: number;
  contact: boolean;
  normalN: number;
  wheelSpinRad: number;
  driveN: number;
  brakeN: number;
  contactX: number; // world x of contact point (derived)
}

export interface JackState {
  target: 'stowed' | 'deployed';
  progress: number; // 0..1
  locked: boolean;
}

export interface MassState {
  totalKg: number;
  comLocal: Vec2;
  inertiaKgM2: number;
  frontLoadN: number;
  rearLoadN: number;
  frontCompressionM: number;
  rearCompressionM: number;
  trim: number; // −1..+1, + = more load on rear
  revision: number;
}

export interface VehicleState {
  mode: VehicleMode;
  x: number;
  y: number;
  theta: number; // rad, + = nose up
  vx: number;
  vy: number;
  omega: number;
  gLocal: Vec2;
  accelLocal: Vec2;
  jolt: number;
  slope: number;
  gear: Gear;
  cruise: CruiseState;
  manualBrake: number;
  engine: EngineState;
  axles: { front: AxleState; rear: AxleState };
  jacks: JackState;
  mass: MassState;
  bumpCooldownS: number;
}

// ---------------------------------------------------------------- world
export interface FluidStack {
  fluid: FluidId;
  kg: number;
  tempC: number;
}

export interface GridState {
  w: number;
  h: number;
  struct: StructKind[];
  machineAt: EntityId[];
  pipes: Record<PipeKind, number[]>;
  wires: Record<WireKind, number[]>;
}

export type PortRole = 'none' | 'load' | 'source' | 'battery' | 'breaker';

export interface MachineInstance {
  id: EntityId;
  defId: string;
  kind: MachineKind;
  name: string;
  x: number; // bottom-left cell x
  y: number;
  w: number;
  h: number;
  massKg: number;
  enabled: boolean;
  health: number;
  powerRatio: number;
  tempNodeId: number;
  work: { progress: number; active: boolean; rate: number };
  flags: Record<string, number | boolean>;
  // power attachment
  portRole: PortRole;
  powerPort: Cell; // -1 if none
  demandKW: number;
  priority: number;
  // capabilities
  tank?: { fluid: FluidId; kg: number; capacityKg: number; tempC: number };
  battery?: { socKWh: number; capacityKWh: number; maxChargeKW: number; maxDischargeKW: number; roundTrip: number };
  breaker?: { closed: boolean; tripped: boolean; ratingKW: number; tripTimeS: number; tripIntegrator: number };
  conductive?: boolean;
  // derived per-step
  outKW?: number;
  flagOn?: boolean;
}

// ---------------------------------------------------------------- pipes
export interface PipeValve {
  open: boolean;
  control: 'manual' | 'signal';
  label: string;
}

export interface PipeEdge {
  id: EntityId;
  kind: Exclude<PipeKind, 'heat'>;
  a: Cell;
  b: Cell;
  capacityKg: number;
  flowRateKgPerS: number;
  contents: FluidStack[];
  integrity: number;
  valve: PipeValve | null;
  label?: string;
  spillCell: Cell;
  // derived each pipe step
  pressureBar: number;
  leakRateKgPerS: number;
  burst: boolean;
  component: number;
  distToSink: number;
  blocked: boolean;
  pressureBoost: number;
  wasLeaking?: boolean;
  wasBurst?: boolean;
}

export interface PipeState {
  edges: (PipeEdge | null)[];
  nextId: number;
}

// ---------------------------------------------------------------- power
export interface ShortFault {
  cell: Cell;
  circuitId: number;
  powerKW: number;
  liquidL: number;
  startedTick: Tick;
}

export interface PowerCircuitView {
  id: number;
  genW: number;
  faultW: number;
  demandW: number;
  servedW: number;
  ratioByTier: number[];
  chargeW: number;
  dischargeW: number;
  batterySOCkWh: number;
  batteryCapKWh: number;
  hasSource: boolean;
}

export interface PowerState {
  cellCircuit: number[];
  circuits: PowerCircuitView[];
  faults: ShortFault[];
}

// ---------------------------------------------------------------- thermal
export type ThermalEdgeKind = 'conduction' | 'heatPipe' | 'hull' | 'radiator' | 'heater';

export interface ThermalNode {
  id: number;
  kind: 'cell' | 'machine' | 'env';
  label: string;
  tempC: number;
  capacityJK: number;
  qInW: number;
  warnC?: number;
  derateC?: number;
  maxC?: number;
  machineId?: EntityId;
}

export interface HeatValve {
  open: boolean;
  control: 'manual' | 'signal';
  label: string;
}

export interface ThermalEdge {
  id: number;
  a: number;
  b: number;
  gWPerK: number;
  kind: ThermalEdgeKind;
  valve: HeatValve | null;
  maxHeatW?: number;
  maxHeatWPerMps?: number;
  label?: string;
}

export interface ThermalState {
  nodes: ThermalNode[];
  edges: ThermalEdge[];
  envNode: number;
  nodeOfCell: number[];
  env: { airC: number; roadC: number };
  nextEdgeId: number;
  machineNode: Record<string, number>;
}

// ---------------------------------------------------------------- elements / hazards
export interface ElementState {
  w: number;
  h: number;
  liquidCapL: number;
  liquids: Record<string, number[]>;
  conductiveL: number[];
}

export interface FireCell {
  intensity: number;
  fuel: number;
}

export interface ShortMemo {
  startedTick: Tick;
  powerKW: number;
  comp: number;
}

export interface HazardState {
  fires: Record<string, FireCell>;
  shortMemo: Record<string, ShortMemo>;
  shockCooldownS: number;
  joltCooldownS: number;
}

// ---------------------------------------------------------------- crew / tasks / items
export interface CrewNeeds {
  hunger: number; // 0..1
  bodyTempC: number;
  stamina: number; // 0..1
  morale: number; // 0..1
  health: number; // 0..1
  toxin: number; // 0..1 (reserved for gas pass)
}

export type CrewActivity = 'idle' | 'moving' | 'working' | 'stagger' | 'down';

export interface CrewState {
  id: EntityId;
  name: string;
  shirt: string;
  hair: string;
  massKg: number;
  pos: Vec2; // chassis-local meters, feet x & floor y
  facing: -1 | 1;
  cell: Cell; // current floor cell (walkable cell the crew stands in or moves from)
  path: Cell[];
  pathIndex: number;
  activity: CrewActivity;
  needs: CrewNeeds;
  taskId: EntityId;
  staggerS: number;
  reactS: number;
  workAnimS: number;
  movingCell: Cell;
  movingT: number;
}

export interface ItemInstance {
  id: EntityId;
  defId: string;
  name: string;
  massKg: number;
  cell: Cell;
  itemKind: 'ballast';
}

export interface Task {
  id: EntityId;
  kind: TaskKind;
  priority: TaskPriority;
  target: TaskTarget;
  dedupeKey: string;
  workCell: Cell;
  claimedBy: EntityId;
  forCrew: EntityId;
  progress: number;
  durationS: number;
  createdAt: Tick;
  label: string;
}

export interface TaskBoard {
  tasks: (Task | null)[];
  dedupe: Record<string, EntityId>;
  nextId: number;
}

// ---------------------------------------------------------------- road / route / scenario
export type SurfaceId = 'asphalt' | 'gravel' | 'sand' | 'mud';

export interface RoadSeg {
  lenM: number;
  y0: number;
  y1: number;
  surface: SurfaceId;
  bumpAmpM?: number;
  bumpLenM?: number;
  name?: string;
}

export interface RoadDef {
  segments: RoadSeg[];
  poiX: number;
  poiName: string;
  startX: number;
}

export interface SurfaceDef {
  id: SurfaceId;
  mu: number;
  crr: number;
  name: string;
}

export interface WeatherKeyframe {
  atS: number;
  ambientC: number;
  transitionS: number;
  current: 'clear' | 'coldNight' | 'sandstorm' | 'acidRain';
}

export interface WeatherState {
  current: 'clear' | 'coldNight' | 'sandstorm' | 'acidRain';
  ambientC: number;
  windMps: number;
  timelineIndex: number;
  timeline: WeatherKeyframe[];
}

export interface TipDef {
  atS: number;
  text: string;
  id: string;
}

export interface ScenarioState {
  id: string;
  title: string;
  elapsedS: number;
  state: 'running' | 'success' | 'failed';
  objectives: Record<string, { label: string; value: number; done: boolean }>;
  tips: TipDef[];
  activeTip?: { id: string; text: string; ageS: number } | null;
  summary?: ScenarioSummary | null;
  stats: { firesStarted: number; shortCircuits: number; pipeBursts: number; breakerTrips: number; staggers: number; crewTasksDone: number };
  pump?: { active: boolean; rateKgPerS: number; running: boolean; elapsedS: number };
  endReason?: string;
}

export interface ScenarioSummary {
  timeS: number;
  firesStarted: number;
  shortCircuits: number;
  pipeBursts: number;
  breakerTrips: number;
  crewTasksDone: number;
  minBodyTempC: number;
  batterySOCkWh: number;
  waterKg: number;
  fuelKg: number;
  waterStartKg: number;
  comShiftM: number;
  rearLoadDeltaN: number;
  result: 'success' | 'failed';
  reason: string;
  // star rating: 1★ success, +1★ zero fire, +1★ engine never derated
  stars: number;
  rank: string;
  zeroFire: boolean;
  zeroDerate: boolean;
}

// ---------------------------------------------------------------- world root
export interface WorldState {
  format: 'rv-world';
  version: number;
  tick: Tick;
  seed: number;
  defsHash: string;
  rng: Record<string, number>;
  chassis: ChassisDef;
  vehicle: VehicleState;
  grid: GridState;
  machines: (MachineInstance | null)[];
  pipes: PipeState;
  power: PowerState;
  thermal: ThermalState;
  elements: ElementState;
  hazards: HazardState;
  crew: (CrewState | null)[];
  items: (ItemInstance | null)[];
  taskBoard: TaskBoard;
  road: RoadDef;
  route: { localX: number; arrivedPoiId?: string };
  weather: WeatherState;
  scenario: ScenarioState;
  flags: Record<string, number | boolean>;
  derived: {
    inWater?: number[];
    initialComX?: number;
    initialRearLoadN?: number;
    initialWaterKg?: number;
    lightsOn?: boolean;
    totalDemandKW?: number;
    [k: string]: unknown;
  };
}

export type { DomainEvent, Command };

/** TickReport returned by SimHost.step() — the only channel from core to presentation per tick. */
export interface TickReport {
  tick: Tick;
  events: DomainEvent[];
}
