// World construction for the MVP scenario `coldNightRun` (data-driven layout from data.ts).
import { GRID_W, GRID_H, BIT_N, BIT_E, BIT_S, BIT_W, SAVE_VERSION, DT } from './constants';
import { COLD_NIGHT, CHASSIS, MODULE_DEFS, DEFS_HASH, SCENARIO_ID, SURFACES } from './data';
import { makeRngState } from './rng';
import { T } from './tuning';
import { cellIdx, cellCenterLocal, cellCenterXLocal, FLOOR_LOCAL_Y, cellX, cellY } from './grid-utils';
import type {
  WorldState, MachineInstance, PipeEdge, ThermalNode, ThermalEdge, GridState, CrewState, ItemInstance, EngineState,
} from './types';
import { createRoadSampler } from './systems/terrain';

export function makeEmptyGrid(): GridState {
  const n = GRID_W * GRID_H;
  const zeros = () => new Array<number>(n).fill(0);
  return {
    w: GRID_W,
    h: GRID_H,
    struct: new Array(n).fill('backwall'),
    machineAt: new Array<number>(n).fill(0),
    pipes: { water: zeros(), waste: zeros(), exhaust: zeros(), heat: zeros() },
    wires: { power: zeros(), signal: zeros() },
  };
}

function setMask(mask: number[], ax: number, ay: number, bx: number, by: number): void {
  const a = cellIdx(ax, ay);
  const b = cellIdx(bx, by);
  if (by === ay + 1 && bx === ax) {
    mask[a] |= BIT_N; mask[b] |= BIT_S;
  } else if (by === ay - 1 && bx === ax) {
    mask[a] |= BIT_S; mask[b] |= BIT_N;
  } else if (bx === ax + 1 && by === ay) {
    mask[a] |= BIT_E; mask[b] |= BIT_W;
  } else if (bx === ax - 1 && by === ay) {
    mask[a] |= BIT_W; mask[b] |= BIT_E;
  } else {
    throw new Error(`setMask: non-adjacent cells (${ax},${ay}) (${bx},${by})`);
  }
}

export function waterPipeEdgeIds(world: WorldState): number[] {
  return world.pipes.edges.filter((e): e is PipeEdge => !!e && e.kind === 'water').map((e) => e.id);
}

export function findValve(world: WorldState, label: string): { kind: 'pipe' | 'heat'; id: number } | null {
  for (const e of world.pipes.edges) {
    if (e && e.valve && e.valve.label === label) return { kind: 'pipe', id: e.id };
  }
  for (const e of world.thermal.edges) {
    if (e.valve && e.valve.label === label) return { kind: 'heat', id: e.id };
  }
  return null;
}

