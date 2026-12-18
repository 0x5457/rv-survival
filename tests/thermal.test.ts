import { describe, it, expect } from 'vitest';
import { newHost } from './helpers';
import { getTemps, getValveByLabel } from '../src/core/selectors';
import type { DomainEvent } from '../src/core/types';

type Policy = 'passive' | 'both' | 'cabOnly' | 'closed';

interface PolicyResult {
  derateAt: number;
  maxEngine: number;
  cabin150: number;
  cabin260: number;
  cabin320: number;
  minBodyAfter200: number;
  events: DomainEvent[];
}

function runPolicy(policy: Policy): PolicyResult {
  const host = newHost();
  const w = host.world;
  const events: DomainEvent[] = [];
  let derateAt = -1;
  let maxEngine = -1e9;
  let applied = false;
  let cabin150 = 0, cabin260 = 0, cabin320 = 0;
  let minBodyAfter200 = 99;
  const cab = getValveByLabel(w, 'V_cab')!;
  const rad = getValveByLabel(w, 'V_rad')!;
  for (let i = 0; i < 60 * 320; i++) {
    const t = w.scenario.elapsedS;
    if (t >= 150 && !applied) {
      applied = true;
      if (policy === 'both' || policy === 'cabOnly') host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: cab.edgeId });
      if (policy === 'cabOnly' || policy === 'closed') host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: rad.edgeId });
    }
    const rep = host.step();
    for (const e of rep.events) events.push(e);
    const temps = getTemps(w);
    maxEngine = Math.max(maxEngine, temps.engineC);
    if (derateAt < 0 && w.vehicle.engine.derated) derateAt = t;
    if (Math.abs(t - 149.5) < 0.02) cabin150 = temps.cabinC;
    if (Math.abs(t - 260) < 0.02) cabin260 = temps.cabinC;
    if (Math.abs(t - 319.5) < 0.02) cabin320 = temps.cabinC;
    if (t > 200) for (const c of w.crew) if (c) minBodyAfter200 = Math.min(minBodyAfter200, c.needs.bodyTempC);
  }
  return { derateAt, maxEngine, cabin150, cabin260, cabin320, minBodyAfter200, events };
}

describe('M3 thermal & overheat thresholds (acceptance T1–T4)', () => {
  it('passive (radiator open, cabin valve closed): engine never derates on the climb, but cabin gets cold', () => {
    const r = runPolicy('passive');
    expect(r.derateAt).toBe(-1);
    expect(r.maxEngine).toBeLessThan(106.5); // peaks ~104 at the top of the climb
    expect(r.maxEngine).toBeGreaterThan(90);
    expect(r.cabin320).toBeLessThan(8);
    expect(r.minBodyAfter200).toBeLessThan(36.0); // crew body temp drifts down in the cold cabin
    expect(r.events.some((e) => e.type === 'engineDerated')).toBe(false);
  }, 30000);

  it('T1: opening V_cab at night (both valves open) keeps engine well below derate and cabin warm', () => {
    const r = runPolicy('both');
    expect(r.derateAt).toBe(-1);
    expect(r.maxEngine).toBeLessThan(100);
    expect(r.cabin260).toBeGreaterThan(15);
    expect(r.cabin320).toBeGreaterThan(12.5);
    expect(r.minBodyAfter200).toBeGreaterThan(36.0);
  }, 30000);

  it('T3: closing V_rad while V_cab is open ("stealing heat") overheats the engine within a minute while the cabin warms fast', () => {
    const r = runPolicy('cabOnly');
    expect(r.derateAt).toBeGreaterThan(150);
    expect(r.derateAt).toBeLessThan(215);
    expect(r.events.some((e) => e.type === 'engineDerated')).toBe(true);
    expect(r.cabin320).toBeGreaterThan(r.cabin150 + 4);
    expect(r.cabin320).toBeGreaterThan(17);
  }, 30000);

  it('T4: closing both valves overheats the engine within a minute and the cabin stays cold', () => {
    const r = runPolicy('closed');
    expect(r.derateAt).toBeGreaterThan(150);
    expect(r.derateAt).toBeLessThan(215);
    expect(r.cabin320).toBeLessThan(8);
  }, 30000);
});
