// Loaded pixel-art plates (all baked from code with pixelcore / extracted CC0 sprites; see tools / pixel_art).
import envDuskUrl from './assets/env_dusk.png';
import envNightUrl from './assets/env_night.png';
import rvPlateUrl from './assets/rv_plate.png';
import crewHeUrl from './assets/crew_he.png';
import crewZhouUrl from './assets/crew_zhou.png';

export interface Plates {
  envDusk: HTMLImageElement;
  envNight: HTMLImageElement;
  rv: HTMLImageElement;
  crewHe: HTMLImageElement;
  crewZhou: HTMLImageElement;
}

function load(url: string): HTMLImageElement {
  const img = new Image();
  img.src = url;
  return img;
}

export function loadPlates(): Plates {
  return {
    envDusk: load(envDuskUrl),
    envNight: load(envNightUrl),
    rv: load(rvPlateUrl),
    crewHe: load(crewHeUrl),
    crewZhou: load(crewZhouUrl),
  };
}

export function ready(img: HTMLImageElement): boolean {
  return img.complete && img.naturalWidth > 0;
}
