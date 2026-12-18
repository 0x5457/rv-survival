// Detailed pixel sprites for machines and crew (Dave-the-Diver-inspired: chunky shapes, 3-4 tone shading,
// rim highlights, expressive chibi characters, juicy task bubbles & animated parts).
import {
  PAL, px, polyPx, circlePx, ringPx, ellipsePx, linePx, textPx, mixHex, clamp01, type Ctx,
} from './art';
import type { WorldState, MachineInstance, TaskKind } from '../core/types';
import { getValves } from '../core/selectors';

const O = PAL.outline;
const D = PAL.outlineDeep;

function bolt(ctx: Ctx, x: number, y: number, c = '#5a6688', hi = '#c3ccd8'): void {
  px(ctx, x, y, 2, 2, O);
  px(ctx, x, y, 1, 1, hi);
  void c;
}

// ================================================================== MACHINES
export function drawMachine(ctx: Ctx, world: WorldState, m: MachineInstance, t: number, cold: number): void {
  const x = m.x * 32;
  const y = (3 - m.y - (m.h - 1)) * 32;
  ctx.save();
  ctx.translate(x, y);
  // soft contact shadow
  px(ctx, 2, m.h * 32 - 2, m.w * 32 - 4, 2, 'rgba(8,6,16,0.35)');
  switch (m.kind) {
    case 'engine': drawEngine(ctx, world, m, t); break;
    case 'fuelTank': drawFuelTank(ctx, world, m, t); break;
    case 'battery': drawBattery(ctx, world, m, t); break;
    case 'radiator': drawRadiator(ctx, world, m, t, cold); break;
    case 'cabinHeater': drawCabinHeater(ctx, world, m, t, cold); break;
    case 'pump': drawPump(ctx, world, m, t); break;
    case 'waterTank': drawWaterTank(ctx, world, m, t, cold); break;
    case 'wasteTank': drawWasteTank(ctx, world, m, t); break;
    case 'breaker': drawBreaker(ctx, world, m, t); break;
    case 'junctionBox': drawJunctionBox(ctx, world, m, t); break;
    case 'light': drawLight(ctx, world, m, t); break;
    case 'faucet': drawFaucet(ctx, world, m, t); break;
    default:
      px(ctx, 4, 4, 24, 24, O);
      px(ctx, 6, 6, 20, 20, '#5a6688');
  }
  ctx.restore();
}

function drawEngine(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const eng = world.vehicle.engine;
  const run = eng.running;
  const node = world.thermal.nodes[m.tempNodeId];
  const temp = node ? node.tempC : 60;
  const hot = temp > (node?.derateC ?? 106) - 8;
  const vib = run ? (Math.floor(t * 26) % 2) : 0;

  // skid base
  px(ctx, 1, 53, 62, 10, O);
  px(ctx, 2, 54, 60, 8, '#2e3650');
  px(ctx, 2, 54, 60, 2, '#5f6c92');
  px(ctx, 2, 60, 60, 2, '#1b2036');
  for (const bx of [6, 54]) {
    px(ctx, bx, 57, 4, 3, O);
    px(ctx, bx + 1, 57, 2, 2, '#8a96b4');
  }

  // main block
  px(ctx, 2, 15, 60, 38, O);
  px(ctx, 3, 16, 58, 36, '#2f6b64');
  px(ctx, 4, 16, 56, 5, '#4f9a8f');
  px(ctx, 4, 21, 56, 2, '#3a8076');
  px(ctx, 4, 46, 56, 6, '#22504c');
  px(ctx, 3, 16, 2, 36, '#3a8076');
  px(ctx, 59, 16, 2, 36, '#22504c');
  // rivets
  for (const bx of [6, 24, 42, 56]) bolt(ctx, bx, 48);

  // valve cover (top-left)
  px(ctx, 4, 5, 27, 12, O);
  px(ctx, 5, 6, 25, 10, '#6f7e9b');
  px(ctx, 5, 6, 25, 3, '#c3ccd8');
  px(ctx, 5, 13, 25, 3, '#3f4a66');
  px(ctx, 8, 8, 6, 2, '#e8eef8');
  px(ctx, 22, 4, 6, 4, O);
  px(ctx, 23, 5, 4, 2, '#e0a03c');
  bolt(ctx, 8, 9);
  bolt(ctx, 26, 9);

  // exhaust stack (top-right)
  px(ctx, 47, 2, 10, 19, O);
  px(ctx, 48, 3, 8, 3, '#3a4460');
  px(ctx, 48, 6, 8, 12, '#8f9bb4');
  px(ctx, 49, 7, 2, 11, '#e8eef8');
  px(ctx, 48, 11, 8, 2, '#5c6a86');
  px(ctx, 48, 16, 8, 2, '#5c6a86');

  // cylinder heads
  for (let i = 0; i < 4; i++) {
    const cx = 7 + i * 10;
    const cy = 23 + vib;
    px(ctx, cx - 1, cy - 1, 10, 27, O);
    px(ctx, cx, cy, 8, 3, '#e8eef8');
    px(ctx, cx, cy + 3, 8, 20, '#8f9bb4');
    px(ctx, cx, cy + 3, 2, 20, '#c3ccd8');
    px(ctx, cx + 6, cy + 3, 2, 20, '#5c6a86');
    px(ctx, cx, cy + 22, 8, 2, '#3f4a66');
    // glow slit
    const glow = run ? (Math.floor(t * 10 + i) % 2 === 0 ? '#ffb45e' : '#ff8a3a') : '#4a3a3a';
    px(ctx, cx + 2, cy + 8, 4, 11, '#2a1c2e');
    px(ctx, cx + 3, cy + 9, 2, 9, glow);
    if (hot) px(ctx, cx + 3, cy + 9, 2, 2, '#fff2b8');
    // top bolt
    px(ctx, cx + 3, cy + 4, 2, 1, '#3f4a66');
  }

  // side flywheel / gauge
  const fx = 53, fy = 40;
  circlePx(ctx, fx, fy, 8, O);
  circlePx(ctx, fx, fy, 6, '#59657f');
  ringPx(ctx, fx, fy, 5, '#c3ccd8');
  if (run) {
    const a = eng.rpm * 0.006 + t * 6;
    for (let k = 0; k < 3; k++) {
      const aa = a + (k * Math.PI * 2) / 3;
      px(ctx, fx + Math.cos(aa) * 3.4 - 1, fy + Math.sin(aa) * 3.4 - 1, 2, 2, '#e8eef8');
    }
  } else {
    px(ctx, fx - 1, fy - 1, 2, 2, '#c3ccd8');
  }

  // status LEDs
  circlePx(ctx, 9, 57, 2, run ? '#7dff9a' : '#3a4450');
  px(ctx, 8, 56, 1, 1, run ? '#e8fff0' : '#59657f');
  // heat warning flame
  if (hot) {
    const blink = Math.floor(t * 5) % 2 === 0;
    px(ctx, 35, 6, 6, 7, O);
    px(ctx, 36, 7, 4, 5, blink ? '#ff8a3a' : '#e04a2e');
    px(ctx, 37, 9, 2, 2, '#ffe08a');
    px(ctx, 37 + (blink ? 1 : -1), 4, 2, 2, '#ffcf5a');
  }
  // scorch marks when damaged
  if (m.health < 0.65) {
    px(ctx, 14, 30, 10, 6, 'rgba(28,18,24,0.55)');
    px(ctx, 40, 24, 8, 5, 'rgba(28,18,24,0.5)');
  }
  // exhaust steam wisps when running hot
  if (run && temp > 70) {
    for (let i = 0; i < 2; i++) {
      const ph = (t * 1.6 + i * 0.5) % 1;
      const ay = 4 - ph * 9;
      const ax = 51 + Math.sin(t * 4 + i * 2) * 2;
      px(ctx, ax, ay, 1 + Math.floor(ph * 2), 1 + Math.floor(ph * 2), `rgba(236,240,248,${(0.55 * (1 - ph)).toFixed(2)})`);
    }
  }
}

