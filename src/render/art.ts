// Art foundations (Dave-the-Diver-inspired rich pixel look): palette, crisp pixel primitives,
// cached cabin interior background sprite & cached RV shell sprite. Everything here is pure presentation.
export type Ctx = CanvasRenderingContext2D;
export type RGB = [number, number, number];

export const rgb = (c: RGB, a = 1): string => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mixHex = (a: string, b: string, t: number): string => {
  const pa = hexToRgb(a);
  const pb = hexToRgb(b);
  return rgb(mix(pa, pb, t));
};
export function hexToRgb(h: string): RGB {
  const s = h.replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

// ------------------------------------------------------------------ palette (warm sunset / cozy cabin / cool night)
export const PAL = {
  outline: '#281a2c',
  outlineSoft: '#3a2840',
  outlineDeep: '#1a1122',
  // RV shell
  cream: '#f2e3c2',
  creamHi: '#fff7de',
  creamMid: '#e9d8b3',
  creamLo: '#d2bb92',
  creamSh: '#b0956d',
  teal: '#3f95a6',
  tealHi: '#7ccfda',
  tealLo: '#27606f',
  tealDeep: '#1b4451',
  orange: '#ea8138',
  orangeHi: '#ffb062',
  orangeLo: '#a8501f',
  // wood / cabin
  wood: '#8a5638',
  woodHi: '#c08856',
  woodLo: '#573320',
  woodDeep: '#37201a',
  wall: '#3b3047',
  wallHi: '#55466a',
  wallLo: '#281f37',
  // metals
  metalHi: '#e8eef8',
  metal: '#a9b6cb',
  metalMid: '#6f7e9b',
  metalLo: '#3f4a66',
  metalDeep: '#262d44',
  // nature / sky
  sunGold: '#ffd88a',
  skyDuskTop: [42, 34, 92] as RGB,
  skyDuskMid: [126, 62, 118] as RGB,
  skyDuskLow: [232, 112, 108] as RGB,
  skyDuskHorizon: [255, 182, 108] as RGB,
  skyNightTop: [8, 12, 34] as RGB,
  skyNightMid: [15, 24, 58] as RGB,
  skyNightLow: [25, 40, 84] as RGB,
  skyNightHorizon: [42, 64, 108] as RGB,
  // crew
  skin: '#ffd6ac',
  skinHi: '#ffe9cf',
  skinLo: '#e0a078',
  blush: '#ff9c8a',
  hairA: '#6d362a',
  hairAHi: '#a85638',
  hairALo: '#43201c',
  hairB: '#cfc9bf',
  hairBHi: '#f2eee6',
  hairBLo: '#938c83',
  jumpsuit: '#ef8a3c',
  jumpsuitHi: '#ffb265',
  jumpsuitLo: '#b65a24',
  parka: '#31859b',
  parkaHi: '#59b3c7',
  parkaLo: '#1d566b',
  fur: '#f3e7cd',
  furLo: '#c9b797',
  pants: '#2f3550',
  pantsHi: '#454d70',
  boots: '#5b3a2a',
  bootsHi: '#8a5c42',
  // fx
  waterHi: '#d6f6ff',
  waterMid: '#64c4ef',
  waterLo: '#2f86c9',
  waterDeep: '#1d5490',
  fireWhite: '#fff2b8',
  fireCore: '#ffd166',
  fireMid: '#ff8a3a',
  fireOuter: '#e64a2e',
  fireDeep: '#9c2a22',
  smoke: '#5d5568',
  smokeHi: '#8d8498',
} as const;

// ------------------------------------------------------------------ crisp pixel primitives
export function px(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** Crisp scanline-filled polygon (no anti-aliasing). */
export function polyPx(ctx: Ctx, pts: [number, number][], color: string): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  ctx.fillStyle = color;
  const y0 = Math.floor(minY);
  const y1 = Math.ceil(maxY);
  for (let y = y0; y < y1; y++) {
    const yc = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (a[1] === b[1]) continue;
      const t = (yc - a[1]) / (b[1] - a[1]);
      if (t >= 0 && t < 1) xs.push(a[0] + (b[0] - a[0]) * t);
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xa = Math.round(xs[i]);
      const xb = Math.round(xs[i + 1]);
      if (xb > xa) ctx.fillRect(xa, y, xb - xa, 1);
    }
  }
}

