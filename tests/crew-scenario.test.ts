import { describe, it, expect } from 'vitest';
import { newHost, runFor, runUntil, cmd } from './helpers';
import { getValveByLabel, getBreaker, getFires, getPipeSummary, getTrim, getResources } from '../src/core/selectors';
import { cellIdx } from '../src/core/grid-utils';
import { checkInvariants, waterInventoryKg } from '../src/core/debug';
import type { DomainEvent, TaskKind } from '../src/core/types';

interface Timed {
  t: number;
  e: DomainEvent;
}
function stepCollect(host: ReturnType<typeof newHost>, n: number, timed: Timed[]): Timed[] {
  const w = host.world;
  for (let i = 0; i < n; i++) {
    const rep = host.step();
    const t = w.scenario.elapsedS;
    for (const e of rep.events) timed.push({ t, e });
  }
  return timed;
}
const kindsDone = (timed: Timed[], kind: TaskKind) =>
  timed.filter((x) => x.e.type === 'crewTaskDone' && x.e.kind === kind);

const J_CELL = cellIdx(6, 0, 12);

describe('M4 crew AI & failure chain (no intervention)', () => {
  it('leak → short → fire → breaker trip → AI extinguish / shut valve / patch / dry / reset; loop recovers', () => {
    const host = newHost();
    const w = host.world;
    const timed: Timed[] = [];
    stepCollect(host, 60 * 300, timed);
    const idx = (type: DomainEvent['type'], nth = 0) => {
      let c = 0;
      for (let i = 0; i < timed.length; i++) if (timed[i].e.type === type) { if (c === nth) return i; c++; }
      return -1;
    };
    // chain order
    expect(idx('pipeLeakStarted')).toBeGreaterThan(0);
    expect(idx('pipeBurst')).toBeGreaterThan(0);
    expect(idx('shortCircuit')).toBeGreaterThan(idx('pipeBurst'));
    expect(idx('fireStarted')).toBeGreaterThan(idx('shortCircuit'));
    expect(idx('breakerTripped')).toBeGreaterThan(idx('fireStarted'));
    expect(idx('breakerTripped')).toBeGreaterThan(idx('shortCircuit'));
    // all within the bump section window (~t 235..260)
    const burst = timed[idx('pipeBurst')];
    expect(burst.t).toBeGreaterThan(225);
    expect(burst.t).toBeLessThan(270);

    // crew priority: first assignment after fireStarted is extinguishFire
    const fi = idx('fireStarted');
    const nextAssign = timed.slice(fi).find((x) => x.e.type === 'crewTaskAssigned');
    expect(nextAssign && nextAssign.e.type === 'crewTaskAssigned' && nextAssign.e.kind).toBe('extinguishFire');

    // completion order: extinguish → shutValve → patch → dry → reset
    const seq: [TaskKind, number][] = [
      ['extinguishFire', kindsDone(timed, 'extinguishFire')[0]?.t ?? -1],
      ['shutValve', kindsDone(timed, 'shutValve')[0]?.t ?? -1],
      ['patchPipe', kindsDone(timed, 'patchPipe')[0]?.t ?? -1],
      ['dryCell', kindsDone(timed, 'dryCell')[0]?.t ?? -1],
      ['resetBreaker', kindsDone(timed, 'resetBreaker')[0]?.t ?? -1],
    ];
    for (const [k, t] of seq) expect(t, `task ${k} done`).toBeGreaterThan(0);
    for (let i = 1; i < seq.length; i++) expect(seq[i][1], `${seq[i][0]} after ${seq[i - 1][0]}`).toBeGreaterThan(seq[i - 1][1] - 0.01);

    // final state recovery
    expect(getFires(w).length).toBe(0);
    const pipe = getPipeSummary(w);
    expect(pipe.oldJointBurst).toBe(false);
    expect(pipe.leaking).toBe(false);
    expect(pipe.oldJointIntegrity).toBeGreaterThanOrEqual(0.8);
    const br = getBreaker(w)!;
    expect(br.closed).toBe(true);
    expect(br.tripped).toBe(false);
    expect(w.derived.lightsOn).toBe(true);
    for (const c of w.crew) if (c) expect(c.needs.health).toBeGreaterThan(0.9);
    expect(timed.some((x) => x.e.type === 'crewDown')).toBe(false);
    // invariants hold
    expect(checkInvariants(w)).toEqual([]);
  }, 30000);
});