function drawFuelTank(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const ratio = m.tank ? clamp01(m.tank.kg / m.tank.capacityKg) : 0;
  // handle
  px(ctx, 10, 2, 12, 4, O);
  px(ctx, 11, 3, 10, 2, '#f0e2c4');
  px(ctx, 12, 3, 8, 1, '#c9b48c');
  // cap
  px(ctx, 19, 5, 7, 4, O);
  px(ctx, 20, 6, 5, 2, '#f0b24a');
  px(ctx, 20, 6, 3, 1, '#ffe08a');
  // body
  px(ctx, 5, 8, 22, 21, O);
  px(ctx, 6, 9, 20, 19, '#c8563a');
  px(ctx, 6, 9, 20, 4, '#f07950');
  px(ctx, 8, 10, 10, 1, '#ffb48c');
  px(ctx, 6, 22, 20, 6, '#8f3524');
  px(ctx, 6, 17, 20, 1, '#a8442e');
  px(ctx, 22, 10, 3, 17, '#de6a48');
  // X embossed ribs
  for (let i = 0; i < 7; i++) {
    px(ctx, 8 + i, 13 + i, 2, 2, '#9a3c28');
    px(ctx, 14 - i + 0, 13 + i, 2, 2, '#9a3c28');
  }
  // level sight window
  px(ctx, 23, 11, 4, 15, O);
  px(ctx, 24, 12, 2, 13, '#2a1c2e');
  const fh = Math.round(13 * ratio);
  px(ctx, 24, 25 - fh, 2, fh, '#ffb45e');
  px(ctx, 24, 25 - fh, 1, 1, '#fff2b8');
  // tiny label
  px(ctx, 7, 21, 9, 5, O);
  px(ctx, 8, 22, 7, 3, '#f6ecd6');
  px(ctx, 10, 22, 3, 1, '#c8563a');
  px(ctx, 11, 23, 1, 2, '#c8563a');
  void t;
}

function drawBattery(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const soc = m.battery ? clamp01(m.battery.socKWh / m.battery.capacityKWh) : 0;
  // terminals
  px(ctx, 6, 4, 6, 5, O);
  px(ctx, 7, 4, 4, 3, '#e0564a');
  px(ctx, 7, 4, 2, 1, '#ff9a8a');
  px(ctx, 20, 4, 6, 5, O);
  px(ctx, 21, 4, 4, 3, '#c3ccd8');
  px(ctx, 21, 4, 2, 1, '#f4f8ff');
  // case
  px(ctx, 3, 8, 26, 21, O);
  px(ctx, 4, 9, 24, 19, '#2f3a5c');
  px(ctx, 4, 9, 24, 5, '#46578a');
  px(ctx, 5, 10, 12, 1, '#7f92c4');
  px(ctx, 4, 24, 24, 4, '#1b2138');
  px(ctx, 26, 14, 2, 10, '#3d4c78');
  // lightning bolt icon
  const bx = 16, by = 18;
  px(ctx, bx, by - 6, 4, 3, O); px(ctx, bx - 2, by - 3, 4, 3, O); px(ctx, bx - 4, by - 1, 6, 2, O); px(ctx, bx - 1, by + 1, 4, 3, O); px(ctx, bx - 3, by + 3, 4, 3, O);
  px(ctx, bx, by - 5, 2, 3, '#ffe066'); px(ctx, bx - 2, by - 2, 3, 2, '#ffe066'); px(ctx, bx - 3, by, 4, 1, '#ffe066'); px(ctx, bx - 1, by + 1, 2, 2, '#ffe066'); px(ctx, bx - 2, by + 3, 2, 1, '#ffe066');
  px(ctx, bx, by - 5, 1, 1, '#fff8dc');
  // charge bar (4 cells)
  for (let i = 0; i < 4; i++) {
    const on = soc > (i + 0.3) / 4;
    px(ctx, 6 + i * 5, 22, 4, 2, '#1b2138');
    px(ctx, 6 + i * 5, 22, on ? 4 : 0, 2, soc < 0.25 ? '#ff6a5a' : '#7dff9a');
  }
  // little bolt dot pulse when charging
  const pulse = 0.5 + 0.5 * Math.sin(t * 5);
  if (soc < 0.999) px(ctx, 26, 10, 2, 2, `rgba(140,240,255,${(0.4 + 0.5 * pulse).toFixed(2)})`);
}

function drawRadiator(ctx: Ctx, world: WorldState, m: MachineInstance, t: number, cold: number): void {
  const node = world.thermal.nodes[m.tempNodeId];
  const temp = node ? node.tempC : 20;
  const hot = clamp01((temp - 30) / 90);
  // top tank + cap
  px(ctx, 13, 1, 6, 4, O);
  px(ctx, 14, 2, 4, 2, '#d9a441');
  px(ctx, 14, 2, 2, 1, '#ffe08a');
  px(ctx, 4, 4, 24, 7, O);
  px(ctx, 5, 5, 22, 5, '#aeb9cc');
  px(ctx, 5, 5, 22, 2, '#eef3fb');
  px(ctx, 5, 9, 22, 1, '#6c7a96');
  // core with fins
  px(ctx, 5, 11, 22, 16, O);
  px(ctx, 6, 12, 20, 14, '#232a40');
  for (let i = 0; i < 6; i++) {
    const fx = 7 + i * 3 + 1;
    px(ctx, fx, 12, 2, 14, i % 2 === 0 ? '#c3ccd8' : '#a9b6cb');
    px(ctx, fx, 12, 1, 14, '#eef3fb');
    px(ctx, fx + 2, 12, 1, 14, '#4c5874');
  }
  // bottom tank
  px(ctx, 4, 26, 24, 5, O);
  px(ctx, 5, 27, 22, 3, '#8f9bb4');
  px(ctx, 5, 27, 22, 1, '#e8eef8');
  // heat glow overlay + wavy shimmer
  if (hot > 0.05) {
    px(ctx, 6, 12, 20, 14, `rgba(255,110,60,${(0.45 * hot).toFixed(2)})`);
    for (let i = 0; i < 3; i++) {
      const ph = (t * 2.4 + i * 0.37) % 1;
      const sy = 22 - ph * 10;
      const sx = 9 + i * 6 + Math.round(Math.sin(t * 7 + i * 2) * 1.5);
      px(ctx, sx, 2 - ph * 5 + 2, 1, 3, `rgba(255,240,210,${(0.5 * hot * (1 - ph)).toFixed(2)})`);
      void sy;
    }
  }
  // frost tint when very cold & not hot
  if (cold > 0.6 && hot < 1 / 300) px(ctx, 5, 4, 6, 3, 'rgba(220,240,255,0.65)');
}

function drawCabinHeater(ctx: Ctx, world: WorldState, m: MachineInstance, t: number, cold: number): void {
  const cabOn = !!getValves(world).find((v) => v.label === 'V_cab' && v.open);
  const powered = m.powerRatio > 0.35;
  // top bracket
  px(ctx, 7, 0, 18, 4, O);
  px(ctx, 8, 1, 16, 2, '#6f7e9b');
  px(ctx, 14, 1, 4, 2, '#c3ccd8');
  // housing
  px(ctx, 2, 4, 28, 22, O);
  px(ctx, 3, 5, 26, 20, '#e9dcc0');
  px(ctx, 4, 5, 24, 4, '#fff7de');
  px(ctx, 3, 19, 26, 6, '#c2b08e');
  px(ctx, 25, 9, 3, 12, '#d3c2a0');
  px(ctx, 3, 23, 26, 2, '#8f7f66');
  // grille slats
  for (let i = 0; i < 4; i++) {
    px(ctx, 5, 10 + i * 3, 14, 2, '#3a3145');
    px(ctx, 5, 10 + i * 3 + 2, 14, 1, '#c9b48c');
  }
  if (cabOn) {
    px(ctx, 6, 11, 12, 9, `rgba(255,150,70,${(0.35 + 0.2 * Math.sin(t * 6)).toFixed(2)})`);
    for (let i = 0; i < 3; i++) px(ctx, 7 + i * 4, 12 + Math.round(Math.sin(t * 5 + i)), 2, 2, '#ffe08a');
  }
  // fan
  const fanX = 23, fanY = 15;
  circlePx(ctx, fanX, fanY, 5, O);
  circlePx(ctx, fanX, fanY, 4, cabOn && powered ? '#ffb45e' : '#6d6458');
  const fa = powered ? t * 12 : 0.6;
  for (let k = 0; k < 3; k++) {
    const aa = fa + (k * Math.PI * 2) / 3;
    px(ctx, fanX + Math.cos(aa) * 2.2 - 1, fanY + Math.sin(aa) * 2.2 - 1, 2, 2, cabOn && powered ? '#fff2d0' : '#9a8f7e');
  }
  // status LED
  circlePx(ctx, 9, 8, 2, powered ? '#7dff9a' : '#4a4458');
  px(ctx, 8, 7, 1, 1, powered ? '#e8fff0' : '#6d6458');
  // warm air waves below
  if (cabOn) {
    for (let i = 0; i < 3; i++) {
      const ph = (t * 1.8 + i * 0.33) % 1;
      const wx = 8 + i * 6;
      const wy = 28 + ph * 3;
      px(ctx, wx + Math.round(Math.sin(t * 6 + i) * 1), wy, 2, 2, `rgba(255,170,90,${(0.6 * (1 - ph * 0.6)).toFixed(2)})`);
    }
  }
  void cold;
}