export function ellipsePx(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, color: string): void {
  cx = Math.round(cx);
  cy = Math.round(cy);
  ctx.fillStyle = color;
  for (let dy = -ry; dy <= ry; dy++) {
    const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy / ry) ** 2)));
    ctx.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
  }
}
export function circlePx(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  ellipsePx(ctx, cx, cy, r, r, color);
}
export function ringPx(ctx: Ctx, cx: number, cy: number, r: number, color: string, thick = 1): void {
  cx = Math.round(cx);
  cy = Math.round(cy);
  ctx.fillStyle = color;
  const ro = r;
  const ri = Math.max(0, r - thick);
  for (let dy = -ro; dy <= ro; dy++) {
    const wo = Math.round(ro * Math.sqrt(Math.max(0, 1 - (dy / ro) ** 2)));
    const wi = Math.abs(dy) <= ri ? Math.round(ri * Math.sqrt(Math.max(0, 1 - (dy / ri) ** 2))) : -1;
    if (wi < 0) {
      ctx.fillRect(cx - wo, cy + dy, wo * 2 + 1, 1);
    } else {
      ctx.fillRect(cx - wo, cy + dy, wo - wi, 1);
      ctx.fillRect(cx + wi + 1, cy + dy, wo - wi, 1);
    }
  }
}

