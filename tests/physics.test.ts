import { describe, it, expect } from 'vitest';
import { newHost, runFor, cmd, hasEvent } from './helpers';
import { createWorld } from '../src/core/init';
import { SimHost } from '../src/core/sim';
import { getTrim, getValves } from '../src/core/selectors';
import { cellIdx } from '../src/core/grid-utils';
import { computeMass } from '../src/core/systems/physics';

describe('M1 vehicle physics & mass', () => {
  it('settles to static equilibrium on flat road: loads sum to M·g and vehicle stays still', () => {
    const host = newHost();
    const w = host.world;
    cmd(host, { type: 'cruiseOff' });
    runFor(host, 5);
    const m = w.vehicle.mass;
    expect(Math.abs(w.vehicle.vx)).toBeLessThan(0.08);
    const sum = m.frontLoadN + m.rearLoadN;
    expect(sum).toBeGreaterThan(m.totalKg * 9.81 * 0.97);
    expect(sum).toBeLessThan(m.totalKg * 9.81 * 1.04);
    expect(w.vehicle.axles.front.contact).toBe(true);
    expect(w.vehicle.axles.rear.contact).toBe(true);
    expect(m.frontCompressionM).toBeGreaterThan(0.05);
    expect(m.rearCompressionM).toBeGreaterThan(0.05);
    expect(Math.abs(w.vehicle.theta)).toBeLessThan(0.05);
    // static axle loads follow lever rule with COM
    const fx = w.chassis.frontAxle.anchorLocal.x;
    const rx = w.chassis.rearAxle.anchorLocal.x;
    const leverFront = (m.totalKg * 9.81 * (m.comLocal.x - rx)) / (fx - rx);
    expect(Math.abs(m.frontLoadN - leverFront) / leverFront).toBeLessThan(0.08);
  });

  it('moving mass (ballast drums) shifts COM, trim, axle loads and static suspension compression', () => {
    const host = newHost();
    const w = host.world;
    // park so masses can be relocated and the chassis is locked
    cmd(host, { type: 'cruiseOff' });
    cmd(host, { type: 'holdBrake', down: true });
    runFor(host, 1.2);
    cmd(host, { type: 'setJackTarget', deployed: true });
    runFor(host, 3.2);
    expect(w.vehicle.mode).toBe('parked');
    runFor(host, 0.3);
    const before = getTrim(w);
    expect(before.frontPct).toBeLessThan(0.46); // rear-heavy initially (ballast + water tank at the rear)
    // move both 100 kg drums forward along the floor row (cells 1,2 → 4,5)
    runFor(host, 0.05);
    cmd(host, { type: 'relocateBallast', itemId: 1, toCell: cellIdx(4, 0, 12) });
    cmd(host, { type: 'relocateBallast', itemId: 2, toCell: cellIdx(5, 0, 12) });
    runFor(host, 0.3);
    const after = getTrim(w);
    expect(after.comX).toBeGreaterThan(before.comX + 0.1);
    expect(after.trim).toBeLessThan(before.trim - 0.03);
    expect(after.frontPct).toBeGreaterThan(before.frontPct + 0.015);
    expect(after.frontLoadN).toBeGreaterThan(before.frontLoadN + 250);
    expect(after.rearLoadN).toBeLessThan(before.rearLoadN - 250);
    expect(after.frontCompM).toBeGreaterThan(before.frontCompM + 0.004);
    expect(after.rearCompM).toBeLessThan(before.rearCompM - 0.004);
    // total mass unchanged, load sum still M·g
    expect(Math.abs(after.totalKg - before.totalKg)).toBeLessThan(0.05); // only minor fuel burn in between
    expect(after.frontLoadN + after.rearLoadN).toBeCloseTo(after.totalKg * 9.81, 0);
    // pure mass aggregator check: shifting drums changes COM monotonically
    const w2 = createWorld();
    computeMass(w2);
    const c0 = w2.vehicle.mass.comLocal.x;
    w2.items[1]!.cell = cellIdx(5, 0, 12);
    w2.items[2]!.cell = cellIdx(4, 0, 12);
    computeMass(w2);
    expect(w2.vehicle.mass.comLocal.x).toBeGreaterThan(c0 + 0.1);
  });

  it('cruise control converges to target speed within tolerance without sustained oscillation', () => {
    const host = newHost();
    const w = host.world;
    // (flat road / constant grade section, before the compressed-scenario climb)
    runFor(host, 30);
    const v1 = w.vehicle.vx;
    runFor(host, 5); // 30..35
    const v2 = w.vehicle.vx;
    runFor(host, 4); // 35..39
    const v3 = w.vehicle.vx;
    expect(Math.abs(v2 - 10)).toBeLessThan(0.5);
    expect(Math.abs(v3 - 10)).toBeLessThan(0.5);
    expect(Math.abs(v3 - v2)).toBeLessThan(0.25);
    expect(Math.abs(v1 - 10)).toBeLessThan(1.0);
    // changing target with command works
    cmd(host, { type: 'setCruiseSpeed', mps: 7 });
    runFor(host, 8);
    expect(Math.abs(w.vehicle.vx - 7)).toBeLessThan(0.7);
    cmd(host, { type: 'setCruiseSpeed', mps: 99 }); // clamped to 16
    expect(w.vehicle.cruise.targetMps).toBe(16);
  });

  it('manual brake overrides cruise and slows the vehicle', () => {
    const host = newHost();
    const w = host.world;
    runFor(host, 30);
    const v0 = w.vehicle.vx;
    cmd(host, { type: 'holdBrake', down: true });
    runFor(host, 5);
    expect(w.vehicle.vx).toBeLessThan(v0 - 5);
    expect(w.vehicle.cruise.brake).toBeGreaterThan(0.95);
    expect(w.vehicle.axles.rear.brakeN).toBeLessThan(0); // braking force opposes forward motion
  });

  it('L gear pulls ahead of D gear from standstill on a grade (higher low-speed force limit)', () => {
    const slopeRoad = {
      startX: 0, poiX: 400, poiName: '坡',
      segments: [{ lenM: 400, y0: 0, y1: 400 * Math.tan((3.5 * Math.PI) / 180), surface: 'asphalt' as const }],
    };
    const mk = (gear: 'D' | 'L') => {
      const w = createWorld();
      w.road = JSON.parse(JSON.stringify(slopeRoad));
      const host = new SimHost(w);
      host.world.vehicle.x = 0;
      host.world.vehicle.y = 1.70;
      cmd(host, { type: 'setGear', gear });
      return host;
    };
    const hD = mk('D');
    const hL = mk('L');
    runFor(hD, 1.8);
    runFor(hL, 1.8);
    expect(hL.world.vehicle.vx).toBeGreaterThan(hD.world.vehicle.vx + 1.2);
    expect(hL.world.vehicle.x).toBeGreaterThan(hD.world.vehicle.x + 1.0);
    expect(hL.world.vehicle.theta).toBeGreaterThan(0.005); // nose up on the climb
    // longer run: D closes the gap once power-limited, but L was clearly ahead early
    runFor(hD, 3);
    runFor(hL, 3);
    expect(hL.world.vehicle.x).toBeGreaterThan(hD.world.vehicle.x);
  });

  it('jacks deploy & lock when stopped, reject while moving, allow ballast relocation only when parked, and release cleanly', () => {
    const host = newHost();
    const w = host.world;
    // reject while moving
    runFor(host, 6);
    let ev = cmd(host, { type: 'setJackTarget', deployed: true });
    expect(ev.some((e) => e.type === 'commandRejected')).toBe(true);
    expect(w.vehicle.jacks.target).toBe('stowed');
    // stop with manual brake
    cmd(host, { type: 'cruiseOff' });
    cmd(host, { type: 'holdBrake', down: true });
    runFor(host, 6);
    expect(Math.abs(w.vehicle.vx)).toBeLessThan(0.3);
    cmd(host, { type: 'setJackTarget', deployed: true });
    runFor(host, 3.2);
    expect(w.vehicle.mode).toBe('parked');
    expect(w.vehicle.jacks.locked).toBe(true);
    // frozen kinematics
    const y0 = w.vehicle.y;
    const th0 = w.vehicle.theta;
    runFor(host, 2);
    expect(w.vehicle.y).toBe(y0);
    expect(w.vehicle.theta).toBe(th0);
    expect(Math.abs(w.vehicle.vx)).toBe(0);
    // ballast relocation only when parked; trim & loads react
    const before = getTrim(w);
    runFor(host, 0.1);
    ev = cmd(host, { type: 'relocateBallast', itemId: 1, toCell: cellIdx(5, 0, 12) });
    expect(ev.some((e) => e.type === 'ballastMoved')).toBe(true);
    ev = cmd(host, { type: 'relocateBallast', itemId: 2, toCell: cellIdx(4, 0, 12) });
    runFor(host, 0.3);
    const after = getTrim(w);
    expect(after.frontPct).toBeGreaterThan(before.frontPct + 0.005);
    // reject relocating onto occupied cell
    ev = cmd(host, { type: 'relocateBallast', itemId: 1, toCell: cellIdx(4, 0, 12) });
    expect(ev.some((e) => e.type === 'commandRejected')).toBe(true);
    // release jacks → driving again
    cmd(host, { type: 'toggleJack' });
    runFor(host, 3.2);
    expect(w.vehicle.mode).toBe('driving');
    expect(w.vehicle.jacks.locked).toBe(false);
  });

  it('valve & breaker commands toggle state (heat valves V_cab / V_rad / water valve V_water)', () => {
    const host = newHost();
    const w = host.world;
    const cab = getValves(w).find((v) => v.label === 'V_cab')!;
    expect(cab.open).toBe(false);
    const ev = cmd(host, { type: 'toggleValve', valveKind: 'heat', edgeId: cab.edgeId });
    expect(ev.some((e) => e.type === 'valveChanged')).toBe(true);
    expect(getValves(w).find((v) => v.label === 'V_cab')!.open).toBe(true);
    const rad = getValves(w).find((v) => v.label === 'V_rad')!;
    cmd(host, { type: 'toggleValve', valveKind: 'heat', edgeId: rad.edgeId });
    expect(getValves(w).find((v) => v.label === 'V_rad')!.open).toBe(false);
    const water = getValves(w).find((v) => v.label === 'V_water')!;
    cmd(host, { type: 'toggleValve', valveKind: 'pipe', edgeId: water.edgeId });
    expect(getValves(w).find((v) => v.label === 'V_water')!.open).toBe(false);
  });
});