function drawPump(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const on = m.powerRatio > 0.35;
  // housing
  px(ctx, 3, 6, 26, 23, O);
  px(ctx, 4, 7, 24, 21, '#34618c');
  px(ctx, 4, 7, 24, 5, '#5f95c4');
  px(ctx, 5, 8, 12, 1, '#a9d0ee');
  px(ctx, 4, 22, 24, 5, '#234468');
  px(ctx, 26, 12, 2, 10, '#2a527a');
  // top bolts
  bolt(ctx, 6, 9); bolt(ctx, 24, 9);
  // glass window with impeller
  const cx = 15, cy = 18;
  circlePx(ctx, cx, cy, 8, O);
  circlePx(ctx, cx, cy, 6, on ? '#7fd0f2' : '#33475c');
  ringPx(ctx, cx, cy, 6, on ? '#c7efff' : '#5a6e86');
  const a = on ? t * 14 : 0.4;
  for (let k = 0; k < 3; k++) {
    const aa = a + (k * Math.PI * 2) / 3;
    px(ctx, cx + Math.cos(aa) * 3 - 1, cy + Math.sin(aa) * 3 - 1, 3, 2, on ? '#ffffff' : '#8a9bb0');
  }
  circlePx(ctx, cx, cy, 2, O);
  circlePx(ctx, cx, cy, 1, '#c3ccd8');
  // highlight streak on glass
  px(ctx, cx - 4, cy - 4, 3, 1, 'rgba(255,255,255,0.75)');
  // pressure gauge top-left
  circlePx(ctx, 7, 13, 3, O);
  circlePx(ctx, 7, 13, 2, '#f6ecd6');
  px(ctx, 7, 12, 1, 2, '#d0564a');
  // LED
  circlePx(ctx, 25, 11, 2, on ? '#7dff9a' : '#3a4450');
  px(ctx, 24, 10, 1, 1, on ? '#e8fff0' : '#5a6e86');
}

function drawWaterTank(ctx: Ctx, world: WorldState, m: MachineInstance, t: number, cold: number): void {
  const ratio = m.tank ? clamp01(m.tank.kg / m.tank.capacityKg) : 0;
  // top hatch
  px(ctx, 20, 1, 14, 5, O);
  px(ctx, 21, 2, 12, 3, '#d9a441');
  px(ctx, 21, 2, 12, 1, '#ffe08a');
  // body silhouette (rounded ends)
  px(ctx, 3, 5, 58, 23, O);
  px(ctx, 2, 7, 60, 19, O);
  const bands: [number, string][] = [[6, '#f7fbff'], [10, '#e3eef5'], [18, '#d2e2ec'], [24, '#aec4d4'], [27, '#8ba3b6']];
  px(ctx, 4, 7, 56, 19, '#dfeaf2');
  for (const [by, col] of bands) {
    const h = by === 6 ? 2 : by === 27 ? 2 : 6;
    px(ctx, 4, by, 56, Math.min(h, 28 - by), col);
  }
  px(ctx, 3, 8, 2, 17, '#f7fbff');
  px(ctx, 59, 8, 2, 17, '#7f99ad');
  // steel straps
  for (const sx of [15, 31, 47]) {
    px(ctx, sx, 6, 4, 21, '#4a5872');
    px(ctx, sx, 6, 4, 1, '#c3ccd8');
    px(ctx, sx, 12, 4, 1, '#2b354c');
    px(ctx, sx, 22, 4, 1, '#2b354c');
    bolt(ctx, sx + 1, 14, '#5a6688');
    bolt(ctx, sx + 1, 19, '#5a6688');
  }
  // water drop emblem
  circlePx(ctx, 10, 15, 4, O);
  circlePx(ctx, 10, 15, 3, '#3f95a6');
  px(ctx, 10, 12, 2, 2, '#fff7de'); px(ctx, 9, 14, 4, 2, '#fff7de'); px(ctx, 10, 16, 2, 1, '#bfe0f0');
  // sight glass
  px(ctx, 53, 8, 6, 17, O);
  px(ctx, 54, 9, 4, 15, '#10202e');
  const fh = Math.round(15 * ratio);
  px(ctx, 54, 24 - fh, 4, fh, PAL.waterMid);
  px(ctx, 54, 24 - fh, 4, 1, PAL.waterHi);
  px(ctx, 54, 24 - fh, 1, fh, '#8fd8f6');
  // tiny bubbles
  for (let i = 0; i < 2; i++) {
    const bh = (t * 3 + i * 0.7) % 1;
    px(ctx, 55 + i, 23 - Math.floor(bh * Math.max(1, fh - 2)), 1, 1, 'rgba(230,250,255,0.8)');
  }
  for (let i = 0; i < 4; i++) px(ctx, 52, 10 + i * 4, 1, 1, '#f6ecd6');
  // outlet stub
  px(ctx, 60, 16, 3, 6, O);
  px(ctx, 61, 17, 2, 4, '#a9b6cb');
  px(ctx, 61, 17, 2, 1, '#e8eef8');
  // frost cap when freezing
  if (cold > 0.55) {
    px(ctx, 5, 6, 50, 1, 'rgba(236,246,255,0.85)');
    px(ctx, 8, 5, 16, 1, '#eaf4ff');
  }
}

function drawWasteTank(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const ratio = m.tank ? clamp01(m.tank.kg / m.tank.capacityKg) : 0;
  // cap
  px(ctx, 10, 1, 12, 5, O);
  px(ctx, 11, 2, 10, 3, '#59657f');
  px(ctx, 11, 2, 10, 1, '#a9b6cb');
  // body
  px(ctx, 4, 6, 24, 23, O);
  px(ctx, 5, 7, 22, 21, '#7c8a4f');
  px(ctx, 5, 7, 22, 5, '#a5b86a');
  px(ctx, 6, 8, 10, 1, '#c9da92');
  px(ctx, 5, 23, 22, 5, '#4f5a32');
  px(ctx, 24, 12, 3, 11, '#67753f');
  // ribs
  px(ctx, 5, 14, 22, 1, '#5d6939');
  px(ctx, 5, 21, 22, 1, '#5d6939');
  // hazard label
  px(ctx, 8, 10, 10, 9, O);
  px(ctx, 9, 11, 8, 7, '#f0d27a');
  px(ctx, 12, 11, 2, 2, O); px(ctx, 11, 13, 4, 2, O); px(ctx, 12, 15, 2, 2, O);
  // gauge
  px(ctx, 19, 11, 5, 14, O);
  px(ctx, 20, 12, 3, 12, '#2a1c2e');
  const fh = Math.round(12 * ratio);
  px(ctx, 20, 24 - fh, 3, fh, '#a9b86a');
  px(ctx, 20, 24 - fh, 3, 1, '#d6e698');
  void t;
}

