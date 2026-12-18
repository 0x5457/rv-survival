// 1D road profile sampler: y = roadY(x), slope, surface properties.
import { SURFACES } from '../data';
import { smoothstep } from '../grid-utils';
import type { RoadDef, SurfaceId } from '../types';

export interface RoadSample {
  x: number;
  y: number;
  dydx: number;
  slope: number; // rad
  surface: SurfaceId;
  mu: number;
  crr: number;
  segIndex: number;
  segName: string;
}

export interface RoadSampler {
  totalLengthM: number;
  sample(x: number): RoadSample;
}

interface SegCalc {
  startX: number;
  len: number;
  y0: number;
  y1: number;
  surface: SurfaceId;
  bumpAmpM: number;
  bumpLenM: number;
  name: string;
}

export function createRoadSampler(road: RoadDef): RoadSampler {
  const segs: SegCalc[] = [];
  let acc = road.startX;
  for (const s of road.segments) {
    segs.push({
      startX: acc, len: s.lenM, y0: s.y0, y1: s.y1, surface: s.surface,
      bumpAmpM: s.bumpAmpM ?? 0, bumpLenM: s.bumpLenM ?? 1, name: s.name ?? '',
    });
    acc += s.lenM;
  }
  const totalLengthM = acc - road.startX;
  const first = segs[0];
  const last = segs[segs.length - 1];
  const lastX = last.startX + last.len;

  const sample = (x: number): RoadSample => {
    if (x <= first.startX) {
      return { x, y: first.y0, dydx: 0, slope: 0, surface: first.surface, mu: SURFACES[first.surface].mu, crr: SURFACES[first.surface].crr, segIndex: 0, segName: first.name };
    }
    if (x >= lastX) {
      return { x, y: last.y1, dydx: 0, slope: 0, surface: 'asphalt', mu: SURFACES.asphalt.mu, crr: SURFACES.asphalt.crr, segIndex: segs.length - 1, segName: last.name };
    }
    let idx = segs.length - 1;
    for (let i = 0; i < segs.length; i++) {
      if (x < segs[i].startX + segs[i].len) { idx = i; break; }
    }
    const s = segs[idx];
    const u = (x - s.startX) / s.len;
    const base = s.y0 + (s.y1 - s.y0) * smoothstep(u);
    let dydx = ((s.y1 - s.y0) * 6 * u * (1 - u)) / s.len;
    let y = base;
    if (s.bumpAmpM > 0) {
      const ph = (2 * Math.PI * (x - s.startX)) / s.bumpLenM;
      y += s.bumpAmpM * Math.sin(ph);
      dydx += (s.bumpAmpM * 2 * Math.PI * Math.cos(ph)) / s.bumpLenM;
    }
    const surf = SURFACES[s.surface];
    return { x, y, dydx, slope: Math.atan(dydx), surface: s.surface, mu: surf.mu, crr: surf.crr, segIndex: idx, segName: s.name };
  };

  return { totalLengthM, sample };
}
