// Electrical network: wire components (cut by open/tripped breakers), tiered load shedding, battery balance,
// short-circuit faults (conductive liquid on live wires), breaker trip integration.
import { BIT_N, BIT_E } from '../constants';
import { T } from '../tuning';
import { cellIdx, clamp } from '../grid-utils';
import type { SimContext } from '../context';
import type { WorldState, MachineInstance, ShortFault, PowerCircuitView, ShortMemo } from '../types';

/** Canonical power-wire edges (E/N bits only, so each edge appears once). */
export function powerWireEdges(world: WorldState): [number, number][] {
  const mask = world.grid.wires.power;
  const w = world.grid.w;
  const h = world.grid.h;
  const out: [number, number][] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = y * w + x;
      const m = mask[c];
      if (m & BIT_E) {
        if (x + 1 < w) out.push([c, c + 1]);
      }
      if (m & BIT_N) {
        if (y + 1 < h) out.push([c, c + w]);
      }
    }
  }
  return out;
}

export function breakerMachine(world: WorldState): MachineInstance | null {
  for (const m of world.machines) if (m && m.breaker) return m;
  return null;
}

export function stepPower(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const w = world.grid.w;
  const h = world.grid.h;
  const n = w * h;
  const veh = world.vehicle;
  const eng = veh.engine;

  // ---------------- 1) components (union-find, root = min cell index)
  const cut = new Array<boolean>(n).fill(false);
  const breakers: MachineInstance[] = [];
  for (const m of world.machines) {
    if (m && m.breaker) {
      breakers.push(m);
      if (!m.breaker.closed || m.breaker.tripped) cut[cellIdx(m.x, m.y, w)] = true;
    }
  }
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (a: number): number => {
    let r = a;
    while (parent[r] !== r) r = parent[r];
    while (parent[a] !== r) {
      const nxt = parent[a];
      parent[a] = r;
      a = nxt;
    }
    return r;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      if (ra < rb) parent[rb] = ra;
      else parent[ra] = rb;
    }
  };
  for (const [a, b] of powerWireEdges(world)) {
    if (cut[a] || cut[b]) continue;
    union(a, b);
  }
  for (let c = 0; c < n; c++) world.power.cellCircuit[c] = find(c);

  // ---------------- 2) sources, batteries, loads
  const genW = new Array<number>(n).fill(0);
  const dischargeCapW = new Array<number>(n).fill(0);
  const chargeCapW = new Array<number>(n).fill(0);
  const batteryByComp: MachineInstance[][] = Array.from({ length: n }, () => []);
  const loadsByComp: MachineInstance[][] = Array.from({ length: n }, () => []);
  const allLoads: MachineInstance[] = [];

  const engMachine = world.machines.find((m) => m && m.kind === 'engine') ?? null;
  const altComp = engMachine && engMachine.powerPort >= 0 ? find(engMachine.powerPort) : -1;
  const altAvail = eng.running ? eng.alternatorAvailW : 0;
  if (altComp >= 0) genW[altComp] += altAvail + Math.max(0, eng.regenAvailW || 0);

  let firstBatteryComp = -1;
  for (const m of world.machines) {
    if (!m) continue;
    if (m.battery && m.powerPort >= 0) {
      const comp = find(m.powerPort);
      batteryByComp[comp].push(m);
      if (firstBatteryComp < 0) firstBatteryComp = comp;
      if (m.battery.socKWh > 1e-6) dischargeCapW[comp] += m.battery.maxDischargeKW * 1000;
      if (m.battery.socKWh < m.battery.capacityKWh - 1e-6) chargeCapW[comp] += m.battery.maxChargeKW * 1000;
    }
    if (m.portRole === 'load') {
      allLoads.push(m);
      m.powerRatio = 0;
      if (m.powerPort >= 0) loadsByComp[find(m.powerPort)].push(m);
    }
  }

  // wind turbine feeds the battery bus
  const windW =
    world.flags.turbine && Math.abs(veh.vx) > 1 ? Math.min(T.engineWindMaxW, T.engineWindCoef * veh.vx * veh.vx) : 0;
  if (windW > 0 && firstBatteryComp >= 0) genW[firstBatteryComp] += windW;

  // ---------------- 3) short-circuit faults
  const wireMask = world.grid.wires.power;
  const conductiveCell = new Array<boolean>(n).fill(false);
  for (const m of world.machines) {
    if (m && m.conductive) {
      for (let dy = 0; dy < m.h; dy++) {
        for (let dx = 0; dx < m.w; dx++) conductiveCell[cellIdx(m.x + dx, m.y + dy, w)] = true;
      }
    }
  }
  const faultCellsByComp: number[][] = Array.from({ length: n }, () => []);
  for (let c = 0; c < n; c++) {
    if (world.elements.conductiveL[c] + 1e-9 < T.shortLiquidThresholdL) continue;
    const electrical = wireMask[c] !== 0 || conductiveCell[c];
    if (!electrical) continue;
    const comp = find(c);
    const availBase = genW[comp] + dischargeCapW[comp];
    if (availBase <= 1) continue; // dead circuit → no arcing
    faultCellsByComp[comp].push(c);
  }
  const shortKW = new Array<number>(n).fill(0);
  for (let c = 0; c < n; c++) {
    if (faultCellsByComp[c].length > 0) shortKW[c] = Math.min(T.shortMaxKW, genW[c] + dischargeCapW[c]);
  }

  // ---------------- 4) allocate power per component
  const circuits: PowerCircuitView[] = [];
  let altLoadW = 0;
  for (let c = 0; c < n; c++) {
    const loads = loadsByComp[c];
    const batts = batteryByComp[c];
    const hasAny = loads.length > 0 || batts.length > 0 || genW[c] > 0 || shortKW[c] > 0;
    if (!hasAny) continue;

    const tierDemands = [0, 0, 0, 0];
    for (const m of loads) {
      if (!m.enabled) continue;
      tierDemands[clamp(m.priority | 0, 0, 3)] += m.demandKW * 1000;
    }
    const budget = Math.max(0, genW[c] + dischargeCapW[c] - shortKW[c]);
    const ratioTier = [1, 1, 1, 1];
    let rem = budget;
    for (let t = 0; t < 4; t++) {
      const d = tierDemands[t];
      if (d <= 0) {
        ratioTier[t] = 1;
        continue;
      }
      if (rem >= d) {
        ratioTier[t] = 1;
        rem -= d;
      } else {
        ratioTier[t] = rem / d;
        rem = 0;
      }
    }
    let servedW = 0;
    for (const m of loads) {
      const t = clamp(m.priority | 0, 0, 3);
      const r = m.enabled ? ratioTier[t] : 0;
      m.powerRatio = clamp(r, 0, 1);
      if (m.enabled) servedW += m.demandKW * 1000 * m.powerRatio;
    }

    // battery charge / discharge
    let chargeW = 0;
    let dischargeW = 0;
    const netW = genW[c] - shortKW[c] - servedW;
    if (netW > 0 && batts.length > 0) {
      const roomW = batts.reduce((s, b) => s + Math.max(0, b.battery!.capacityKWh - b.battery!.socKWh) * 3.6e6 / dt, 0);
      const want = Math.min(netW, chargeCapW[c], roomW);
      const capSum = batts.reduce((s, b) => s + (b.battery!.socKWh < b.battery!.capacityKWh - 1e-6 ? b.battery!.maxChargeKW : 0), 0);
      if (want > 1e-9 && capSum > 0) {
        for (const b of batts) {
          const bt = b.battery!;
          if (bt.socKWh >= bt.capacityKWh - 1e-6) continue;
          const share = want * (bt.maxChargeKW / capSum);
          const storeJ = Math.min(share * dt * bt.roundTrip, (bt.capacityKWh - bt.socKWh) * 3.6e6);
          bt.socKWh += storeJ / 3.6e6;
          chargeW += storeJ / dt / bt.roundTrip;
        }
      }
    } else if (netW < 0 && batts.length > 0) {
      const need = -netW;
      const energyCapW = batts.reduce((s, b) => s + b.battery!.socKWh * 3.6e6 / dt, 0);
      const want = Math.min(need, dischargeCapW[c], energyCapW);
      const capSum = batts.reduce((s, b) => s + (b.battery!.socKWh > 1e-6 ? b.battery!.maxDischargeKW : 0), 0);
      if (want > 1e-9 && capSum > 0) {
        for (const b of batts) {
          const bt = b.battery!;
          if (bt.socKWh <= 1e-6) continue;
          const share = want * (bt.maxDischargeKW / capSum);
          const drawJ = Math.min(share * dt, bt.socKWh * 3.6e6);
          bt.socKWh -= drawJ / 3.6e6;
          dischargeW += drawJ / dt;
        }
      }
    }

    if (altComp === c) altLoadW = Math.min(altAvail, servedW + shortKW[c] + chargeW);
    const socSum = batts.reduce((s, b) => s + b.battery!.socKWh, 0);
    const capSumKWh = batts.reduce((s, b) => s + b.battery!.capacityKWh, 0);
    circuits.push({
      id: c,
      genW: genW[c],
      faultW: shortKW[c],
      demandW: tierDemands[0] + tierDemands[1] + tierDemands[2] + tierDemands[3],
      servedW,
      ratioByTier: ratioTier,
      chargeW,
      dischargeW,
      batterySOCkWh: socSum,
      batteryCapKWh: capSumKWh,
      hasSource: genW[c] > 0 || dischargeCapW[c] > 0,
    });
  }
  eng.electricalLoadW = altLoadW;
  eng.alternatorLoadW = altLoadW;

  // ---------------- 5) faults memo + events
  const oldMemo = world.hazards.shortMemo;
  const newMemo: Record<string, ShortMemo> = {};
  const faults: ShortFault[] = [];
  for (let c = 0; c < n; c++) {
    const cells = faultCellsByComp[c];
    if (cells.length === 0) continue;
    for (const cell of cells) {
      const key = String(cell);
      const prev = oldMemo[key];
      const startedTick = prev && prev.comp === c ? prev.startedTick : world.tick;
      const faultKW = shortKW[c] / cells.length / 1000; // W → kW (ShortFault.powerKW is kW)
      if (!prev || prev.comp !== c) {
        ctx.emit({ type: 'shortCircuit', cell, circuitId: c, powerKW: faultKW });
        world.scenario.stats.shortCircuits++;
      }
      newMemo[key] = { startedTick, powerKW: faultKW, comp: c };
      faults.push({
        cell, circuitId: c, powerKW: faultKW,
        liquidL: world.elements.conductiveL[cell], startedTick,
      });
    }
  }
  world.hazards.shortMemo = newMemo;
  world.power.faults = faults;
  world.power.circuits = circuits;

  // ---------------- 6) breaker trip integration
  for (const m of breakers) {
    const br = m.breaker!;
    const comp = find(cellIdx(m.x, m.y, w));
    if (br.closed && !br.tripped) {
      const fw = shortKW[comp];
      if (fw > 0) {
        br.tripIntegrator += fw * dt;
        if (br.tripIntegrator >= br.ratingKW * 1000 * br.tripTimeS) {
          br.tripped = true;
          br.closed = false;
          ctx.emit({ type: 'breakerTripped', machineId: m.id, circuitId: comp });
          world.scenario.stats.breakerTrips++;
        }
      } else {
        br.tripIntegrator = Math.max(0, br.tripIntegrator - 5 * dt);
      }
    } else {
      br.tripIntegrator = Math.max(0, br.tripIntegrator - 5 * dt);
    }
  }

  // derived lights flag
  let lightsOn = false;
  for (const m of allLoads) if (m.kind === 'light' && m.powerRatio > 0.5) lightsOn = true;
  world.derived.lightsOn = lightsOn;
}