function drawBreaker(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const br = m.breaker!;
  const fault = world.power.faults.some((f) => f.circuitId === (world.power.cellCircuit[m.powerPort] ?? -1));
  // panel frame
  px(ctx, 2, 2, 28, 28, O);
  px(ctx, 3, 3, 26, 26, '#59617c');
  px(ctx, 3, 3, 26, 3, '#8d97b4');
  px(ctx, 3, 26, 26, 3, '#363d55');
  px(ctx, 6, 6, 20, 20, '#20273d');
  px(ctx, 6, 6, 20, 1, '#12162a');
  px(ctx, 6, 6, 1, 20, '#12162a');
  // label plate
  px(ctx, 7, 7, 18, 6, '#f0e2c4');
  px(ctx, 7, 12, 18, 1, '#b89e76');
  textPx(ctx, 'K', 16, 10, '#2a1c2e', 7, 'center', 'rgba(0,0,0,0)');
  // socket
  px(ctx, 11, 15, 10, 10, '#0d1120');
  px(ctx, 12, 16, 8, 8, '#2a324c');
  // lever states
  if (br.closed && !br.tripped) {
    px(ctx, 9, 13, 14, 6, O);
    px(ctx, 10, 14, 12, 4, '#6fcf7a');
    px(ctx, 10, 14, 12, 1, '#c8f5c8');
    px(ctx, 12, 16, 8, 1, '#3f9a58');
  } else if (br.tripped) {
    const blink = Math.floor(t * 8) % 2 === 0;
    px(ctx, 9, 17, 14, 6, O);
    px(ctx, 10, 18, 12, 4, blink ? '#ff7a62' : '#c9483c');
    px(ctx, 10, 18, 12, 1, '#ffc0b0');
  } else {
    px(ctx, 9, 21, 14, 6, O);
    px(ctx, 10, 22, 12, 4, '#8a90a4');
    px(ctx, 10, 22, 12, 1, '#c8cedc');
  }
  // status lamp
  const lamp = fault ? (Math.floor(t * 10) % 2 === 0 ? '#ff6a5a' : '#8a2f2a') : br.closed && !br.tripped ? '#7dff9a' : br.tripped ? '#ff6a5a' : '#6b7388';
  circlePx(ctx, 23, 8, 2, O);
  circlePx(ctx, 23, 8, 1, lamp);
  // trip integrator bar
  if (br.closed && !br.tripped && br.tripIntegrator > 1) {
    const p = clamp01(br.tripIntegrator / (br.ratingKW * 1000 * br.tripTimeS));
    px(ctx, 7, 27, 18, 3, '#10121e');
    px(ctx, 8, 28, Math.round(16 * p), 1, '#ff9a3a');
  }
}

function drawJunctionBox(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const wet = (world.elements.conductiveL[m.x + m.y * 12] ?? 0) > 0.35;
  const fault = world.power.faults.some((f) => f.cell === m.x + m.y * 12);
  // conduit stubs
  px(ctx, 13, 2, 6, 9, O);
  px(ctx, 14, 3, 4, 8, '#8f9bb4');
  px(ctx, 14, 3, 1, 8, '#e8eef8');
  px(ctx, 13, 5, 6, 2, '#5c6a86');
  // box
  px(ctx, 5, 10, 22, 21, O);
  px(ctx, 6, 11, 20, 19, '#d8b13a');
  px(ctx, 6, 11, 20, 4, '#ffe08a');
  px(ctx, 6, 26, 20, 4, '#9a7a20');
  px(ctx, 24, 15, 2, 11, '#c09a2c');
  // hazard stripe band
  for (let i = 0; i < 10; i++) {
    px(ctx, 7 + i * 2, 11, 2, 4, i % 2 === 0 ? '#2a1c2e' : '#ffe08a');
  }
  // warning bolt icon
  const bx = 16, by = 21;
  polyPx(ctx, [[bx + 1, by - 6], [bx - 4, by + 1], [bx, by + 1], [bx - 2, by + 6], [bx + 5, by - 1], [bx + 1, by - 1], [bx + 4, by - 6]], O);
  polyPx(ctx, [[bx + 1, by - 4], [bx - 2, by], [bx + 1, by], [bx, by + 3], [bx + 3, by - 1], [bx, by - 1]], '#ffe066');
  // corner screws
  bolt(ctx, 8, 26); bolt(ctx, 22, 26);
  if (wet) {
    for (let i = 0; i < 2; i++) {
      const dy = Math.round(Math.sin(t * 7 + i * 2) * 1);
      px(ctx, 9 + i * 10, 28 + dy, 2, 2, '#8fd4f2');
    }
  }
  if (fault) {
    const fl = Math.floor(t * 26) % 2 === 0;
    px(ctx, 6, 11, 20, 19, fl ? 'rgba(200,246,255,0.55)' : 'rgba(255,255,255,0.18)');
  }
}

function drawLight(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const on = world.derived.lightsOn === true;
  // housing
  px(ctx, 4, 3, 24, 11, O);
  px(ctx, 5, 4, 22, 9, '#3f4a66');
  px(ctx, 5, 4, 22, 2, '#7f8ba8');
  px(ctx, 8, 1, 16, 3, O);
  px(ctx, 9, 1, 14, 2, '#6f7e9b');
  // lens
  px(ctx, 6, 7, 20, 4, on ? '#ffe08a' : '#6b6a78');
  if (on) {
    px(ctx, 7, 7, 18, 2, '#fff8dc');
    px(ctx, 9, 8, 12, 1, '#ffffff');
    px(ctx, 6, 11, 20, 1, 'rgba(255,210,120,0.7)');
  } else {
    px(ctx, 7, 8, 16, 1, '#8f8ea0');
  }
  // cage bars
  for (const bx of [10, 16, 22]) px(ctx, bx, 7, 2, 4, 'rgba(30,22,40,0.55)');
  // pull chain
  px(ctx, 8, 14, 1, 3, '#c3ccd8');
  px(ctx, 7, 17, 3, 2, '#e0a03c');
  void t;
}

function drawFaucet(ctx: Ctx, world: WorldState, m: MachineInstance, t: number): void {
  const powered = !!world.machines.find((mm) => mm && mm.kind === 'pump') && (world.machines.find((mm) => mm && mm.kind === 'pump')!.powerRatio > 0.35);
  // base cabinet
  px(ctx, 4, 24, 24, 7, O);
  px(ctx, 5, 25, 22, 5, '#5f6a86');
  px(ctx, 5, 25, 22, 2, '#98a3b8');
  px(ctx, 5, 29, 22, 1, '#333d55');
  // tap pipe
  px(ctx, 12, 10, 5, 15, O);
  px(ctx, 13, 11, 3, 13, '#d9a441');
  px(ctx, 13, 11, 1, 13, '#ffe08a');
  px(ctx, 14, 10, 11, 5, O);
  px(ctx, 15, 11, 9, 3, '#d9a441');
  px(ctx, 15, 11, 7, 1, '#ffe08a');
  px(ctx, 22, 14, 5, 5, O);
  px(ctx, 23, 14, 3, 4, '#b98632');
  px(ctx, 23, 14, 1, 4, '#e0b25a');
  // handle
  px(ctx, 8, 8, 8, 2, O);
  px(ctx, 9, 8, 6, 1, '#c3ccd8');
  px(ctx, 11, 5, 2, 7, O);
  px(ctx, 11, 5, 1, 6, '#e8eef8');
  // mug + drip
  px(ctx, 21, 24, 9, 7, O);
  px(ctx, 22, 25, 7, 5, '#f6ecd6');
  px(ctx, 22, 26, 7, 1, '#ffd27a');
  px(ctx, 29, 26, 2, 4, O);
  px(ctx, 29, 27, 1, 2, '#f6ecd6');
  if (powered) {
    const ph = (t * 2.2) % 1;
    px(ctx, 24, 17 + Math.round(ph * 6), 2, 2, '#8fd4f2');
  }
}

// ================================================================== CREW
const BLINK_PERIOD = 3.6;

export interface CrewDrawParams {
  id: number;
  ix: number;
  iy: number;
  facing: number;
  activity: string;
  staggerS: number;
  workAnimS: number;
  bodyTempC: number;
  taskKind: TaskKind | null;
  progress: number;
  hasProgressBar: boolean;
}

