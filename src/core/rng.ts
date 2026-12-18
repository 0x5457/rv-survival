// Named deterministic RNG streams (mulberry32 cores). State is a plain number per stream and is saved with the world.
export type RngStream = 'fire' | 'wear' | 'crew' | 'weather' | 'scenario' | 'test';

export const RNG_STREAMS: RngStream[] = ['fire', 'wear', 'crew', 'weather', 'scenario', 'test'];

export function makeRngState(seed: number): Record<string, number> {
  const out: Record<string, number> = {};
  let s = seed >>> 0;
  for (const name of RNG_STREAMS) {
    // mix stream name + seed
    let h = s ^ 0x9e3779b9;
    for (let i = 0; i < name.length; i++) {
      h = Math.imul(h ^ name.charCodeAt(i), 0x85ebca6b) >>> 0;
    }
    s = (s + 0x6d2b79f5) >>> 0;
    out[name] = (h ^ s) >>> 0;
  }
  return out;
}

/** Returns [value 0..1, nextState]. */
export function rngNext(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) >>> 0;
  const nextState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [v, nextState];
}

export function drawRng(rng: Record<string, number>, stream: string): number {
  const [v, ns] = rngNext((rng[stream] ?? 1) >>> 0);
  rng[stream] = ns;
  return v;
}