export function createWorld(seedOverride?: number): WorldState {
  const seed = (seedOverride ?? COLD_NIGHT.seed) >>> 0;
  const now = 0;
  const grid = makeEmptyGrid();
  for (const sp of COLD_NIGHT.structSpecial) grid.struct[cellIdx(sp.x, sp.y)] = sp.kind;

  // ---------------- machines
  const machines: (MachineInstance | null)[] = [null];
  const thermalNodes: ThermalNode[] = [];
  for (let c = 0; c < GRID_W * GRID_H; c++) {
    thermalNodes.push({ id: c, kind: 'cell', label: `cell${c}`, tempC: 14, capacityJK: T.cellCapJK, qInW: 0 });
  }
  const envNode = thermalNodes.length;
  thermalNodes.push({ id: envNode, kind: 'env', label: 'outside', tempC: 14, capacityJK: 1e9, qInW: 0 });
  const machineNode: Record<string, number> = {};

  const addMachine = (defId: string, x: number, y: number): MachineInstance => {
    const def = MODULE_DEFS[defId];
    if (!def) throw new Error(`unknown module def ${defId}`);
    const id = machines.length;
    const [w, h] = def.size;
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) grid.machineAt[cellIdx(x + dx, y + dy)] = id;
    let powerPort = -1;
    if (def.portRole === 'load' || def.portRole === 'source' || def.portRole === 'battery') {
      const off = def.powerPort ?? [0, 0];
      powerPort = cellIdx(x + off[0], y + off[1]);
    } else if (def.portRole === 'breaker') {
      powerPort = cellIdx(x, y);
    }
    let tempNodeId = -1;
    if (def.thermal) {
      tempNodeId = thermalNodes.length;
      thermalNodes.push({
        id: tempNodeId,
        kind: 'machine',
        label: def.id,
        tempC: 14,
        capacityJK: def.thermal.capacityJK,
        qInW: 0,
        warnC: def.thermal.warnC,
        derateC: def.thermal.derateC,
        maxC: def.thermal.maxC,
        machineId: id,
      });
      machineNode[String(id)] = tempNodeId;
    }
    const m: MachineInstance = {
      id, defId, kind: def.kind, name: def.name, x, y, w, h, massKg: def.massKg,
      enabled: true, health: 1, powerRatio: def.portRole === 'load' ? 0 : 1, tempNodeId,
      work: { progress: 0, active: false, rate: 0 },
      flags: {},
      portRole: def.portRole, powerPort, demandKW: def.demandKW ?? 0, priority: def.priority ?? 2,
      conductive: def.conductive ?? false,
    };
    if (def.tank) {
      m.tank = { fluid: def.tank.fluid, kg: def.tank.initKg ?? 0, capacityKg: def.tank.capacityKg, tempC: 20 };
    }
    if (def.battery) {
      m.battery = {
        socKWh: def.battery.initSocKWh ?? def.battery.capacityKWh,
        capacityKWh: def.battery.capacityKWh,
        maxChargeKW: def.battery.maxChargeKW,
        maxDischargeKW: def.battery.maxDischargeKW,
        roundTrip: def.battery.roundTrip,
      };
    }
    if (def.breaker) {
      m.breaker = { closed: true, tripped: false, ratingKW: def.breaker.ratingKW, tripTimeS: def.breaker.tripTimeS, tripIntegrator: 0 };
    }
    machines.push(m);
    return m;
  };

  for (const sp of COLD_NIGHT.machines) addMachine(sp.defId, sp.x, sp.y);

  // ---------------- pipes: water chain
  const pipeEdges: (PipeEdge | null)[] = [null];
  const waterPath = COLD_NIGHT.waterPath;
  for (let i = 0; i < waterPath.length - 1; i++) {
    const [ax, ay] = waterPath[i];
    const [bx, by] = waterPath[i + 1];
    setMask(grid.pipes.water, ax, ay, bx, by);
    // canonical a = lower y, then lower x
    let a = cellIdx(ax, ay);
    let b = cellIdx(bx, by);
    if (cellY(b) < cellY(a) || (cellY(b) === cellY(a) && cellX(b) < cellX(a))) [a, b] = [b, a];
    const edge: PipeEdge = {
      id: i + 1, kind: 'water', a, b,
      capacityKg: T.pipeCapacityKg, flowRateKgPerS: T.pipeFlowRateKgPerS,
      contents: [], integrity: 1, valve: null,
      spillCell: a,
      pressureBar: T.pipePressureBase, leakRateKgPerS: 0, burst: false,
      component: 0, distToSink: 0, blocked: false, pressureBoost: 0,
    };
    if (i === COLD_NIGHT.waterValve.edgeIndex) {
      edge.valve = { open: COLD_NIGHT.waterValve.open, control: 'manual', label: 'V_water' };
      edge.label = 'V_water';
    }
    if (i === COLD_NIGHT.oldJoint.edgeIndex) {
      edge.integrity = COLD_NIGHT.oldJoint.integrity;
      edge.label = COLD_NIGHT.oldJoint.label;
    }
    pipeEdges.push(edge);
  }

  // ---------------- wires
  const addWirePath = (path: [number, number][]) => {
    for (let i = 0; i < path.length - 1; i++) setMask(grid.wires.power, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]);
  };
  addWirePath(COLD_NIGHT.busPath);
  addWirePath([COLD_NIGHT.enginePowerTap.from, COLD_NIGHT.enginePowerTap.to]);
  for (const p of COLD_NIGHT.lifePaths) addWirePath(p);

  // ---------------- thermal edges
  const thermalEdges: ThermalEdge[] = [];
  let nextHeatEdgeId = 1;
  const addHeatEdge = (a: number, b: number, gWPerK: number, kind: ThermalEdge['kind'], extra: Partial<ThermalEdge> = {}): ThermalEdge => {
    const e: ThermalEdge = { id: nextHeatEdgeId++, a, b, gWPerK, kind, valve: null, ...extra };
    thermalEdges.push(e);
    return e;
  };
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const c = cellIdx(x, y);
      if (x + 1 < GRID_W) addHeatEdge(c, c + 1, T.cellGX_WK, 'conduction');
      if (y + 1 < GRID_H) addHeatEdge(c, c + GRID_W, T.cellGY_WK, 'conduction');
    }
  }
  // hull boundary edges to env
  for (let x = 0; x < GRID_W; x++) {
    const top = cellIdx(x, GRID_H - 1);
    const isWindow = grid.struct[top] === 'window';
    addHeatEdge(top, envNode, T.hullTopK + (isWindow ? T.windowExtraK : 0), 'hull');
    addHeatEdge(cellIdx(x, 0), envNode, T.hullBottomK, 'hull');
  }
  for (let y = 0; y < GRID_H - 1; y++) {
    addHeatEdge(cellIdx(0, y), envNode, T.hullSideK, 'hull');
    addHeatEdge(cellIdx(GRID_W - 1, y), envNode, T.hullSideK, 'hull');
  }
  const engineId = machines.findIndex((m) => m?.kind === 'engine');
  const radiatorId = machines.findIndex((m) => m?.kind === 'radiator');
  const heaterId = machines.findIndex((m) => m?.kind === 'cabinHeater');
  const engineNode = machineNode[String(engineId)];
  const radiatorNode = machineNode[String(radiatorId)];
  const heaterNode = machineNode[String(heaterId)];
  addHeatEdge(engineNode, radiatorNode, T.heatPipeRadG, 'heatPipe', {
    valve: { open: true, control: 'manual', label: 'V_rad' },
    label: 'V_rad',
  });
  addHeatEdge(engineNode, heaterNode, T.heatPipeCabG, 'heatPipe', {
    valve: { open: false, control: 'manual', label: 'V_cab' },
    maxHeatW: T.cabPipeMaxW,
    label: 'V_cab',
  });
  addHeatEdge(radiatorNode, envNode, T.radiatorG, 'radiator', { label: 'radiator' });
  for (const [hx, hy] of [[5, 2], [4, 3], [6, 3]] as [number, number][]) {
    addHeatEdge(heaterNode, cellIdx(hx, hy), T.heaterToCellG, 'heater');
  }

  // ---------------- crew & items
  const crew: (CrewState | null)[] = [null];
  COLD_NIGHT.crew.forEach((c, i) => {
    const cell = cellIdx(c.cell[0], c.cell[1]);
    crew.push({
      id: i + 1, name: c.name, shirt: c.shirt, hair: c.hair, massKg: T.crewMassKg,
      pos: { x: cellCenterXLocal(cell), y: FLOOR_LOCAL_Y }, facing: 1,
      cell, path: [], pathIndex: 0, activity: 'idle',
      needs: { hunger: 0.18 + i * 0.1, bodyTempC: 36.6, stamina: 1, morale: 0.86, health: 1, toxin: 0 },
      taskId: 0, staggerS: 0, reactS: 0, workAnimS: 0, movingCell: cell, movingT: 0,
    });
  });
  const items: (ItemInstance | null)[] = [null];
  COLD_NIGHT.ballast.forEach((b, i) => {
    items.push({ id: i + 1, defId: 'ballast', name: b.name, massKg: b.massKg, cell: cellIdx(b.cell[0], b.cell[1]), itemKind: 'ballast' });
  });

  // ---------------- road / sampler (initial height)
  const road = COLD_NIGHT.road;
  const sampler = createRoadSampler(road);
  const road0 = sampler.sample(road.startX);

  const engine: EngineState = {
    running: true, rpm: 700, throttle: 0, mechKW: 0, heatW: 0,
    alternatorAvailW: 0, electricalLoadW: 0, alternatorLoadW: 0, loadFactor: 0, fuelKgPerS: 0,
    derated: false, cutIgnition: false, regenAvailW: 0,
  };

  const n = GRID_W * GRID_H;
  const world: WorldState = {
    format: 'rv-world',
    version: SAVE_VERSION,
    tick: 0,
    seed,
    defsHash: DEFS_HASH,
    rng: makeRngState(seed),
    chassis: JSON.parse(JSON.stringify(CHASSIS)),
    vehicle: {
      mode: 'driving',
      x: road.startX,
      y: road0.y + 1.70,
      theta: road0.slope,
      vx: 0, vy: 0, omega: 0,
      gLocal: { x: 0, y: -T.G }, accelLocal: { x: 0, y: 0 }, jolt: 0, slope: road0.slope,
      gear: 'D',
      cruise: { enabled: true, targetMps: T.cruiseDefaultMps, throttle: 0, brake: 0, integ: 0, prevErr: 0 },
      manualBrake: 0,
      engine,
      axles: {
        front: { compressionM: 0.25, compressionVel: 0, contact: true, normalN: 0, wheelSpinRad: 0, driveN: 0, brakeN: 0, contactX: road.startX + 2.6 },
        rear: { compressionM: 0.25, compressionVel: 0, contact: true, normalN: 0, wheelSpinRad: 0, driveN: 0, brakeN: 0, contactX: road.startX - 2.2 },
      },
      jacks: { target: 'stowed', progress: 0, locked: false },
      mass: {
        totalKg: 0, comLocal: { x: 0, y: 0 }, inertiaKgM2: 0,
        frontLoadN: 0, rearLoadN: 0, frontCompressionM: 0, rearCompressionM: 0, trim: 0, revision: 0,
      },
      bumpCooldownS: 0,
    },
    grid,
    machines,
    pipes: { edges: pipeEdges, nextId: pipeEdges.length },
    power: { cellCircuit: new Array(n).fill(0), circuits: [], faults: [] },
    thermal: {
      nodes: thermalNodes, edges: thermalEdges, envNode, nodeOfCell: Array.from({ length: n }, (_, i) => i),
      env: { airC: 14, roadC: 14 }, nextEdgeId: nextHeatEdgeId, machineNode,
    },
    elements: {
      w: GRID_W, h: GRID_H, liquidCapL: T.liquidCapL,
      liquids: { water: new Array(n).fill(0), waste: new Array(n).fill(0) },
      conductiveL: new Array(n).fill(0),
    },
    hazards: { fires: {}, shortMemo: {}, shockCooldownS: 1.5, joltCooldownS: 1.5 },
    crew,
    items,
    taskBoard: { tasks: [null], dedupe: {}, nextId: 1 },
    road,
    route: { localX: road.startX },
    weather: { current: 'clear', ambientC: 14, windMps: 0, timelineIndex: 0, timeline: JSON.parse(JSON.stringify(COLD_NIGHT.weather.timeline)) },
    scenario: {
      id: SCENARIO_ID,
      title: COLD_NIGHT.title,
      elapsedS: 0,
      state: 'running',
      objectives: {
        arrive: { label: '抵达芦湾营地', value: 0, done: false },
        park: { label: '停稳并展开支腿驻车', value: 0, done: false },
        refill: { label: '抽满净水箱（可选）', value: 0, done: false },
      },
      tips: JSON.parse(JSON.stringify(COLD_NIGHT.tips)),
      activeTip: null,
      summary: null,
      stats: { firesStarted: 0, shortCircuits: 0, pipeBursts: 0, breakerTrips: 0, staggers: 0, crewTasksDone: 0 },
      pump: { active: false, rateKgPerS: T.poipumpRateKgPerS, running: false, elapsedS: 0 },
    },
    flags: { pumpOn: true, faucetOn: true, turbine: true, tip_start: false },
    derived: { initialWaterKg: 60 },
  };

  return world;
}

export { cellCenterLocal };
