// Content definitions & scenario data (data-driven; behavior lives in systems).
import { T } from './tuning';
import type { ChassisDef, ModuleDefLike } from './data-types';
import type { RoadDef, SurfaceDef, SurfaceId } from './types';

export const SURFACES: Record<SurfaceId, SurfaceDef> = {
  asphalt: { id: 'asphalt', mu: 0.9, crr: 0.011, name: '沥青' },
  gravel: { id: 'gravel', mu: 0.72, crr: 0.02, name: '碎石' },
  sand: { id: 'sand', mu: 0.5, crr: 0.05, name: '沙地' },
  mud: { id: 'mud', mu: 0.38, crr: 0.07, name: '泥地' },
};

export const CHASSIS: ChassisDef = {
  gridW: 12,
  gridH: 4,
  baseMassKg: 1500,
  baseInertiaKgM2: 5000,
  baseComLocal: { x: 0, y: 0 },
  frontAxle: {
    anchorLocal: { x: 2.6, y: -1.0 },
    travelM: T.compStopM,
    kSpringNPerM: 42000,
    cDampNsPerM: 4200,
    wheelRadiusM: 0.34,
    drive: false,
    muScale: 1,
  },
  rearAxle: {
    anchorLocal: { x: -2.2, y: -1.0 },
    travelM: T.compStopM,
    kSpringNPerM: 50000,
    cDampNsPerM: 5200,
    wheelRadiusM: 0.34,
    drive: true,
    muScale: 1,
  },
  engine: {
    maxKW: 26,
    idleMechKW: T.engineIdleMechKW,
    idleHeatW: T.engineIdleHeatW,
    heatPerKW: T.engineHeatPerMechKW,
    heatPerAltW: T.engineHeatPerAltW,
    fuelPerKWsKg: T.engineFuelPerMechKW,
    idleFuelKgPerS: T.engineFuelIdleKgPerS,
    derateFactor: T.engineDerateFactor,
    altMaxW: T.engineAltMaxW,
    altPerKW: T.engineAltPerMechKW,
    regenMaxW: T.engineRegenMaxW,
    windMaxW: T.engineWindMaxW,
    windCoefWPerMps2: T.engineWindCoef,
  },
  jacks: { deployTimeS: 2.4, anchorFrontX: 2.6, anchorRearX: -2.4 },
  dragCdA: 3.4,
  rollingResistance: 0.011,
  aeroDensity: 1.2,
  maxDriveForceN: { R: 3200, N: 0, D: 5200, L: 9600 },
};