/** High-detail CC0 chibi walk sheet (4 frames, 64x64 cells, feet at y=60/58) + existing task bubble / progress bar overlay. */
export function drawCrewSheet(ctx: Ctx, sheet: CanvasImageSource, p: CrewDrawParams, t: number, phase: number): void {
  const { id, ix, iy } = p;
  const zhou = id !== 1;
  const f = p.facing >= 0 ? 1 : -1;
  const down = p.activity === 'down';
  if (down) {
    ellipsePx(ctx, ix, iy, 12, 3, 'rgba(8,6,16,0.38)');
    drawCrewDown(ctx, p, t, zhou);
    return;
  }
  const working = p.activity === 'working';
  const moving = p.activity === 'moving';
  const stagger = p.activity === 'stagger';
  // frame selection from distance walked (phase accumulates px / stride)
  let frame = 0;
  if (moving) frame = ((Math.floor(phase) % 4) + 4) % 4;
  else if (working) frame = Math.floor(t * 6 + id) % 2 === 0 ? 1 : 3;
  else frame = Math.floor(t * 0.9 + id * 0.6) % 4 === 0 && (t % 2.2) < 0.14 ? 1 : 0;
  if (stagger) frame = Math.floor(t * 12) % 2 === 0 ? 1 : 3;
  const wob = stagger ? Math.round(Math.sin(t * 34 + id) * 2) : 0;
  const bob = moving || working ? (frame % 2 === 0 ? 0 : 0) : 0;
  const cx = Math.round(ix + wob);
  const footY = zhou ? 58 : 60;
  const dy = Math.round(iy - footY + bob);
  // ground shadow
  ellipsePx(ctx, cx, iy, 13, 3.5, 'rgba(8,6,16,0.36)');
  ctx.save();
  ctx.translate(cx, 0);
  ctx.scale(f, 1);
  ctx.drawImage(sheet, frame * 64, 0, 64, 64, -19, dy, 64, 64);
  ctx.restore();
  // cold shiver
  if (!working && p.bodyTempC < 35.3) {
    const sh = Math.floor(t * 8 + id) % 2;
    px(ctx, cx + (f > 0 ? -16 : 15), iy - 52 + sh, 1, 3, '#bfe9ff');
    px(ctx, cx + (f > 0 ? -17 : 16), iy - 48 - sh, 1, 2, '#8fd4f2');
  }
  // stagger stars
  if (stagger) {
    for (let i = 0; i < 3; i++) {
      const a = t * 6 + (i * Math.PI * 2) / 3;
      const sx = cx + Math.round(Math.cos(a) * 12);
      const sy = iy - 64 + Math.round(Math.sin(a) * 3);
      px(ctx, sx, sy, 2, 2, '#ffe066');
      px(ctx, sx + (i % 2), sy + 2, 1, 1, '#ffd166');
    }
  }
  if (working) drawCrewBubble(ctx, cx, iy, p, t, false, 17);
}