describe('M4 player mitigations before the short circuit', () => {
  it('closing V_water at burst stops the leak → residual water never reaches the short threshold → no short, no fire', () => {
    const host = newHost();
    const w = host.world;
    let maxJWater = 0;
    let acted = false;
    const events: DomainEvent[] = [];
    runFor(host, 236); // drive to the bump section without recording
    for (let i = 0; i < 60 * 20; i++) {
      const rep = host.step();
      for (const e of rep.events) {
        events.push(e);
        if (!acted && e.type === 'pipeBurst') {
          acted = true;
          const v = getValveByLabel(w, 'V_water')!;
          host.enqueue({ type: 'toggleValve', valveKind: 'pipe', edgeId: v.edgeId });
        }
      }
      maxJWater = Math.max(maxJWater, w.elements.liquids.water[J_CELL] ?? 0);
    }
    expect(events.some((e) => e.type === 'pipeBurst')).toBe(true);
    expect(events.some((e) => e.type === 'shortCircuit')).toBe(false);
    expect(events.some((e) => e.type === 'fireStarted')).toBe(false);
    expect(events.some((e) => e.type === 'breakerTripped')).toBe(false);
    expect(maxJWater).toBeLessThan(2.0);
    expect(getBreaker(w)!.closed).toBe(true);
    const pipe = getPipeSummary(w);
    expect(pipe.leaking).toBe(false);
    expect(pipe.oldJointIntegrity).toBeGreaterThanOrEqual(0.8); // crew patched it
    expect(events.some((e) => e.type === 'crewTaskDone' && e.kind === 'patchPipe')).toBe(true);
    expect(checkInvariants(w)).toEqual([]);
  }, 15000);

  it('opening the breaker K at burst cuts power to the junction box → no short, no fire; AI still closes valve and patches', () => {
    const host = newHost();
    const w = host.world;
    let acted = false;
    const events: DomainEvent[] = [];
    runFor(host, 236); // drive to the bump section without recording
    for (let i = 0; i < 60 * 20; i++) {
      const rep = host.step();
      for (const e of rep.events) {
        events.push(e);
        if (!acted && e.type === 'pipeBurst') {
          acted = true;
          host.enqueue({ type: 'toggleBreaker', machineId: getBreaker(w)!.machineId });
        }
      }
    }
    expect(events.some((e) => e.type === 'pipeBurst')).toBe(true);
    expect(events.some((e) => e.type === 'shortCircuit')).toBe(false);
    expect(events.some((e) => e.type === 'fireStarted')).toBe(false);
    expect(events.some((e) => e.type === 'breakerTripped')).toBe(false);
    expect(getBreaker(w)!.closed).toBe(false);
    expect(events.some((e) => e.type === 'crewTaskDone' && e.kind === 'patchPipe')).toBe(true);
    expect(events.some((e) => e.type === 'crewTaskDone' && e.kind === 'shutValve')).toBe(true);
    expect(w.derived.lightsOn).toBe(false);
    // player re-closes the breaker → lights back on
    cmd(host, { type: 'toggleBreaker', machineId: getBreaker(w)!.machineId });
    runFor(host, 0.5);
    expect(getBreaker(w)!.closed).toBe(true);
    expect(w.derived.lightsOn).toBe(true);
  }, 15000);
});

describe('M5 good-player run: arrive → park → pump → summary', () => {
  it('reaches 芦湾营地, auto-brakes, parks on jacks, fills water tank (trim shifts rearward), scenario succeeds', () => {
    const host = newHost();
    const w = host.world;
    const timed: Timed[] = [];
    // good player: open cabin heater valve when cold night starts
    let openedCab = false;
    for (let i = 0; i < 60 * 420; i++) {
      if (!openedCab && w.scenario.elapsedS >= 150) {
        openedCab = true;
        const cab = getValveByLabel(w, 'V_cab')!;
        host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: cab.edgeId });
      }
      const rep = host.step();
      const t = w.scenario.elapsedS;
      for (const e of rep.events) timed.push({ t, e });
      if (w.route.arrivedPoiId && Math.abs(w.vehicle.vx) < 0.25) break;
    }
    expect(w.route.arrivedPoiId).toBe('poi');
    expect(Math.abs(w.vehicle.vx)).toBeLessThan(0.3); // auto-brake stopped the RV
    expect(timed.some((x) => x.e.type === 'engineDerated')).toBe(false);

    // park
    cmd(host, { type: 'holdBrake', down: true });
    cmd(host, { type: 'setJackTarget', deployed: true });
    const tPark = runUntil(host, (ww) => ww.vehicle.mode === 'parked', 5);
    expect(tPark).toBeGreaterThan(0);
    expect(w.vehicle.jacks.locked).toBe(true);
    expect(w.scenario.state).toBe('success');
    const ended = timed.find((x) => x.e.type === 'scenarioEnded');
    // (scenarioEnded was emitted in the runUntil call above; check via world.summary)
    expect(w.scenario.summary?.result).toBe('success');
    expect(w.scenario.objectives.arrive.done).toBe(true);
    expect(w.scenario.objectives.park.done).toBe(true);
    expect(w.scenario.summary!.firesStarted).toBeGreaterThanOrEqual(1);
    expect(w.scenario.summary!.crewTasksDone).toBeGreaterThan(3);

    // pump water: +180 kg rear load → rear axle load grows, COM shifts rearward
    runFor(host, 0.5);
    const trimBefore = getTrim(w);
    const waterBefore = getResources(w).waterKg;
    expect(waterBefore).toBeLessThan(80);
    cmd(host, { type: 'startPump' });
    const tFill = runUntil(host, (ww) => (ww.scenario.pump?.running ?? false) === false, 60);
    expect(tFill).toBeGreaterThan(0);
    runFor(host, 0.2);
    const trimAfter = getTrim(w);
    expect(getResources(w).waterKg).toBeCloseTo(240, 1);
    expect(w.scenario.objectives.refill.done).toBe(true);
    expect(trimAfter.rearLoadN - trimBefore.rearLoadN).toBeGreaterThan(800); // ~180 kg added at rear
    expect(trimAfter.comX).toBeLessThan(trimBefore.comX - 0.1);
    expect(trimAfter.rearCompM).toBeGreaterThan(trimBefore.rearCompM + 0.015);
    expect(checkInvariants(w)).toEqual([]);

    // after pumping, water inventory conserved from tank fill event perspective
    expect(waterInventoryKg(w)).toBeGreaterThan(240);
    void ended;
  }, 40000);
});