export const MODULE_DEFS: Record<string, ModuleDefLike> = {
  engine: {
    id: 'engine', kind: 'engine', name: '引擎', size: [2, 2], massKg: 260,
    portRole: 'source', powerPort: [1, 1],
    thermal: { capacityJK: T.engineCapJK, warnC: T.engineOverheatWarnC, derateC: T.engineOverheatDerateC, maxC: T.engineOverheatMaxC },
    desc: '26 kW · 产热与发电',
  },
  fuelTank: {
    id: 'fuelTank', kind: 'fuelTank', name: '燃油箱', size: [1, 1], massKg: 40,
    portRole: 'none', tank: { fluid: 'fuel', capacityKg: 45, initKg: 35 },
    desc: '柴油 35/45 kg',
  },
  waterTank: {
    id: 'waterTank', kind: 'waterTank', name: '净水箱', size: [2, 1], massKg: 55,
    portRole: 'none', tank: { fluid: 'water', capacityKg: 240, initKg: 60, portCell: [1, 0] },
    desc: '240 L · 供水源',
  },
  wasteTank: {
    id: 'wasteTank', kind: 'wasteTank', name: '废水箱', size: [1, 1], massKg: 28,
    portRole: 'none', tank: { fluid: 'waste', capacityKg: 80, initKg: 30 },
    desc: '废水 30/80 kg',
  },
  battery: {
    id: 'battery', kind: 'battery', name: '电池组', size: [1, 1], massKg: 32,
    portRole: 'battery', powerPort: [0, 0],
    battery: { capacityKWh: 2.4, maxChargeKW: 1.2, maxDischargeKW: 2.5, roundTrip: 0.92, initSocKWh: 1.9 },
    desc: '2.4 kWh 储能',
  },
  radiator: {
    id: 'radiator', kind: 'radiator', name: '散热器', size: [1, 1], massKg: 22,
    portRole: 'none', thermal: { capacityJK: 2500 },
    desc: '车外散热 · 车速越快越强',
  },
  cabinHeater: {
    id: 'cabinHeater', kind: 'cabinHeater', name: '暖风换热器', size: [1, 1], massKg: 16,
    portRole: 'load', powerPort: [0, 0], demandKW: 0.12, priority: 2,
    thermal: { capacityJK: 2000 },
    desc: '把热管热量吹进驾驶室 · 风扇 120 W',
  },
  pump: {
    id: 'pump', kind: 'pump', name: '生活水泵', size: [1, 1], massKg: 24,
    portRole: 'load', powerPort: [0, 0], demandKW: 0.15, priority: 1,
    desc: '给净水管加压 · 150 W',
  },
  breaker: {
    id: 'breaker', kind: 'breaker', name: '主断路器', size: [1, 1], massKg: 8,
    portRole: 'breaker',
    breaker: { ratingKW: 2.8, tripTimeS: 1.2 },
    desc: '生活回路总闸 · 2.8 kW · 1.2 s 跳闸',
  },
  junctionBox: {
    id: 'junctionBox', kind: 'junctionBox', name: '接线盒', size: [1, 1], massKg: 5,
    portRole: 'none', conductive: true,
    desc: '低位裸露 · 浸水短路',
  },
  light: {
    id: 'light', kind: 'light', name: '车灯', size: [1, 1], massKg: 3,
    portRole: 'load', powerPort: [0, 0], demandKW: 0.04, priority: 3,
    desc: '舱内照明 · 40 W',
  },
  faucet: {
    id: 'faucet', kind: 'faucet', name: '水龙头', size: [1, 1], massKg: 4,
    portRole: 'none',
    desc: '净水管末端 · 少量饮水',
  },
};

// ------------------------------------------------------------------ coldNightRun scenario
export const SCENARIO_ID = 'coldNightRun';