export function drawCrewSprite(ctx: Ctx, p: CrewDrawParams, t: number): void {
  const { id, ix, iy, facing } = p;
  const zhou = id !== 1; // 1 = 阿禾 (mechanic girl), others = 老周 (veteran driver)
  const down = p.activity === 'down';
  // ground shadow
  ellipsePx(ctx, ix, iy, 9, 3, 'rgba(8,6,16,0.38)');

  if (down) {
    drawCrewDown(ctx, p, t, zhou);
    return;
  }

  const working = p.activity === 'working';
  const moving = p.activity === 'moving';
  const stagger = p.activity === 'stagger';
  // --- pose params
  let bob = 0;
  if (working) bob = Math.floor(t * 7 + id) % 2;
  else if (moving) bob = Math.floor(t * 9 + id) % 2;
  else bob = (t * 0.9 + id * 0.6) % 2.2 < 0.12 ? 1 : 0;
  let wobX = 0;
  if (stagger) wobX = Math.round(Math.sin(t * 36 + id) * 2);
  const ox = Math.round(ix + wobX);
  const by = iy;

  const ph = Math.floor(t * 9 + id * 1.3) % 4;
  const stride = moving ? [3, 0, -3, 0][ph] : 0;
  const liftA = moving && ph === 1 ? 1 : 0;
  const liftB = moving && ph === 3 ? 1 : 0;
  const f = facing >= 0 ? 1 : -1;

  const skin = PAL.skin, skinHi = PAL.skinHi, skinLo = PAL.skinLo;

  // ---------- legs (behind torso)
  const drawLeg = (dx: number, lift: number, back: boolean) => {
    const lx = ox + dx - 3;
    const top = by - 11 - lift;
    const col = back ? '#262b44' : PAL.pants;
    px(ctx, lx - 1, top, 8, 12 - lift, O);
    px(ctx, lx, top, 6, 7 - lift, back ? '#2a3050' : PAL.pants);
    px(ctx, lx, top, 2, 6 - lift, back ? '#333a5c' : PAL.pantsHi);
    px(ctx, lx + 4, top + 3, 2, 5 - lift, back ? '#1c2038' : '#232944');
    // boot
    const bootY = by - 4 - lift;
    px(ctx, lx - 1, bootY, 9, 5, O);
    const toe = f > 0 ? lx + 3 : lx - 2;
    px(ctx, lx, bootY, 7, 3, back ? '#4a2f22' : PAL.boots);
    px(ctx, lx, bootY, 7, 1, back ? '#6a4534' : PAL.bootsHi);
    px(ctx, toe, bootY + 1, 4, 2, back ? '#4a2f22' : PAL.boots);
    px(ctx, lx, by - 2, 7, 1, '#d9c9a8');
  };
  // back leg first
  drawLeg(-3 * f - stride * f, liftB, true);

  // ---------- back arm
  const armSwing = moving ? -stride * f : 0;
  const backArmX = ox - f * 9;
  const backArmTop = by - 23 + bob;
  if (!working) {
    px(ctx, backArmX - 2, backArmTop, 5, 10, O);
    px(ctx, backArmX - 1, backArmTop + 1, 3, 7, zhou ? PAL.parkaLo : PAL.jumpsuitLo);
    px(ctx, backArmX - 1 + Math.round(armSwing * 0.4), backArmTop + 8, 3, 3, skinLo);
  } else {
    px(ctx, backArmX - 2, backArmTop, 5, 7, O);
    px(ctx, backArmX - 1, backArmTop + 1, 3, 5, zhou ? PAL.parkaLo : PAL.jumpsuitLo);
  }

  // front leg
  drawLeg(3 * f + stride * f, liftA, false);

  // ---------- torso
  const ty = by - 25 + bob;
  // outline
  px(ctx, ox - 8, ty + 1, 16, 14, O);
  px(ctx, ox - 7, ty, 14, 16, O);
  px(ctx, ox - 9, ty + 3, 18, 10, O);
  if (!zhou) {
    // 阿禾：橙色工装连体服 + 米色内衬
    px(ctx, ox - 7, ty + 1, 14, 14, PAL.jumpsuit);
    px(ctx, ox - 7, ty + 1, 14, 3, PAL.jumpsuitHi);
    px(ctx, ox - 8, ty + 4, 3, 9, PAL.jumpsuitHi);
    px(ctx, ox + 4, ty + 4, 4, 11, PAL.jumpsuitLo);
    px(ctx, ox - 7, ty + 12, 14, 3, PAL.jumpsuitLo);
    // shirt collar V
    px(ctx, ox - 3, ty + 1, 6, 4, '#fff2d8');
    px(ctx, ox - 1, ty + 3, 2, 3, '#e6cfa8');
    // zipper
    px(ctx, ox + f * 1 - 1, ty + 5, 1, 7, '#8f4418');
    // chest pocket + name patch
    px(ctx, ox - 6, ty + 8, 4, 3, '#ffb265');
    px(ctx, ox - 5, ty + 9, 2, 1, '#fff2d8');
    px(ctx, ox + 2, ty + 9, 4, 3, '#c96a2a');
    // belt + buckle + tool pouch
    px(ctx, ox - 8, ty + 12, 16, 3, O);
    px(ctx, ox - 7, ty + 12, 14, 2, '#6b4a34');
    px(ctx, ox - 2, ty + 12, 4, 2, '#ffd166');
    px(ctx, ox - 2, ty + 12, 2, 1, '#fff2b8');
    px(ctx, ox + 5, ty + 12, 4, 4, O);
    px(ctx, ox + 6, ty + 13, 2, 2, '#e0a03c');
  } else {
    // 老周：青绿派克大衣 + 绒毛领 + 拉链
    px(ctx, ox - 7, ty + 1, 14, 14, PAL.parka);
    px(ctx, ox - 7, ty + 1, 14, 3, PAL.parkaHi);
    px(ctx, ox - 8, ty + 5, 3, 9, PAL.parkaHi);
    px(ctx, ox + 4, ty + 5, 4, 11, PAL.parkaLo);
    px(ctx, ox - 7, ty + 12, 14, 3, PAL.parkaLo);
    // fur collar
    px(ctx, ox - 8, ty - 1, 16, 5, O);
    px(ctx, ox - 7, ty, 14, 3, PAL.fur);
    px(ctx, ox - 6, ty, 4, 1, '#fffaf0');
    px(ctx, ox + 2, ty + 2, 4, 1, PAL.furLo);
    // zipper
    px(ctx, ox + (f > 0 ? 1 : -2), ty + 4, 2, 10, '#7a5c3a');
    px(ctx, ox + (f > 0 ? 1 : -2), ty + 4, 1, 10, '#d9b36a');
    // pockets
    px(ctx, ox - 6, ty + 9, 4, 4, '#1d566b');
    px(ctx, ox + 2, ty + 9, 4, 4, '#1d566b');
    // reflective strip
    px(ctx, ox - 7, ty + 13, 14, 1, '#f2e2a8');
  }

  // ---------- front arm (with tool while working)
  const shoulderX = ox + f * 8;
  const shoulderY = ty + 3;
  const swing = moving ? stride * f : 0;
  const armX = shoulderX - 2 + (working ? 0 : swing);
  const armY = shoulderY + (working ? 1 + (Math.floor(t * 8) % 2) : 0);
  if (working) {
    // arm reaching forward: draw sleeve + forearm + hand + tool
    const reach = 6 + (Math.floor(t * 8) % 2);
    px(ctx, shoulderX - 2, armY, 6, 6, O);
    px(ctx, shoulderX - 1, armY + 1, 4, 4, zhou ? PAL.parka : PAL.jumpsuit);
    px(ctx, shoulderX + f * 2, armY + 2, reach + 2, 5, O);
    px(ctx, shoulderX + f * 2 + (f > 0 ? 1 : -1), armY + 3, reach, 3, skin);
    px(ctx, shoulderX + f * 2 + (f > 0 ? 1 : -1), armY + 3, reach, 1, skinHi);
    const handX = shoulderX + f * (reach + 2);
    const handY = armY + 4;
    px(ctx, handX - 2, handY - 2, 5, 5, O);
    px(ctx, handX - 1, handY - 1, 3, 3, skin);
    drawTool(ctx, p.taskKind, handX + f * 4, handY - 1, f, t);
  } else {
    px(ctx, armX - 1, armY, 6, 11, O);
    px(ctx, armX, armY + 1, 4, 6, zhou ? PAL.parka : PAL.jumpsuit);
    px(ctx, armX, armY + 2, 1, 5, zhou ? PAL.parkaHi : PAL.jumpsuitHi);
    px(ctx, armX + (stagger ? Math.round(Math.sin(t * 30)) * 2 : 0), armY + 6, 4, 2, zhou ? PAL.parkaLo : PAL.jumpsuitLo);
    px(ctx, armX, armY + 8, 4, 4, O);
    px(ctx, armX + 1, armY + 8, 2 + (stagger ? 1 : 0), 3, skin);
    px(ctx, armX + 1, armY + 8, 2, 1, skinHi);
  }

  // ---------- head (big chibi head, ~18×15)
  const hy = by - 40 + bob;
  // neck
  px(ctx, ox - 3, hy + 13, 6, 3, O);
  px(ctx, ox - 2, hy + 13, 4, 2, skinLo);
  // head silhouette
  px(ctx, ox - 7, hy, 14, 1, O);
  px(ctx, ox - 9, hy + 1, 18, 1, O);
  px(ctx, ox - 9, hy + 2, 18, 11, O);
  px(ctx, ox - 8, hy + 13, 16, 1, O);
  // skin fill
  px(ctx, ox - 8, hy + 1, 16, 1, skin);
  px(ctx, ox - 8, hy + 2, 16, 4, skin);
  px(ctx, ox - 8, hy + 6, 16, 7, skin);
  px(ctx, ox - 7, hy + 13, 14, 0, skin);
  // forehead highlight & side shading
  px(ctx, ox - 5 + f, hy + 2, 6, 2, skinHi);
  px(ctx, ox + (f > 0 ? 5 : -8), hy + 7, 3, 6, skinLo);
  px(ctx, ox - 7, hy + 12, 12, 1, skinLo);
  // ears
  px(ctx, ox - (f > 0 ? 10 : -9), hy + 7, 2, 4, O);
  px(ctx, ox - (f > 0 ? 9.5 : -8.5), hy + 8, 1, 2, skinLo);
  // blush
  px(ctx, ox - (f > 0 ? 8 : -7), hy + 9, 3, 1, 'rgba(255,140,124,0.75)');
  px(ctx, ox + (f > 0 ? 6 : -8), hy + 9, 2, 1, 'rgba(255,140,124,0.6)');

  // eyes (blink / stagger / normal)
  const blink = ((t + id * 0.9) % BLINK_PERIOD) < 0.14 && !working && !stagger;
  const eyeShift = f > 0 ? 1 : -1;
  const eyeXs = [ox - 5 + eyeShift, ox + 2 + eyeShift]; // back eye, front eye
  const ey = hy + 6;
  if (stagger) {
    // dizzy > < style
    px(ctx, eyeXs[0] - 1, ey, 3, 1, O); px(ctx, eyeXs[0], ey + 1, 1, 1, O); px(ctx, eyeXs[0] + 2, ey + 2, 1, 1, O); px(ctx, eyeXs[0], ey + 3, 1, 1, O); px(ctx, eyeXs[0] - 1, ey + 3, 3, 1, O);
    px(ctx, eyeXs[1] - 1, ey, 3, 1, O); px(ctx, eyeXs[1], ey + 2, 1, 1, O); px(ctx, eyeXs[1] - 1, ey + 3, 3, 1, O);
  } else if (blink) {
    px(ctx, eyeXs[0], ey + 2, 3, 1, O);
    px(ctx, eyeXs[1], ey + 2, 4, 1, O);
  } else {
    for (let e = 0; e < 2; e++) {
      const ex = eyeXs[e];
      const ew = e === 1 ? 4 : 3;
      px(ctx, ex - 1, ey - 1, ew + 2, 6, e === 1 ? O : 'rgba(40,26,44,0)');
      px(ctx, ex, ey, ew, 4, '#2a1c2e');
      px(ctx, ex, ey, 1, 1, '#fffdf4');
      px(ctx, ex + 1, ey + 2, 1, 2, zhou ? '#3a2a3a' : '#2f5f6a');
      px(ctx, ex + (e === 1 ? ew - 1 : ew - 1), ey + 3, 1, 1, '#7fd0e0');
    }
    // eyebrows
    px(ctx, eyeXs[0] - 0, ey - 3, 4, 1, zhou ? PAL.hairB : PAL.hairALo);
    px(ctx, eyeXs[1] + 0, ey - 3, 4, 1, zhou ? PAL.hairB : PAL.hairALo);
  }
  // mouth / nose
  if (!zhou) {
    px(ctx, ox + eyeShift * 1, hy + 11, 2, 1, '#b85a4e');
    px(ctx, ox + eyeShift * 1 - 1, hy + 10, 1, 1, '#b85a4e');
    px(ctx, ox + eyeShift * 1 + 2, hy + 10, 1, 1, '#b85a4e');
  } else {
    // beard + moustache
    px(ctx, ox - 8, hy + 10, 16, 4, PAL.hairB);
    px(ctx, ox - 7, hy + 10, 14, 2, PAL.hairBHi);
    px(ctx, ox - 6, hy + 13, 12, 1, PAL.hairBLo);
    px(ctx, ox - 5, hy + 11, 4, 1, PAL.hairBLo);
    // moustache
    px(ctx, ox - 5 + eyeShift, hy + 9, 10, 2, PAL.hairBHi);
    px(ctx, ox - 6 + eyeShift, hy + 10, 12, 1, PAL.hairB);
    px(ctx, ox - 1 + eyeShift, hy + 10, 3, 1, '#8a5a52');
  }

  // ---------- hair / headgear
  if (!zhou) {
    // 阿禾：栗色双丸子头 + 额前护目镜
    // hair cap
    px(ctx, ox - 9, hy, 18, 4, O);
    px(ctx, ox - 9, hy + 1, 18, 4, PAL.hairA);
    px(ctx, ox - 8, hy + 1, 12, 2, PAL.hairAHi);
    px(ctx, ox - 7, hy + 1, 6, 1, '#d07a4e');
    px(ctx, ox - 9, hy + 5, 3, 8, PAL.hairA);
    px(ctx, ox - 9, hy + 7, 2, 6, PAL.hairALo);
    // side bangs
    const bx = f > 0 ? ox + 5 : ox - 9;
    px(ctx, bx, hy + 3, 4, 4, PAL.hairA);
    px(ctx, bx + 1, hy + 3, 2, 2, PAL.hairAHi);
    px(ctx, ox - 9 + (f > 0 ? 0 : 8), hy + 3, 8, 2, PAL.hairA);
    px(ctx, ox - 7 + (f > 0 ? 0 : -2), hy + 4, 5, 2, PAL.hairA);
    // back hair mass + twin buns
    const back = ox - f * 8;
    circlePx(ctx, back, hy + 3, 5, O);
    circlePx(ctx, back, hy + 3, 4, PAL.hairA);
    px(ctx, back - 2, hy + 1, 3, 2, PAL.hairAHi);
    px(ctx, back - 1, hy + 6, 2, 2, PAL.hairALo);
    circlePx(ctx, back - f * 3, hy - 2, 5, O);
    circlePx(ctx, back - f * 3, hy - 2, 4, PAL.hairA);
    px(ctx, back - f * 3 - 2, hy - 4, 3, 2, PAL.hairAHi);
    px(ctx, back - f * 3 + 1, hy, 2, 1, PAL.hairALo);
    // hair tie band
    px(ctx, back - 1, hy + 4, 3, 1, '#ffd166');
    // goggles on forehead (strap + lenses)
    px(ctx, ox - 9, hy + 1, 18, 2, '#3a2a34');
    circlePx(ctx, ox + f * 2, hy + 1, 4, O);
    circlePx(ctx, ox + f * 2, hy + 1, 3, '#d9a441');
    circlePx(ctx, ox + f * 2, hy + 1, 2, '#8fe0e6');
    px(ctx, ox + f * 2 - 1, hy - 1, 1, 1, '#ffffff');
    circlePx(ctx, ox + f * 8 - f, hy + 1, 3, O);
    circlePx(ctx, ox + f * 8 - f, hy + 1, 2, '#d9a441');
    circlePx(ctx, ox + f * 8 - f, hy + 1, 1, '#8fe0e6');
  } else {
    // 老周：青绿毛线帽 + 灰白鬓角 + 圆框眼镜
    // beanie
    px(ctx, ox - 9, hy - 2, 18, 5, O);
    px(ctx, ox - 8, hy - 2, 16, 1, O);
    px(ctx, ox - 8, hy - 1, 16, 5, '#3d93a8');
    px(ctx, ox - 7, hy - 1, 10, 2, '#6cc0d2');
    px(ctx, ox - 8, hy + 2, 16, 3, '#2f7f95');
    px(ctx, ox - 8, hy + 2, 16, 1, '#57aec2');
    // knit ribs
    for (let i = 0; i < 5; i++) px(ctx, ox - 6 + i * 3, hy - 1, 1, 2, '#2b768b');
    px(ctx, ox - 1, hy - 4, 3, 3, O);
    px(ctx, ox, hy - 4, 1, 2, '#8fd4e2');
    // side hair tufts
    px(ctx, ox - 10, hy + 5, 3, 6, PAL.hairB);
    px(ctx, ox - 10, hy + 5, 1, 5, PAL.hairBHi);
    px(ctx, ox + 8, hy + 5, 2, 5, PAL.hairBLo);
    // round glasses
    for (const ex of eyeXs) {
      const gx = ex + (ex === eyeXs[1] ? 2 : 1);
      const gy = ey + 2;
      px(ctx, gx - 3, gy - 3, 7, 1, '#f0e6c8');
      px(ctx, gx - 3, gy + 3, 7, 1, '#f0e6c8');
      px(ctx, gx - 3, gy - 3, 1, 7, '#f0e6c8');
      px(ctx, gx + 3, gy - 3, 1, 7, '#f0e6c8');
      px(ctx, gx - 2, gy - 2, 1, 1, '#bfe9ff');
    }
    px(ctx, eyeXs[0] + 4, ey + 1, 3, 1, '#f0e6c8');
  }

  // ---------- cold shiver hint / sweat / stagger stars
  if (!working && p.bodyTempC < 35.3) {
    const sh = Math.floor(t * 8 + id) % 2;
    px(ctx, ox + (f > 0 ? -13 : 11), hy + 2 + sh, 1, 3, '#bfe9ff');
    px(ctx, ox + (f > 0 ? -14 : 12), hy + 6 - sh, 1, 2, '#8fd4f2');
  }
  if (stagger) {
    for (let i = 0; i < 3; i++) {
      const a = t * 6 + (i * Math.PI * 2) / 3;
      const sx = ox + Math.round(Math.cos(a) * 9);
      const sy = hy - 6 + Math.round(Math.sin(a) * 3);
      px(ctx, sx, sy, 2, 2, '#ffe066');
      px(ctx, sx + (i % 2), sy + 2, 1, 1, '#ffd166');
    }
  }

  // ---------- task bubble
  if (working) {
    drawCrewBubble(ctx, ox, by, p, t, false);
  }
}

