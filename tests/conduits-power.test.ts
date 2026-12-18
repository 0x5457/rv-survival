import { describe, it, expect } from 'vitest';
import { newHost, runFor, runUntil, cmd, hasEvent, firstEventIndex } from './helpers';
import { cellIdx } from '../src/core/grid-utils';
import { getValves, getPipeSummary, getPowerSummary, getBreaker, getResources } from '../src/core/selectors';
import { contentsKg, patchPipeEdge, findUpstreamValve, leakingEdges } from '../src/core/systems/conduits';
import { waterInventoryKg } from '../src/core/debug';

const J_CELL = cellIdx(6, 0, 12);

describe('M2/M3 conduits, liquids & power', () => {
  it('water network fills to steady pressure and is conserved (tank + pipes + faucet)', () => {
    const host = newHost();
    const w = host.world;
    const inv0 = waterInventoryKg(w);
    runFor(host, 3);
    const ps = getPipeSummary(w);
    expect(ps.maxPressureBar).toBeGreaterThan(2.4);
    expect(ps.maxPressureBar).toBeLessThan(2.8);
    expect(ps.leaking).toBe(false);
    expect(ps.oldJointBurst).toBe(false);
    // pipes are full: 7 edges * 0.5 kg = 3.5 kg left the tank
    const tank = getResources(w).waterKg;
    expect(tank).toBeLessThan(59);
    expect(tank).toBeGreaterThan(55.5);
    expect(Math.abs(waterInventoryKg(w) - inv0)).toBeLessThan(1e-6);
  });

  it('blocked faucet deadheads the pump: overpressure bursts the weakest pipe and leaks into cell (6,0)', () => {
    const host = newHost();
    const w = host.world;
    runFor(host, 2.5);
    const events: import('../src/core/types').DomainEvent[] = [];
    w.flags.faucetOn = false;
    const t = runUntil(host, (ww) => !!ww.pipes.edges[6]?.burst, 8, events);
    expect(t).toBeGreaterThan(0);
    expect(hasEvent(events, 'pipeBurst')).toBe(true);
    const joint = w.pipes.edges[6]!;
    expect(joint.burst).toBe(true);
    expect(joint.leakRateKgPerS).toBeGreaterThan(1.5);
    runFor(host, 1.5);
    expect(w.elements.liquids.water[J_CELL]).toBeGreaterThan(0.5);
    expect(waterInventoryKg(w)).toBeGreaterThan(50);
  });

  it('closing V_water stops feeding a leak; residual pipe contents bleed out then stop; mass conserved', () => {
    const host = newHost();
    const w = host.world;
    runFor(host, 2.5);
    // force a burst on the old joint
    w.pipes.edges[6]!.integrity = 0;
    runFor(host, 0.4);
    expect(w.pipes.edges[6]!.burst).toBe(true);
    expect(leakingEdges(w).length).toBe(1);
    const up = findUpstreamValve(w, 6);
    expect(up?.edgeId).toBe(2);
    const waterValve = getValves(w).find((v) => v.label === 'V_water')!;
    cmd(host, { type: 'toggleValve', valveKind: 'pipe', edgeId: waterValve.edgeId });
    // clear already-spilled water to measure only the residual pipe contents bleeding out downstream of the valve
    w.elements.liquids.water.fill(0);
    w.elements.liquids.waste.fill(0);
    runFor(host, 0.4);
    expect(leakingEdges(w).length).toBe(1); // still draining residual
    runFor(host, 4);
    // the burst edge stays "leaking" as a sink (empty), but no mass flows: check element cells + pipe contents
    const invAfterDrain = waterInventoryKg(w);
    let residualInCells = 0;
    for (const v of Object.values(w.elements.liquids)) for (const x of v) residualInCells += x;
    // residual ≤ pipe contents downstream of the closed valve (5 edges × 0.5 kg)
    expect(residualInCells).toBeGreaterThan(0.5);
    expect(residualInCells).toBeLessThanOrEqual(2.55);
    // no further mass arrives: give it more time, residual stays put & inventories match
    runFor(host, 2);
    let residualLater = 0;
    for (const v of Object.values(w.elements.liquids)) for (const x of v) residualLater += x;
    expect(Math.abs(residualLater - residualInCells)).toBeLessThan(0.05);
    expect(Math.abs(waterInventoryKg(w) - invAfterDrain)).toBeLessThan(1e-6);
    let pipeWater = 0;
    for (const e of w.pipes.edges) if (e) for (const c of e.contents) if (c.fluid === 'water') pipeWater += c.kg;
    expect(pipeWater).toBeGreaterThan(0.5); // upstream of the closed valve stays full
    expect(findUpstreamValve(w, 6)).toBeNull(); // closed valve blocks the upstream path
  });

  it('patchPipeEdge restores integrity and stops the leak', () => {
    const host = newHost();
    const w = host.world;
    runFor(host, 2.5);
    w.pipes.edges[6]!.integrity = 0;
    runFor(host, 0.5);
    expect(w.pipes.edges[6]!.leakRateKgPerS).toBeGreaterThan(0);
    patchPipeEdge(w, 6);
    runFor(host, 0.2);
    expect(w.pipes.edges[6]!.integrity).toBeGreaterThan(0.8);
    expect(w.pipes.edges[6]!.burst).toBe(false);
    expect(w.pipes.edges[6]!.leakRateKgPerS).toBe(0);
    expect(leakingEdges(w).length).toBe(0);
  });

  it('liquid CA: equalises on level floor, pools to the low side when pitched, conserves mass', () => {
    const host = newHost();
    const w = host.world;
    cmd(host, { type: 'cruiseOff' });
    cmd(host, { type: 'holdBrake', down: true });
    runFor(host, 1.2);
    cmd(host, { type: 'setJackTarget', deployed: true });
    runFor(host, 3.4); // parked & locked on flat road
    expect(w.vehicle.mode).toBe('parked');
    // put 10 L in cell (3,0) and 0 elsewhere
    w.elements.liquids.water.fill(0);
    w.elements.liquids.water[cellIdx(3, 0, 12)] = 10;
    const total0 = w.elements.liquids.water.reduce((s, x) => s + x, 0);
    // flat: spread across the floor row
    runFor(host, 3);
    const row0 = Array.from({ length: 12 }, (_, x) => w.elements.liquids.water[cellIdx(x, 0, 12)]);
    expect(Math.max(...row0)).toBeLessThan(3.0);
    expect(Math.min(...row0)).toBeLessThan(1.5); // spread widely
    const total1 = w.elements.liquids.water.reduce((s, x) => s + x, 0);
    expect(Math.abs(total1 - total0)).toBeLessThan(1e-6);
    // pitch nose up while parked-locked (theta frozen) → gLocal.x < 0 → water flows rear (−x)
    w.vehicle.theta = 0.22; // nose up (locked branch keeps theta)
    w.elements.liquids.water.fill(0);
    w.elements.liquids.water[cellIdx(5, 0, 12)] = 12;
    runFor(host, 4);
    const left = w.elements.liquids.water.slice(0, 6).reduce((s, v) => s + v, 0);
    const right = w.elements.liquids.water.slice(6, 12).reduce((s, v) => s + v, 0);
    const cx = w.elements.liquids.water.reduce((s, v, i) => s + v * (i % 12), 0) / (left + right);
    expect(left).toBeGreaterThan(right);
    expect(cx).toBeLessThan(5);
    expect(Math.abs(left + right - 12)).toBeLessThan(1e-6);
  });
});

