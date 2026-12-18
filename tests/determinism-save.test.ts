import { describe, it, expect } from 'vitest';
import { newHost, runFor, cmd } from './helpers';
import { SimHost } from '../src/core/sim';
import { hashWorld } from '../src/core/debug';
import { serializeWorld, deserializeWorld, saveToString, worldFromString } from '../src/core/save/save';
import { getValveByLabel } from '../src/core/selectors';
import { drawRng, makeRngState, rngNext } from '../src/core/rng';

describe('determinism & save/load', () => {
  it('same seed + same command script → identical world hash; different commands diverge', () => {
    const script = (h: SimHost) => {
      runFor(h, 5);
      const cab = getValveByLabel(h.world, 'V_cab')!;
      cmd(h, { type: 'toggleValve', valveKind: 'heat', edgeId: cab.edgeId });
      runFor(h, 3);
      cmd(h, { type: 'setCruiseSpeed', mps: 8 });
      runFor(h, 4);
      cmd(h, { type: 'holdBrake', down: true });
      runFor(h, 2);
      cmd(h, { type: 'holdBrake', down: false });
      runFor(h, 4);
      return h.world;
    };
    const a = script(newHost());
    const b = script(newHost());
    expect(hashWorld(a)).toBe(hashWorld(b));

    const hc = newHost();
    runFor(hc, 15);
    expect(hashWorld(hc.world)).not.toBe(hashWorld(a));
  }, 20000);

  it('save → load → continue equals uninterrupted run (deterministic continuation)', () => {
    const h1 = newHost();
    runFor(h1, 6.5); // t=6.5 s
    cmd(h1, { type: 'setCruiseSpeed', mps: 9 });
    runFor(h1, 1.0); // tick 450
    const save = saveToString(h1.world, 'test');
    const { world: loaded } = worldFromString(save);
    const h2 = new SimHost(loaded);
    runFor(h1, 12);
    runFor(h2, 12);
    expect(hashWorld(h2.world)).toBe(hashWorld(h1.world));
    expect(h2.world.tick).toBe(h1.world.tick);
  }, 20000);

  it('serialize → deserialize is stable (re-serializing gives identical JSON) and pure roundtrip is lossless', () => {
    const h = newHost();
    runFor(h, 4);
    const s1 = serializeWorld(h.world, 'label');
    const w1 = deserializeWorld(s1);
    const s2 = serializeWorld(w1, 'label');
    expect(JSON.stringify(s2)).toBe(JSON.stringify(s1));
    // original world untouched by serialization
    const before = hashWorld(h.world);
    deserializeWorld(s1);
    expect(hashWorld(h.world)).toBe(before);
  });

  it('rejects corrupt or too-new saves', () => {
    expect(() => worldFromString('not json')).toThrow();
    const h = newHost();
    const s = serializeWorld(h.world);
    s.version = 999;
    expect(() => deserializeWorld(s)).toThrow();
    expect(() => deserializeWorld({ ...serializeWorld(h.world), format: 'wrong' as 'rv-save' })).toThrow();
  });

  it('named RNG streams are independent: consuming one stream does not change another', () => {
    const a = makeRngState(123);
    const b = makeRngState(123);
    for (let i = 0; i < 7; i++) drawRng(a, 'fire');
    const seqA: number[] = [];
    const seqB: number[] = [];
    for (let i = 0; i < 5; i++) {
      seqA.push(drawRng(a, 'wear'));
      seqB.push(drawRng(b, 'wear'));
    }
    expect(seqA).toEqual(seqB);
    const [v1, s1] = rngNext(42);
    const [v2, s2] = rngNext(42);
    expect(v1).toBe(v2);
    expect(s1).toBe(s2);
    expect(v1).toBeGreaterThanOrEqual(0);
    expect(v1).toBeLessThan(1);
  });
});