function drawTool(ctx: Ctx, kind: TaskKind | null, x: number, y: number, f: number, t: number): void {
  const O = PAL.outline;
  switch (kind) {
    case 'extinguishFire': {
      // small red extinguisher body + puff
      px(ctx, x - 4, y - 2, 8, 10, O);
      px(ctx, x - 3, y - 1, 6, 8, '#d8483a');
      px(ctx, x - 3, y - 1, 2, 6, '#ff8a72');
      px(ctx, x - 1, y - 4, 3, 3, O);
      px(ctx, x, y - 4, 1, 2, '#c3ccd8');
      const ph = (t * 5) % 1;
      px(ctx, x + f * (4 + Math.round(ph * 3)), y + 2 - Math.round(ph * 3), 2, 2, `rgba(220,240,255,${(0.85 * (1 - ph)).toFixed(2)})`);
      break;
    }
    case 'patchPipe':
    case 'shutValve': {
      // wrench
      px(ctx, x - 1, y - 2, 3, 10, O);
      px(ctx, x, y - 1, 1, 8, '#dfe6f2');
      px(ctx, x - 3, y - 5, 7, 5, O);
      px(ctx, x - 2, y - 4, 5, 3, '#c3ccd8');
      px(ctx, x - 1, y - 4, 2, 2, '#59657f');
      break;
    }
    case 'tripBreaker':
    case 'resetBreaker': {
      px(ctx, x - 2, y - 4, 6, 6, O);
      px(ctx, x - 1, y - 3, 4, 4, '#ffe066');
      px(ctx, x + 1, y - 5, 2, 2, '#ffd94a');
      break;
    }
    case 'dryCell': {
      // mop
      px(ctx, x - f * 2, y - 2, 2, 11, O);
      px(ctx, x - f * 2, y - 2, 1, 10, '#c9a070');
      px(ctx, x - f * 2 - 3 + (f > 0 ? 3 : -3), y + 8, 9, 4, O);
      px(ctx, x - f * 2 - 2 + (f > 0 ? 3 : -3), y + 9, 7, 2, '#f0e6cf');
      break;
    }
    case 'eat': {
      px(ctx, x - 3, y - 1, 7, 5, O);
      px(ctx, x - 2, y, 5, 3, '#f6ecd6');
      px(ctx, x + 2, y - 3, 1, 5, '#c9b48c');
      break;
    }
    case 'warmUp': {
      px(ctx, x - 2, y - 2, 4, 4, '#ffb45e');
      break;
    }
    default: {
      px(ctx, x - 1, y - 1, 3, 6, O);
      px(ctx, x, y, 1, 4, '#dfe6f2');
    }
  }
}