/** Bresenham thick pixel line. */
export function linePx(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, thick = 1): void {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  const o = Math.floor((thick - 1) / 2);
  ctx.fillStyle = color;
  let guard = 0;
  for (;;) {
    ctx.fillRect(x0 - o, y0 - o, thick, thick);
    if ((x0 === x1 && y0 === y1) || guard++ > 2000) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/** Thick axis-aligned or arbitrary pipe segment with outline + base + highlight (pixel-crisp). */
export function pipePx(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, base: string, hi: string, outline = PAL.outline, w = 7): void {
  const t = Math.max(2, w - 4);
  if (y0 === y1) {
    const xa = Math.min(x0, x1);
    const xb = Math.max(x0, x1);
    px(ctx, xa - 1, y0 - (w - 1) / 2, xb - xa + 3, w, outline);
    px(ctx, xa, y0 - (t - 1) / 2, xb - xa + 1, t + 1, base);
    px(ctx, xa + 1, y0 - (t - 1) / 2, Math.max(0, xb - xa - 1), 1, hi);
  } else if (x0 === x1) {
    const ya = Math.min(y0, y1);
    const yb = Math.max(y0, y1);
    px(ctx, x0 - (w - 1) / 2, ya - 1, w, yb - ya + 3, outline);
    px(ctx, x0 - (t - 1) / 2, ya, t + 1, yb - ya + 1, base);
    px(ctx, x0 - (t - 1) / 2 + 1, ya + 1, 1, Math.max(0, yb - ya - 1), hi);
  } else {
    linePx(ctx, x0, y0, x1, y1, outline, w);
    linePx(ctx, x0, y0, x1, y1, base, Math.max(2, w - 3));
  }
}

/** Pixel text with dark outline (4-way + drop) so it reads on any background. */
export function textPx(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  color: string,
  size = 8,
  align: CanvasTextAlign = 'center',
  outline: string = 'rgba(18,10,26,0.92)',
  weight = 'bold',
): void {
  ctx.font = `${weight} ${size}px "Courier New", ui-monospace, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = outline;
  ctx.fillText(text, rx - 1, ry);
  ctx.fillText(text, rx + 1, ry);
  ctx.fillText(text, rx, ry - 1);
  ctx.fillText(text, rx, ry + 1);
  ctx.fillText(text, rx + 1, ry + 1);
  ctx.fillStyle = color;
  ctx.fillText(text, rx, ry);
}

/** Soft radial additive glow helper. */
export function glow(ctx: Ctx, x: number, y: number, r: number, color: string): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(0.55, color.replace(/[\d.]+\)$/, (m) => `${(parseFloat(m) * 0.35).toFixed(3)})`));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; g: Ctx } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  return { c, g };
}

// ================================================================== CABIN BACKGROUND (384×128, cached once)
export const CABIN_W = 384;
export const CABIN_H = 128;

export function buildCabinBackground(): HTMLCanvasElement {
  const { c, g } = makeCanvas(CABIN_W, CABIN_H);

  // --- base wall: warm plum-indigo wood paneling
  px(g, 0, 0, 384, 128, '#3a2f45');
  // plank vertical shading & grooves every 24px
  for (let x = 0; x < 384; x += 24) {
    px(g, x, 10, 24, 90, (x / 24) % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)');
    px(g, x, 10, 1, 90, '#281f37');
    px(g, x + 1, 10, 1, 90, '#4b3d5c');
  }
  // subtle wood grain / knots
  const grain: [number, number, number][] = [[18, 28, 5], [54, 74, 4], [103, 22, 5], [150, 56, 4], [184, 86, 5], [216, 30, 4], [266, 70, 5], [300, 20, 4], [344, 84, 5], [368, 40, 4]];
  for (const [gx, gy, gw] of grain) {
    px(g, gx, gy, gw, 1, 'rgba(20,14,30,0.30)');
    px(g, gx + 1, gy + 2, gw - 2, 1, 'rgba(20,14,30,0.18)');
  }
  // --- ceiling beam
  px(g, 384, 0, -384, 10, '#241b33')
  px(g, 0, 0, 384, 2, '#3a2d49');
  px(g, 0, 9, 384, 1, '#5f4b63');
  px(g, 0, 10, 384, 1, '#1c1528');
  for (let x = 10; x < 384; x += 22) px(g, x, 4, 2, 2, '#4c3c5a');

  // --- bunting flags (handmade festival touch) from ceiling
  const flagXs = [104, 128, 152, 176, 200, 224, 248, 272, 296];
  // string
  for (let x = 92; x <= 308; x++) {
    const t = (x - 92) / 216;
    const y = 11 + Math.round(Math.sin(t * Math.PI) * 4);
    px(g, x, y, 1, 1, '#1c1428');
  }
  const flagCols: [string, string][] = [['#e8853c', '#ffb062'], ['#f3e4c6', '#fff7de'], ['#3f95a6', '#7ccfda'], ['#c86486', '#f08fa8']];
  flagXs.forEach((fx, i) => {
    if ((fx >= 60 && fx <= 100) || (fx >= 284 && fx <= 324)) return; // keep window columns clear
    const t = (fx - 92) / 216;
    const fy = 12 + Math.round(Math.sin(t * Math.PI) * 4);
    const [col, hi] = flagCols[i % flagCols.length];
    polyPx(g, [[fx - 5, fy], [fx + 5, fy], [fx, fy + 10]], '#241a30');
    polyPx(g, [[fx - 4, fy], [fx + 4, fy], [fx, fy + 8]], col);
    px(g, fx - 3, fy + 1, 3, 1, hi);
  });

  // --- fairy light strings (bulbs; glows added dynamically in lighting pass)
  const drawCable = (x0: number, x1: number, yBase: number, sag: number) => {
    for (let x = x0; x <= x1; x++) {
      const t = (x - x0) / (x1 - x0);
      const y = yBase + Math.round(Math.sin(t * Math.PI) * sag);
      px(g, x, y, 1, 1, '#1a1326');
    }
  };
  drawCable(12, 60, 15, 5);
  drawCable(324, 372, 15, 5);
  for (const [bx, by] of [[24, 18], [42, 20], [52, 18], [332, 18], [348, 20], [362, 18]] as [number, number][]) {
    px(g, bx, by, 2, 1, '#7a5c3a');
    px(g, bx - 1, by + 1, 4, 4, '#3a2a1e');
    px(g, bx, by + 2, 2, 2, '#ffe7a8');
    px(g, bx, by + 2, 1, 1, '#fff8dc');
  }

  // --- wainscot paneling
  px(g, 0, 100, 384, 4, '#6b4a3a');
  px(g, 0, 100, 384, 1, '#8f6849');
  px(g, 0, 103, 384, 1, '#2a1c2e');
  px(g, 0, 104, 384, 22, '#46343f');
  for (let x = 6; x < 384; x += 48) {
    px(g, x, 107, 38, 16, '#2f2233');
    px(g, x + 1, 108, 36, 14, '#523d48');
    px(g, x + 1, 108, 36, 1, '#6c5059');
    px(g, x + 1, 108, 1, 14, '#614851');
    px(g, x + 2, 121, 35, 1, '#362633');
    px(g, x + 36, 109, 1, 13, '#362633');
    // tiny knob detail
    px(g, x + 30, 113, 3, 3, '#6b4a3a');
    px(g, x + 31, 114, 1, 1, '#d9a441');
  }
  // baseboard
  px(g, 0, 125, 384, 3, '#1b1325');
  px(g, 0, 126, 384, 1, '#33243a');

  // --- framed sunset picture (left upper wall, left of the window)
  (() => {
    const x = 9, y = 41, w = 38, h = 24;
    px(g, x - 2, y - 2, w + 4, h + 4, 'rgba(12,8,18,0.45)');
    px(g, x, y, w, h, '#2a1c2e');
    px(g, x + 1, y + 1, w - 2, h - 2, '#b07a4a');
    px(g, x + 1, y + 1, w - 2, 2, '#e0ac72');
    px(g, x + 1, y + h - 3, w - 2, 2, '#7d5130');
    px(g, x + 4, y + 4, w - 8, h - 8, '#2c2f66');
    for (let i = 0; i < 6; i++) {
      px(g, x + 4, y + 4 + i, w - 8, 1, mixHex('#2c2f66', '#ff9a6e', Math.min(1, i / 8)));
    }
    circlePx(g, x + 26, y + 12, 3, '#ffe08a');
    polyPx(g, [[x + 4, y + h - 4], [x + 14, y + 10], [x + 22, y + h - 4]], '#57336a');
    polyPx(g, [[x + 16, y + h - 4], [x + 27, y + 13], [x + w - 4, y + h - 4]], '#3f2a58');
    px(g, x + 5, y + 6, 1, 1, '#fff8dc');
    px(g, x + 12, y + 5, 1, 1, '#fff8dc');
    px(g, x + 20, y + 8, 1, 1, '#fff8dc');
  })();

  // --- wall clock
  (() => {
    const cx = 128, cy = 46;
    circlePx(g, cx + 1, cy + 2, 13, 'rgba(10,8,18,0.35)');
    circlePx(g, cx, cy, 13, '#2a1c2e');
    circlePx(g, cx, cy, 11, '#d9a441');
    circlePx(g, cx, cy, 10, '#9a6a2a');
    circlePx(g, cx, cy, 9, '#f6ecd6');
    ringPx(g, cx, cy, 9, '#c9b48c');
    for (const [tx, ty] of [[0, -7], [7, 0], [0, 7], [-7, 0]] as [number, number][]) px(g, cx + tx, cy + ty, 1, 1, '#6b4a3a');
    px(g, cx - 2, cy, 5, 1, '#3a2434'); // minute hand (~9)
    px(g, cx - 1, cy - 5, 1, 6, '#3a2434'); // hour (~12ish)
    px(g, cx - 1, cy - 1, 3, 1, '#3a2434');
    px(g, cx - 1, cy - 1, 2, 2, '#e0564a');
    px(g, cx - 6, cy - 6, 3, 2, 'rgba(255,255,255,0.5)');
  })();

  // --- little shelf with jars & cactus (center-left upper)
  (() => {
    const x = 198, y = 44;
    px(g, x, y, 42, 3, '#2a1c2e');
    px(g, x + 1, y, 40, 2, '#a06a42');
    px(g, x + 1, y, 40, 1, '#d09a5e');
    px(g, x + 5, y + 3, 3, 6, '#2a1c2e');
    px(g, x + 35, y + 3, 3, 6, '#2a1c2e');
    // jar 1 (teal, cream lid)
    px(g, x + 3, y - 9, 8, 9, '#2a1c2e');
    px(g, x + 4, y - 8, 6, 7, '#3f95a6');
    px(g, x + 4, y - 8, 6, 2, '#7ccfda');
    px(g, x + 3, y - 10, 8, 2, '#f6ecd6');
    px(g, x + 5, y - 5, 2, 2, '#d6f6ff');
    // jar 2 (amber with red lid)
    px(g, x + 14, y - 7, 7, 7, '#2a1c2e');
    px(g, x + 15, y - 6, 5, 5, '#e0a03c');
    px(g, x + 15, y - 6, 5, 1, '#ffd88a');
    px(g, x + 14, y - 8, 7, 2, '#d0564a');
    // potted cactus
    px(g, x + 25, y - 4, 9, 4, '#2a1c2e');
    px(g, x + 26, y - 3, 7, 3, '#c66a42');
    px(g, x + 26, y - 3, 7, 1, '#ea8c5e');
    px(g, x + 28, y - 10, 3, 7, '#3f8a5c');
    px(g, x + 28, y - 10, 1, 6, '#6cc088');
    px(g, x + 31, y - 8, 2, 1, '#3f8a5c');
    px(g, x + 31, y - 9, 1, 2, '#3f8a5c');
    px(g, x + 26, y - 7, 2, 1, '#3f8a5c');
    px(g, x + 29, y - 11, 1, 1, '#ff8fa0');
    // trailing vine
    for (const [vx, vy] of [[x + 22, y + 2], [x + 21, y + 5], [x + 22, y + 8], [x + 20, y + 11]] as [number, number][]) {
      px(g, vx, vy, 2, 2, '#4f9a66');
      px(g, vx, vy, 1, 1, '#7cc08a');
    }
  })();

  // --- corkboard route map (right side)
  (() => {
    const x = 325, y = 68, w = 27, h = 24;
    px(g, x, y, w, h, '#2a1c2e');
    px(g, x + 1, y + 1, w - 2, h - 2, '#8a5c3a');
    px(g, x + 2, y + 2, w - 4, h - 4, '#c79a62');
    px(g, x + 2, y + 2, w - 4, 1, '#e0b67c');
    // pinned notes: route strip + photos
    px(g, x + 4, y + 4, 11, 8, '#f6ecd6');
    px(g, x + 5, y + 6, 8, 1, '#7a6a5a');
    px(g, x + 5, y + 8, 6, 1, '#7a6a5a');
    px(g, x + 6, y + 4, 2, 2, '#e0564a');
    px(g, x + 17, y + 5, 7, 7, '#6f9ac0');
    px(g, x + 18, y + 8, 5, 3, '#d9c08a');
    px(g, x + 19, y + 5, 2, 2, '#e0a03c');
    px(g, x + 5, y + 14, 17, 7, '#f0e2c4');
    for (let i = 0; i < 4; i++) px(g, x + 7 + i * 4, y + 16 + (i % 2), 2, 2, i === 3 ? '#e0564a' : '#4f8f9e');
    for (let i = 0; i < 3; i++) px(g, x + 9 + i * 4, y + 17 + ((i + 1) % 2), 2, 1, '#c9b48c');
    px(g, x + 21, y + 13, 2, 2, '#e0564a');
    // tiny pins
    px(g, x + 19, y + 14, 1, 1, '#3a2434');
    px(g, x + 6, y + 15, 1, 1, '#3a2434');
  })();

  // --- hanging wrench & ladle hooks (center, above heater)
  (() => {
    px(g, 150, 36, 26, 2, '#241a30');
    px(g, 150, 36, 26, 1, '#7a6280');
    for (const hx of [154, 162, 170]) px(g, hx, 38, 2, 2, '#9aa6bf');
    // wrench
    px(g, 153, 40, 3, 11, '#3a4058');
    px(g, 154, 41, 1, 9, '#c3ccd8');
    px(g, 152, 49, 5, 4, '#c3ccd8');
    px(g, 153, 50, 3, 2, '#3a4058');
    // ladle
    px(g, 162, 40, 2, 9, '#3a4058');
    px(g, 162, 40, 1, 9, '#c3ccd8');
    px(g, 160, 48, 6, 5, '#3a4058');
    px(g, 161, 49, 4, 3, '#c3ccd8');
    // small key ring
    px(g, 170, 40, 2, 5, '#3a4058');
    circlePx(g, 171, 46, 3, '#3a4058');
    circlePx(g, 171, 46, 2, '#d9a441');
  })();

  // --- subtle light pools from ceiling (baked, static) & corner shading
  for (let i = 0; i < 12; i++) px(g, 0, 10 + i * 6, 384, 1, `rgba(8,6,18,${(0.05 - i * 26 / 520).toFixed(3)})`);
  px(g, 0, 10, 6, 118, 'rgba(8,6,18,0.22)');
  px(g, 378, 10, 6, 118, 'rgba(8,6,18,0.22)');
  for (let i = 0; i < 6; i++) px(g, 0, 122 - i, 384, 1, `rgba(8,6,18,${(0.04 + i * 0.025).toFixed(3)})`);

  return c;
}

// ================================================================== RV SHELL SPRITE (cached once)
export const SHELL_W = 500;
export const SHELL_H = 232;
export const SHELL_OX = 228;
export const SHELL_OY = 120;

export function buildShellSprite(): HTMLCanvasElement {
  const { c, g } = makeCanvas(SHELL_W, SHELL_H);
  g.translate(SHELL_OX, SHELL_OY);
  const O = '#281a2c';
  const D = '#1a1122';

  // ---------------- outer silhouette (outline) then inset body fill
  const outer: [number, number][] = [
    [-206, -84], [-199, -89], [150, -89], [158, -86], [166, -79], [172, -70], [186, -57], [197, -53],
    [228, -21], [236, -9], [239, 44], [237, 60], [239, 76], [235, 85], [226, 91], [162, 91], [-190, 91],
    [-204, 85], [-211, 73], [-211, -70], [-209, -80],
  ];
  polyPx(g, outer, O);
  const body: [number, number][] = [
    [-204, -82], [-198, -87], [149, -87], [156, -84], [164, -77], [170, -68], [184, -55], [195, -51],
    [226, -19], [234, -8], [237, 44], [235, 60], [237, 75], [233, 83], [224, 89], [162, 89], [-189, 89],
    [-202, 83], [-209, 72], [-209, -69], [-207, -78],
  ];
  polyPx(g, body, PAL.cream);

  // body tone bands (top light / mid / lower shade)
  px(g, -199, -88, 349, 2, '#fbf0d8'); // roof top highlight band
  px(g, -206, -74, 372, 1, '#d9c8a6'); // roof panel seam
  // horizontal subtle seams
  px(g, -208, 20, 366, 1, 'rgba(160,130,90,0.35)');
  px(g, -208, 52, 368, 1, 'rgba(160,130,90,0.30)');
  // lower shade bands (above stripe)
  for (let i = 0; i < 8; i++) px(g, -210, 40 + i * 6, 440, 6, `rgba(120,90,60,${(0.02 + i * 0.012).toFixed(3)})`);
  // vertical panel seams on coach
  for (const sx of [-124, -44, 36, 116]) {
    px(g, sx, -72, 1, 130, 'rgba(150,120,84,0.45)');
    px(g, sx + 1, -72, 1, 130, 'rgba(255,247,222,0.5)');
  }

  // ---------------- cutaway opening frame (interior hole filled dark, overdrawn later)
  px(g, -196, -68, 392, 136, D);
  px(g, -195, -67, 390, 134, '#f4e6c7');
  px(g, -195, -67, 390, 2, '#fff7de');
  px(g, -195, 65, 390, 2, '#c9b48c');
  px(g, -194, -66, 388, 1, 'rgba(40,26,44,0.55)');
  px(g, -194, -66, 1, 132, 'rgba(40,26,44,0.35)');
  px(g, -192, -64, 384, 128, '#211a2c');
  // rivets on frame
  for (let x = -186; x < 192; x += 26) {
    px(g, x, -69, 2, 2, '#b89e76');
    px(g, x, 67, 2, 2, '#b89e76');
  }
  for (let y = -58; y < 62; y += 26) {
    px(g, -199, y, 2, 2, '#b89e76');
    px(g, 193, y, 2, 2, '#b89e76');
  }

  // ---------------- retro teal stripes (coach + cab swoosh) & pinstripes
  px(g, -210, 63, 372, 1, '#1f4b58');
  px(g, -210, 64, 372, 6, PAL.teal);
  px(g, -210, 65, 372, 1, PAL.tealHi);
  px(g, -210, 70, 372, 1, '#fff2d6');
  px(g, -210, 71, 372, 4, PAL.tealLo);
  px(g, -210, 75, 372, 1, '#1c4552');
  px(g, -210, 77, 372, 1, '#f2a04a');
  // cab side stripes (wrap around door to front nose)
  polyPx(g, [[162, 64], [190, 64], [200, 70], [237, 70], [238, 75], [198, 75], [188, 69], [162, 69]], PAL.teal);
  px(g, 163, 65, 27, 1, PAL.tealHi);
  polyPx(g, [[162, 71], [187, 71], [196, 76], [237, 76], [237, 78], [195, 78], [186, 73], [162, 73]], PAL.tealLo);
  px(g, 206, 77, 30, 1, '#f2a04a');

  // ---------------- cab details
  // windshield
  polyPx(g, [[197, -47], [229, -17], [230, 11], [197, 11]], O);
  polyPx(g, [[200, -44], [227, -17], [228, 9], [200, 9]], '#6f9cc4');
  polyPx(g, [[200, -44], [214, -30], [214, -20], [200, -34]], '#a9d0e6');
  polyPx(g, [[200, -26], [217, -9], [217, 0], [200, -17]], '#c9e6f3');
  polyPx(g, [[216, -20], [227, -9], [228, 9], [223, 9]], '#4a719e');
  px(g, 206, -6, 2, 14, '#324a6e'); // wiper
  px(g, 204, 8, 8, 2, '#324a6e');
  // side cab window
  polyPx(g, [[171, -47], [191, -35], [191, -15], [171, -15]], O);
  polyPx(g, [[173, -44], [189, -34], [189, -17], [173, -17]], '#84b2d3');
  polyPx(g, [[173, -44], [180, -39], [180, -30], [173, -35]], '#bfe0f0');
  px(g, 186, -34, 3, 17, '#f2e3c2'); // curtain
  px(g, 185, -35, 1, 19, '#c9b48c');
  px(g, 173, -17, 17, 2, '#5a84aa');
  // cab door seam & handle
  px(g, 165, -58, 1, 142, '#b89e76');
  px(g, 166, -58, 1, 142, '#fff7de');
  px(g, 184, 18, 9, 3, O);
  px(g, 185, 18, 7, 1, '#f4f8ff');
  px(g, 185, 19, 7, 1, '#a9b6cb');
  // travel-club badge on door
  circlePx(g, 180, 0, 8, O);
  circlePx(g, 180, 0, 7, '#3f95a6');
  circlePx(g, 180, 0, 6, '#7ccfda');
  polyPx(g, [[176, 3], [180, -3], [182, 0], [184, 3]], '#f4e6c7');
  px(g, 181, -4, 2, 2, '#ffd88a');
  // side mirror
  px(g, 204, -46, 3, 12, O);
  px(g, 205, -44, 2, 10, '#5c667e');
  px(g, 201, -50, 10, 8, O);
  px(g, 202, -49, 8, 6, '#e9d8b3');
  px(g, 202, -49, 8, 2, '#6f9cc4');
  px(g, 203, -47, 3, 3, '#bfe0f0');
  // roof marker lights (amber)
  for (const mx of [118, 130, 142]) {
    px(g, mx, -85, 4, 2, O);
    px(g, mx + 1, -85, 2, 1, '#ffc46b');
  }
  // nose: grille, headlight, indicator, bumper, plate
  px(g, 230, 14, 7, 10, O);
  for (let i = 0; i < 3; i++) px(g, 231, 15 + i * 3, 5, 2, '#3d4660');
  // headlight
  px(g, 220, 28, 17, 17, O);
  px(g, 221, 29, 15, 15, '#c8d2e2');
  px(g, 222, 30, 13, 13, '#fff0b8');
  circlePx(g, 228, 36, 5, '#fffbe8');
  px(g, 224, 31, 4, 2, '#ffffff');
  // amber indicator
  px(g, 222, 48, 12, 5, O);
  px(g, 223, 49, 10, 3, '#f29a3e');
  px(g, 224, 49, 4, 1, '#ffd07a');
  // front bumper (chrome)
  px(g, 221, 66, 20, 13, O);
  px(g, 222, 67, 18, 11, '#98a3b8');
  px(g, 222, 67, 18, 3, '#e8eef8');
  px(g, 222, 75, 18, 3, '#5f6a85');
  px(g, 234, 66, 4, 13, '#7d88a0');
  // license plate
  px(g, 230, 55, 11, 7, O);
  px(g, 231, 56, 9, 5, '#f4e6c7');
  px(g, 232, 57, 2, 3, '#3f95a6');
  px(g, 235, 57, 4, 1, '#3f95a6');
  px(g, 235, 59, 3, 1, '#3f95a6');
  // brow trim above windshield
  polyPx(g, [[196, -53], [229, -21], [230, -18], [195, -50]], '#fff7de');

  // ---------------- rear details (left margin)
  // ladder
  for (const lx of [-208, -200]) {
    px(g, lx - 1, -64, 4, 132, O);
    px(g, lx, -63, 2, 130, '#a9b6cb');
    px(g, lx, -63, 1, 130, '#e8eef8');
  }
  for (let y = -56; y < 64; y += 12) {
    px(g, -210, y, 13, 4, O);
    px(g, -209, y + 1, 11, 2, '#dfe6f2');
    px(g, -209, y + 3, 11, 1, '#7d88a0');
  }
  // tail light + reflector
  px(g, -212, 38, 6, 16, O);
  px(g, -211, 39, 4, 14, '#e0584a');
  px(g, -211, 40, 2, 4, '#ff9a8a');
  px(g, -210, 48, 2, 3, '#ffd0b8');
  px(g, -212, 76, 8, 5, O);
  px(g, -211, 77, 6, 3, '#f29a3e');
  px(g, -210, 77, 3, 1, '#ffe0a8');
  // rear bumper
  px(g, -217, 70, 13, 11, O);
  px(g, -216, 71, 11, 9, '#5f6a85');
  px(g, -216, 71, 11, 2, '#a9b6cb');
  px(g, -216, 78, 11, 2, '#3a4460');

  // ---------------- roof: rack, luggage, AC unit, turbine mast, antenna, vents
  // rack rails
  px(g, -178, -94, 108, 3, O);
  px(g, -177, -93, 106, 2, '#8a94a8');
  px(g, -177, -93, 106, 1, '#e8eef8');
  for (const px0 of [-172, -118, -76]) {
    px(g, px0, -92, 4, 4, O);
    px(g, px0 + 1, -91, 2, 2, '#6f7e9b');
  }
  // rolled orange awning
  (() => {
    const x = -170, y = -107, w = 60, h = 13;
    px(g, x - 1, y - 1, w + 2, h + 2, O);
    px(g, x, y, w, h, PAL.orange);
    px(g, x, y, w, 3, PAL.orangeHi);
    px(g, x, y + 9, w, 4, PAL.orangeLo);
    px(g, x + w - 4, y, 4, h, '#f6c896');
    px(g, x + w - 3, y + 3, 2, 7, '#b56c34');
    for (const sx of [8, 22, 36, 48]) {
      px(g, x + sx, y - 1, 3, h + 2, '#f3e4c6');
      px(g, x + sx, y - 1, 1, h + 2, '#b89e76');
      px(g, x + sx + 1, y + 4, 1, 4, '#d9a441');
    }
  })();
  // cooler box
  (() => {
    const x = -104, y = -103, w = 26, h = 14;
    px(g, x - 1, y - 1, w + 2, h + 2, O);
    px(g, x, y, w, h, '#3c8a6c');
    px(g, x, y, w, 4, '#f3e7cd');
    px(g, x, y + 3, w, 1, '#c9b797');
    px(g, x, y + 9, w, 5, '#2a6650');
    px(g, x + 4, y - 3, w - 8, 3, O);
    px(g, x + 5, y - 2, w - 10, 1, '#dfe6f2');
    px(g, x + 11, y + 5, 4, 3, '#f3e7cd');
    px(g, x + 2, y + 6, 2, 5, '#5fb894');
  })();
  // rolled teal mat
  px(g, -77, -100, 27, 10, O);
  px(g, -76, -99, 25, 8, PAL.teal);
  px(g, -76, -99, 25, 2, PAL.tealHi);
  px(g, -76, -93, 25, 2, PAL.tealLo);
  px(g, -68, -100, 2, 10, '#f3e4c6');
  px(g, -58, -100, 2, 10, '#f3e4c6');
  // little potted plant on rack front corner
  px(g, -84, -104, 8, 5, O);
  px(g, -83, -103, 6, 4, '#c66a42');
  px(g, -82, -102, 4, 1, '#ea8c5e');
  px(g, -82, -110, 3, 7, '#3f8a5c');
  px(g, -82, -110, 1, 6, '#6cc088');
  px(g, -80, -112, 3, 2, '#4f9a66');
  px(g, -79, -111, 1, 1, '#ff8fa0');

  // roof AC unit (shroud) center-right
  (() => {
    const x = 36, y = -103, w = 58, h = 15;
    px(g, x, y, w, h, O);
    px(g, x + 1, y + 1, w - 2, h - 2, '#e9dfc8');
    px(g, x + 1, y + 1, w - 2, 4, '#fff7de');
    px(g, x + 1, y + h - 5, w - 2, 3, '#b8a98a');
    for (let i = 0; i < 5; i++) px(g, x + 7 + i * 5, y + 6, 3, 5, '#8f8672');
    circlePx(g, x + 43, y + 8, 5, '#4a4260');
    circlePx(g, x + 43, y + 8, 3, '#6f6a86');
    px(g, x + 42, y + 7, 2, 2, '#c3ccd8');
    px(g, x + 4, y - 3, 10, 4, O);
    px(g, x + 5, y - 2, 8, 2, '#a9b6cb');
  })();

  // turbine mast (static) — hub/blades drawn dynamically at local (-10, -101)
  px(g, -13, -96, 6, 10, O);
  px(g, -12, -95, 4, 9, '#a9b6cb');
  px(g, -12, -95, 1, 9, '#e8eef8');
  px(g, -17, -90, 14, 3, O);
  px(g, -16, -89, 12, 1, '#e8eef8');

  // antenna (whip) + tiny flag
  linePx(g, 126, -88, 134, -118, O, 2);
  linePx(g, 126, -88, 134, -117, '#c3ccd8', 1);
  px(g, 134, -121, 2, 3, O);
  px(g, 134, -120, 2, 1, '#ff8a4a');
  // small roof vent cap
  px(g, 8, -94, 12, 6, O);
  px(g, 9, -93, 10, 4, '#b8c4d6');
  px(g, 9, -93, 10, 1, '#f4f8ff');
  px(g, 11, -90, 6, 1, '#6f7e9b');

  // ---------------- underbody & storage bays
  px(g, -206, 80, 368, 12, '#2c2438');
  px(g, -204, 82, 364, 8, '#3f3850');
  for (const [bx, bw] of [[-196, 50], [-136, 44], [-84, 40], [52, 46], [104, 44]] as [number, number][]) {
    px(g, bx, 83, bw, 6, '#2a2338');
    px(g, bx + 1, 84, bw - 2, 4, '#514868');
    px(g, bx + 1, 84, bw - 2, 1, '#6f6488');
    px(g, bx + Math.floor(bw / 2) - 2, 85, 4, 2, O);
    px(g, bx + Math.floor(bw / 2) - 1, 85, 2, 1, '#c3ccd8');
  }
  // bottom outline
  px(g, -204, 89, 426, 2, O);

  // ---------------- wheel arch cutouts (wheels are drawn dynamically on top)
  for (const wx of [-141, 166]) {
    ellipsePx(g, wx, 90, 34, 22, O);
    ellipsePx(g, wx, 90, 31, 19, D);
    // arch lip highlight
    for (let dx = -30; dx <= 30; dx++) {
      const dy = Math.round(Math.sqrt(Math.max(0, 1 - (dx / 33) ** 2)) * 21);
      px(g, wx + dx, 90 - dy, 1, 2, 'rgba(255,247,222,0.55)');
    }
  }

  // ---------------- finishing: bottom ambient shadow, subtle highlight streaks
  for (let i = 0; i < 6; i++) px(g, -208, 76 + i * 2, 434, 2, `rgba(40,24,44,${(0.03 + i * 33 / 1000).toFixed(3)})`);
  // tiny star decals near rear top frame
  for (const [sx, sy] of [[-183, -77], [-172, -79]] as [number, number][]) {
    px(g, sx, sy, 1, 3, '#f2a04a');
    px(g, sx - 1, sy + 1, 3, 1, '#f2a04a');
  }
  // snow-agnostic: roof top rim highlight
  px(g, -198, -88, 348, 1, '#fff7de');

  return c;
}
