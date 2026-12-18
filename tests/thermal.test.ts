import { describe, it, expect } from 'vitest';
import { newHost } from './helpers';
import { getTemps, getValveByLabel } from '../src/core/selectors';
import type { DomainEvent } from '../src/core/types';

type Policy = 'passive' | 'both' | 'cabOnly' | 'closed';

interface PolicyResult {
  derateAt: number;
  maxEngine: number;
  cabin45: number;
  cabin90: number;
  cabin140: number;
  minBodyAfter60: number;
  events: DomainEvent[];
}

function runPolicy(policy: Policy): PolicyResult {
  const host = newHost();
  const w = host.world;
  const events: DomainEvent[] = [];
  let derateAt = -1;
  let maxEngine = -1e9;
  let applied = false;
  let cabin45 = 0, cabin90 = 0, cabin140 = 0;
  let minBodyAfter60 = 99;
  const cab = getValveByLabel(w, 'V_cab')!;
  const rad = getValveByLabel(w, 'V_rad')!;
  for (let i = 0; i < 60 * 145; i++) {
    const t = w.scenario.elapsedS;
    if (t >= 45 && !applied) {
      applied = true;
      if (policy === 'both' || policy === 'cabOnly') host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: cab.edgeId });
      if (policy === 'cabOnly' || policy === 'closed') host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: rad.edgeId });
    }
    const rep = host.step();
    for (const e of rep.events) events.push(e);
    const temps = getTemps(w);
    maxEngine = Math.max(maxEngine, temps.engineC);
    if (derateAt < 0 && w.vehicle.engine.derated) derateAt = t;
    if (Math.abs(t - 44.5) < 0.02) cabin45 = temps.cabinC;
    if (Math.abs(t - 90) < 0.02) cabin90 = temps.cabinC;
    if (Math.abs(t - 140) < 0.02) cabin140 = temps.cabinC;
    if (t > 60) for (const c of w.crew) if (c) minBodyAfter60 = Math.min(minBodyAfter60, c.needs.bodyTempC);
  }
  return { derateAt, maxEngine, cabin45, cabin90, cabin140, minBodyAfter60, events };
}

describe('M3 thermal & overheat thresholds (acceptance T1–T4)', () => {
  it('passive (radiator open, cabin valve closed): engine never derates, but the cabin gets cold at night', () => {
    const r = runPolicy('passive');
    expect(r.derateAt).toBe(-1);
    expect(r.maxEngine).toBeLessThan(86); // warm but never enters derate
    expect(r.cabin140).toBeLessThan(8);
    expect(r.minBodyAfter60).toBeLessThan(36.35); // crew body temp starts drifting down in the cold cabin
    expect(r.events.some((e) => e.type === 'engineDerated')).toBe(false);
  }, 30000);

  it('T1: opening V_cab at cold onset (both valves open) keeps engine far below derate and the cabin comfortable', () => {
    const r = runPolicy('both');
    expect(r.derateAt).toBe(-1);
    expect(r.maxEngine).toBeLessThan(78);
    expect(r.cabin90).toBeGreaterThan(12.4);
    expect(r.cabin140).toBeGreaterThan(12);
    expect(r.minBodyAfter60).toBeGreaterThan(36.3);
  }, 30000);

  it('T3: closing V_rad while V_cab is open ("stealing heat") overheats the engine before arrival while the cabin warms fast', () => {
    const r = runPolicy('cabOnly');
    expect(r.derateAt).toBeGreaterThan(45);
    expect(r.derateAt).toBeLessThan(102);
    expect(r.events.some((e) => e.type === 'engineDerated')).toBe(true);
    expect(r.cabin140).toBeGreaterThan(r.cabin45 + 1.5);
    expect(r.cabin140).toBeGreaterThan(15);
    expect(r.maxEngine).toBeGreaterThan(130);
  }, 30000);

  it('T4: closing both valves overheats the engine quickly and the cabin stays cold', () => {
    const r = runPolicy('closed');
    expect(r.derateAt).toBeGreaterThan(45);
    expect(r.derateAt).toBeLessThan(100);
    expect(r.cabin140).toBeLessThan(8);
    expect(r.maxEngine).toBeGreaterThan(150);
  }, 30000);
});