export const COLD_NIGHT = {
  title: '寒夜行车',
  seed: 20261218,
  road: {
    startX: 0,
    poiX: 1402,
    poiName: '芦湾营地',
    segments: [
      { lenM: 480, y0: 0, y1: 0, surface: 'asphalt' as SurfaceId, name: '黄昏公路' },
      { lenM: 320, y0: 0, y1: 19.6, surface: 'asphalt' as SurfaceId, name: '缓上坡' },
      { lenM: 120, y0: 19.6, y1: 19.6, surface: 'asphalt' as SurfaceId, name: '寒夜平路' },
      { lenM: 52, y0: 19.6, y1: 19.6, surface: 'gravel' as SurfaceId, bumpAmpM: 0.14, bumpLenM: 6.5, name: '碎石颠簸段' },
      { lenM: 430, y0: 19.6, y1: 19.6, surface: 'asphalt' as SurfaceId, name: '驶向营地' },
    ],
  } satisfies RoadDef,
  weather: {
    timeline: [
      { atS: 0, ambientC: 14, transitionS: 1, current: 'clear' as const },
      { atS: 40, ambientC: -12, transitionS: 26, current: 'coldNight' as const },
    ],
  },
  tips: [
    { id: 'start', atS: 0, text: '定速巡航已开启：↑/↓ 调速，空格刹车，G 换 D/L 挡。点阀或按 1/2/3/4 操作阀门与断路器，J 放支腿。' },
    { id: 'heat', atS: 5, text: '热管把引擎废热送往两处：V_rad（3）去散热器保引擎，V_cab（2）去暖风暖驾驶室；两阀都开分走热量。' },
    { id: 'climb', atS: 44, text: '前方缓上坡：盯着引擎温度条，逼近红区会降额限速。' },
    { id: 'cold', atS: 62, text: '寒潮入夜！开 V_cab（2）把废热引进驾驶室；关 V_rad 会暖得更快，但引擎很快过热——看温度来回切。' },
    { id: 'bump', atS: 90, text: '碎石颠簸路段——老旧管件未必扛得住。' },
    { id: 'burst', atS: 106, text: '漏水若淹到低位接线盒会短路起火：按 K 断生活回路、点 V_water（1）关阀，都能抢先止损。' },
    { id: 'poi', atS: 130, text: '快到芦湾营地了：自动刹停后按 J 放下支腿驻车，再点「抽水加满水箱」看 180 kg 压向车尾。' },
  ],
  machines: [
    { defId: 'engine', x: 8, y: 0 },
    { defId: 'fuelTank', x: 10, y: 0 },
    { defId: 'battery', x: 11, y: 0 },
    { defId: 'radiator', x: 11, y: 2 },
    { defId: 'cabinHeater', x: 5, y: 3 },
    { defId: 'waterTank', x: 0, y: 1 },
    { defId: 'wasteTank', x: 0, y: 0 },
    { defId: 'pump', x: 5, y: 1 },
    { defId: 'breaker', x: 4, y: 2 },
    { defId: 'junctionBox', x: 6, y: 0 },
    { defId: 'light', x: 7, y: 3 },
    { defId: 'faucet', x: 7, y: 0 },
  ] as { defId: string; x: number; y: number }[],
  // cell coordinates [x, y] (y up, y=0 floor row)
  structSpecial: [
    { x: 2, y: 3, kind: 'window' as const },
    { x: 9, y: 3, kind: 'window' as const },
  ],
  // water pipe chain along cells; edges are consecutive pairs
  waterPath: [
    [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [6, 0], [7, 0],
  ] as [number, number][],
  waterValve: { edgeIndex: 1, label: '净水阀 V_water', open: true }, // between (2,1)-(3,1)
  oldJoint: { edgeIndex: 5, label: '旧接头', integrity: 0.3 }, // between (6,0)-(6,1), spills to (6,0)
  waterSource: { portCell: [1, 1] as [number, number], tankMachineDef: 'waterTank' },
  faucetCell: [7, 0] as [number, number],
  // power wires
  busPath: [[11, 0], [11, 1], [10, 1], [10, 2], [9, 2], [8, 2], [7, 2], [6, 2], [5, 2], [4, 2]] as [number, number][],
  enginePowerTap: { from: [9, 1] as [number, number], to: [9, 2] as [number, number] },
  lifePaths: [
    [[4, 2], [4, 3], [5, 3], [6, 3], [7, 3]],
    [[4, 2], [4, 1], [5, 1]],
    [[5, 1], [5, 0], [6, 0]],
  ] as [number, number][][],
  crew: [
    { name: '阿禾', shirt: '#e8863a', hair: '#3b2a20', cell: [3, 0] as [number, number] },
    { name: '老周', shirt: '#4f8f9e', hair: '#5a5148', cell: [4, 0] as [number, number] },
  ],
  ballast: [
    { name: '压舱水桶 A', massKg: 100, cell: [1, 0] as [number, number] },
    { name: '压舱水桶 B', massKg: 100, cell: [2, 0] as [number, number] },
  ],
  timeLabel: '18:00',
};

/** Stable FNV-1a 32-bit hash of a JSON-serialisable value (keys sorted). */
export function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(o[k])).join(',') + '}';
}

export const DEFS_HASH = hashString(stableStringify({ MODULE_DEFS, CHASSIS, T, SURFACES }));