describe('M2/M4 power network', () => {
  it('battery charges on cruise (alternator + wind > loads)', () => {
    const host = newHost();
    runFor(host, 25);
    const ps = getPowerSummary(host.world);
    expect(ps.socKWh).toBeGreaterThan(1.905);
    expect(ps.genW).toBeGreaterThan(ps.demandW);
    expect(ps.servedW).toBeCloseTo(ps.demandW, 0);
    expect(ps.loads.every((l) => l.ratio === 1)).toBe(true);
  });

  it('tiered brownout: dead battery + engine off → loads get zero power', () => {
    const host = newHost();
    const w = host.world;
    runFor(host, 0.5);
    w.vehicle.engine.cutIgnition = true;
    w.flags.turbine = false;
    const batt = w.machines.find((m) => m?.battery)!.battery!;
    batt.socKWh = 0.0004; // tiny energy left
    runFor(host, 6);
    const ps = getPowerSummary(w);
    expect(ps.socKWh).toBeLessThan(1e-6);
    expect(ps.servedW).toBe(0);
    expect(ps.loads.every((l) => l.ratio === 0)).toBe(true);
    expect(ps.genW).toBe(0);
  });

  it('breaker open isolates life circuit: pump/light dead, bus still charges battery when engine runs', () => {
    const host = newHost();
    const w = host.world;
    runFor(host, 2);
    const br = getBreaker(w)!;
    cmd(host, { type: 'toggleBreaker', machineId: br.machineId });
    runFor(host, 1);
    const pump = w.machines.find((m) => m?.kind === 'pump')!;
    const light = w.machines.find((m) => m?.kind === 'light')!;
    expect(getBreaker(w)!.closed).toBe(false);
    expect(pump.powerRatio).toBe(0);
    expect(light.powerRatio).toBe(0);
    expect(w.derived.lightsOn).toBe(false);
    const socBefore = w.machines.find((m) => m?.battery)!.battery!.socKWh;
    runFor(host, 20);
    const socAfter = w.machines.find((m) => m?.battery)!.battery!.socKWh;
    expect(socAfter).toBeGreaterThan(socBefore); // alternator still charges bus
    // close again → loads back
    cmd(host, { type: 'toggleBreaker', machineId: br.machineId });
    runFor(host, 0.5);
    expect(pump.powerRatio).toBeGreaterThan(0.9);
    expect(light.powerRatio).toBeGreaterThan(0.9);
    expect(getBreaker(w)!.closed).toBe(true);
  });

  it('flooded junction box on a live circuit: short circuit → fault power → heat → fire → breaker trip; battery drains', () => {
    const host = newHost();
    const w = host.world;
    runFor(host, 2);
    const events: import('../src/core/types').DomainEvent[] = [];
    const soc0 = w.machines.find((m) => m?.battery)!.battery!.socKWh;
    const cellNode = w.thermal.nodeOfCell[J_CELL];
    const temp0 = w.thermal.nodes[cellNode].tempC;
    // flood the floor around the junction box (5,6,7,0) so the pooled level stays above the short threshold
    w.elements.liquids.water[cellIdx(5, 0, 12)] = 4;
    w.elements.liquids.water[cellIdx(6, 0, 12)] = 4;
    w.elements.liquids.water[cellIdx(7, 0, 12)] = 4;
    const tShort = runUntil(host, (ww) => ww.power.faults.length > 0, 0.5, events);
    expect(tShort).toBeGreaterThanOrEqual(0);
    const fJ = w.power.faults.find((f) => f.cell === J_CELL);
    expect(fJ).toBeDefined();
    expect(w.power.faults.reduce((s, f) => s + f.powerKW, 0)).toBeGreaterThan(1.5);
    const tFire = runUntil(host, (ww) => ww.hazards.fires[String(J_CELL)] !== undefined, 1.5, events);
    expect(tFire).toBeGreaterThan(0);
    const temp1 = w.thermal.nodes[cellNode].tempC;
    expect(temp1).toBeGreaterThan(temp0 + 4); // fault power dumps heat into the junction cell node
    const tTrip = runUntil(host, (ww) => getBreaker(ww)!.tripped, 2, events);
    expect(tTrip).toBeGreaterThan(0);
    expect(hasEvent(events, 'shortCircuit')).toBe(true);
    expect(hasEvent(events, 'fireStarted')).toBe(true);
    expect(hasEvent(events, 'breakerTripped')).toBe(true);
    expect(firstEventIndex(events, 'shortCircuit')).toBeLessThan(firstEventIndex(events, 'fireStarted') === -1 ? 1e9 : firstEventIndex(events, 'fireStarted'));
    const soc1 = w.machines.find((m) => m?.battery)!.battery!.socKWh;
    expect(soc1).toBeLessThan(soc0 - 0.0003);
    // after trip the fault disappears (dead circuit) even though water is still there
    runFor(host, 0.3);
    expect(w.power.faults.length).toBe(0);
    expect(w.hazards.fires[String(J_CELL)]).toBeDefined(); // fire keeps burning
  });

  it('flooded junction on a dead circuit (breaker open) does not arc or ignite', () => {
    const host = newHost();
    const w = host.world;
    runFor(host, 2);
    const br = getBreaker(w)!;
    cmd(host, { type: 'toggleBreaker', machineId: br.machineId });
    runFor(host, 0.3);
    w.elements.liquids.water[cellIdx(5, 0, 12)] = 4;
    w.elements.liquids.water[cellIdx(6, 0, 12)] = 4;
    w.elements.liquids.water[cellIdx(7, 0, 12)] = 4;
    const events: import('../src/core/types').DomainEvent[] = [];
    runFor(host, 2, (_i, ev) => events.push(...ev));
    expect(w.power.faults.length).toBe(0);
    expect(hasEvent(events, 'shortCircuit')).toBe(false);
    expect(hasEvent(events, 'fireStarted')).toBe(false);
    expect(w.hazards.fires[String(J_CELL)]).toBeUndefined();
  });
});