function drawCrewBubble(ctx: Ctx, ox: number, iy: number, p: CrewDrawParams, t: number, isStagger: boolean, lift = 0): void {
  const kind = p.taskKind ?? 'idle';
  void isStagger;
  const bounce = Math.round(Math.sin(t * 3 + p.id) * 1);
  const bx = ox - 11;
  const by = iy - 63 - lift + bounce;
  // speech bubble with tail
  px(ctx, bx + 2, by, 20, 18, O);
  px(ctx, bx, by + 2, 24, 14, O);
  px(ctx, bx + 2, by + 16, 4, 3, O);
  px(ctx, bx + 2, by + 1, 20, 16, '#fff6e0');
  px(ctx, bx + 1, by + 3, 22, 12, '#fff6e0');
  px(ctx, bx + 2, by + 1, 20, 2, '#ffffff');
  px(ctx, bx + 1, by + 13, 22, 2, '#e9d8b3');
  px(ctx, bx + 3, by + 17, 2, 1, '#fff6e0');
  // glyph
  const gx = ox, gy = by + 8;
  switch (kind) {
    case 'extinguishFire':
      px(ctx, gx - 2, gy - 5, 4, 3, '#ff8a3a'); px(ctx, gx - 4, gy - 2, 8, 4, '#ff8a3a'); px(ctx, gx - 3, gy + 2, 6, 2, '#e64a2e'); px(ctx, gx - 1, gy - 1, 2, 4, '#ffe08a'); px(ctx, gx, gy - 6, 2, 2, '#ffcf5a');
      break;
    case 'shutValve':
      ringPx(ctx, gx, gy, 4, '#2a1c2e', 2); ringPx(ctx, gx, gy, 3, '#3f95a6'); px(ctx, gx - 1, gy - 6, 2, 12, '#2a1c2e'); px(ctx, gx - 6, gy - 1, 12, 2, '#2a1c2e');
      break;
    case 'patchPipe':
      px(ctx, gx - 5, gy - 2, 4, 4, '#3f95a6'); px(ctx, gx + 1, gy - 2, 4, 4, '#3f95a6'); px(ctx, gx - 2, gy - 3, 4, 6, '#f0e6cf'); px(ctx, gx - 2, gy - 3, 4, 1, '#c9b48c');
      break;
    case 'tripBreaker':
    case 'resetBreaker':
      polyPx(ctx, [[gx + 1, gy - 6], [gx - 3, gy], [gx, gy], [gx - 1, gy + 6], [gx + 4, gy - 1], [gx + 1, gy - 1], [gx + 3, gy - 6]], '#e0a03c');
      px(ctx, gx + 1, gy - 4, 1, 4, '#ffe066'); px(ctx, gx - 1, gy + 1, 2, 3, '#ffe066');
      break;
    case 'dryCell':
      px(ctx, gx - 5, gy, 10, 4, '#5a8ea8'); px(ctx, gx - 4, gy - 1, 8, 2, '#bfe9ff'); px(ctx, gx + 2, gy - 5, 2, 5, '#c9a070');
      break;
    case 'eat':
      px(ctx, gx - 5, gy - 2, 10, 5, '#e0a03c'); px(ctx, gx - 4, gy - 3, 8, 2, '#fff6e0'); px(ctx, gx + 1, gy - 2, 2, 2, '#d0564a');
      break;
    case 'warmUp':
      circlePx(ctx, gx, gy, 4, '#ffb45e'); circlePx(ctx, gx, gy, 2, '#ffe08a');
      for (let i = 0; i < 4; i++) px(ctx, gx + [-6, 5, 0, 0][i], gy + [0, 0, -7, 6][i], 2, 2, '#ffb45e');
      break;
    default:
      px(ctx, gx - 3, gy - 1, 6, 2, '#8a8272');
  }
  // progress bar
  if (p.hasProgressBar) {
    px(ctx, bx - 1, by + 20, 26, 4, O);
    px(ctx, bx, by + 21, 24, 2, '#2a2338');
    px(ctx, bx, by + 21, Math.round(24 * clamp01(p.progress)), 2, '#7fdc8a');
    px(ctx, bx, by + 21, Math.round(24 * clamp01(p.progress)), 1, '#d6ffd8');
  }
}

function drawCrewDown(ctx: Ctx, p: CrewDrawParams, t: number, zhou: boolean): void {
  const ox = Math.round(p.ix);
  const by = p.iy;
  // lying body
  px(ctx, ox - 12, by - 10, 26, 10, O);
  px(ctx, ox - 11, by - 9, 12, 7, zhou ? PAL.parka : PAL.jumpsuit);
  px(ctx, ox - 10, by - 9, 8, 2, zhou ? PAL.parkaHi : PAL.jumpsuitHi);
  circlePx(ctx, ox + 9, by - 8, 6, O);
  circlePx(ctx, ox + 9, by - 8, 5, PAL.skin);
  px(ctx, ox + 5, by - 12, 8, 3, zhou ? '#3d93a8' : PAL.hairA);
  // x_x eyes
  px(ctx, ox + 7, by - 9, 1, 1, O); px(ctx, ox + 9, by - 7, 1, 1, O); px(ctx, ox + 9, by - 9, 1, 1, O); px(ctx, ox + 7, by - 7, 1, 1, O);
  // dizzy stars
  for (let i = 0; i < 3; i++) {
    const a = t * 4 + (i * Math.PI * 2) / 3;
    px(ctx, ox + Math.round(Math.cos(a) * 8), by - 19 + Math.round(Math.sin(a) * 2), 2, 2, '#ffe066');
  }
}

// ================================================================== BALLAST DRUM (100 kg ballast barrel)
export function drawDrum(ctx: Ctx, cx: number, cy: number, selected: boolean, parked: boolean, t: number): void {
  const O = PAL.outline;
  // shadow
  ellipsePx(ctx, cx + 16, cy + 29, 13, 3, 'rgba(8,6,16,0.4)');
  // body
  px(ctx, cx + 5, cy + 8, 22, 22, O);
  px(ctx, cx + 4, cy + 11, 24, 16, O);
  px(ctx, cx + 6, cy + 9, 20, 20, '#6d8a5a');
  px(ctx, cx + 5, cy + 12, 22, 14, '#6d8a5a');
  // highlights & shade
  px(ctx, cx + 6, cy + 9, 20, 3, '#9dbb84');
  px(ctx, cx + 6, cy + 10, 12, 1, '#c8e0a8');
  px(ctx, cx + 5, cy + 12, 4, 14, '#86a56d');
  px(ctx, cx + 22, cy + 10, 4, 19, '#46613d');
  px(ctx, cx + 6, cy + 25, 20, 4, '#3f5838');
  // top lid
  ellipsePx(ctx, cx + 16, cy + 9, 10, 4, O);
  ellipsePx(ctx, cx + 16, cy + 9, 9, 3, '#8faa78');
  ellipsePx(ctx, cx + 15, cy + 8, 6, 2, '#b9d49c');
  ellipsePx(ctx, cx + 16, cy + 9, 5, 1, '#5f7a50');
  // cap
  px(ctx, cx + 13, cy + 5, 6, 4, O);
  px(ctx, cx + 14, cy + 6, 4, 2, '#e0a03c');
  px(ctx, cx + 14, cy + 6, 2, 1, '#ffe08a');
  // metal ribs
  px(ctx, cx + 5, cy + 15, 22, 2, O);
  px(ctx, cx + 6, cy + 15, 20, 1, '#4f6a44');
  px(ctx, cx + 6, cy + 16, 20, 1, '#a5c488');
  px(ctx, cx + 5, cy + 22, 22, 2, O);
  px(ctx, cx + 6, cy + 22, 20, 1, '#4f6a44');
  px(ctx, cx + 6, cy + 23, 20, 1, '#a5c488');
  // hazard / weight label
  px(ctx, cx + 10, cy + 18, 12, 3, '#f0e2c4');
  px(ctx, cx + 11, cy + 18, 2, 2, '#d0564a');
  px(ctx, cx + 14, cy + 18, 7, 1, '#8a7a66');
  px(ctx, cx + 14, cy + 20, 5, 1, '#8a7a66');
  // handles / side lugs
  px(ctx, cx + 3, cy + 12, 3, 5, O);
  px(ctx, cx + 26, cy + 15, 3, 5, O);
  px(ctx, cx + 26, cy + 16, 2, 3, '#8faa78');

  if (selected) {
    const pulse = Math.floor(t * 6) % 2 === 0;
    ctx.strokeStyle = pulse ? '#fff2b8' : '#ffb45e';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx + 1, cy + 3, 30, 28);
    const bob = Math.round(Math.sin(t * 6) * 2);
    polyPx(ctx, [[cx + 16, cy - 2 + bob], [cx + 11, cy - 9 + bob], [cx + 21, cy - 9 + bob]], '#ffe08a');
    polyPx(ctx, [[cx + 16, cy - 3 + bob], [cx + 13, cy - 8 + bob], [cx + 19, cy - 8 + bob]], '#fff8e0');
  } else if (parked) {
    const a = 0.35 + 0.3 * Math.sin(t * 4);
    ctx.strokeStyle = `rgba(255,214,130,${a.toFixed(2)})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(cx + 3.5, cy + 6.5, 25, 23);
    ctx.setLineDash([]);
  }
}
