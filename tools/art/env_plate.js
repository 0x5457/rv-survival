// @ts-check
// RV Survival — baked pixel-art plates (pixelcore bench). Two plates, chosen by URL params:
//   index.html?plate=env            dusk desert highway backdrop (640x360)
//   index.html?plate=env&night=1    deep winter night version (same geometry, cold palette)
//   index.html?plate=rv             cutaway RV + cozy cabin plate on flat #FF00FF (keyed to RGBA by tools/key_rv.py)
import * as px from './engine/pixelcore.js';
import { rvScene } from './rv.js';
const { createApp, bakeScene, setFrame, Z, PARALLAX, STEP, rampFrom, buildPalette, registerPalette, hexToLinear,
  shapeFn, shapeRect, shapePoly, shapeEllipse, shapeOp, formFlat, formPlane, formRelief, formRound, formBevel, formRidged,
  patternOf, paintSurface, skyGradient, starField, discBody, cloudField, Plate, planeTones, windowGrid, bakeOcclusion,
  skyline, OCC_CAST, valueNoise, hash1, hash2, clamp } = px;

const Q = new URLSearchParams(globalThis.location?.search ?? '');
const PLATE = Q.get('plate') || 'env';
const NIGHT = Q.get('night') === '1';
const W = 640, H = 360, S = setFrame(W, H), p = S.px;

// ============================================================================================
//  ENV PLATE — dusk / night desert highway backdrop
// ============================================================================================
function envScene() {
  const SKY = (NIGHT
    ? [0x040716, 0x070d24, 0x0a142e, 0x0e1c3c, 0x12254c, 0x182f5e, 0x1f3a6e, 0x27467c, 0x305088, 0x3b5d96]
    : [0x161746, 0x231f5e, 0x3a2771, 0x562e7a, 0x7a3a7d, 0xa5487a, 0xcd5c72, 0xe97868, 0xf79a62, 0xffc078]);
  const CLOUD = rampFrom(NIGHT ? [0x121a3a, 0x1c2a54, 0x2c3f72, 0x48609a, 0x8ea4d8] : [0x532f6e, 0x7f3f7c, 0xb7567e, 0xe47a72, 0xffc690], 6);
  const STAR = NIGHT ? [0x7f90c8, 0xb8c4ee, 0xf2f4ff] : [0xa9a6d0, 0xd8ccd8, 0xf6e6dc];
  const MOON = rampFrom([0x5c6488, 0x8f9ac2, 0xc4cbe4, 0xe8e8ee, 0xfaf6e4], 6);
  const SUN = rampFrom([0xf07e56, 0xffa45e, 0xffc874, 0xffe4a2, 0xfff6d6], 6);
  const FAR = rampFrom(NIGHT ? [0x0c1530, 0x14224a, 0x1d3160, 0x294378, 0x3a5a94, 0x5a7cba, 0x9ab4e4, 0xd8e2f8]
                              : [0x3c2a5c, 0x5a356a, 0x7c4378, 0x9e5582, 0xc06e88, 0xde8c8a, 0xf4ac8c, 0xffd6ac], 9);
  const SNOW = rampFrom(NIGHT ? [0x4a5c94, 0x7f95c8, 0xb4c6ec, 0xe2ebff, 0xf6f9ff] : [0xa86e9e, 0xc98eac, 0xeab0b4, 0xffd4bc, 0xfff0d8], 6);
  const MESA = rampFrom(NIGHT ? [0x090f26, 0x101b3a, 0x182850, 0x24386a, 0x365288, 0x5978b0, 0x8ea8dc]
                              : [0x2c1c3e, 0x42264c, 0x5e3058, 0x7e3e62, 0xa2526c, 0xc86c78, 0xf09a82, 0xffcd9c], 10);
  const GROUND = rampFrom(NIGHT ? [0x080d1e, 0x0f1830, 0x162444, 0x20325a, 0x2e4874, 0x47648e]
                                : [0x2a1830, 0x3f243e, 0x59304a, 0x774056, 0x995666, 0xc07474, 0xe89a82], 8);
  const PLANT = rampFrom(NIGHT ? [0x060b1a, 0x0d1a30, 0x17304c, 0x2c4c6c, 0x547a9c] : [0x1e1628, 0x2c2138, 0x44304a, 0x6a4458, 0x9c646e], 6);
  const WOOD = rampFrom(NIGHT ? [0x1a1728, 0x2a2438, 0x3c344c, 0x544a62, 0x7c7088] : [0x3a2238, 0x583448, 0x7c4856, 0xa46468, 0xd08a78, 0xf2b48e], 7);
  const GLOW = rampFrom(NIGHT ? [0x8a4a1a, 0xd07a2c, 0xffb24e, 0xffdf9a, 0xfff6d8] : [0x8a4a1a, 0xd07a2c, 0xffb24e, 0xffdf9a, 0xfff6d8], 6);
  const RAMPS = [SKY, CLOUD, STAR, MOON, SUN, FAR, SNOW, MESA, GROUND, PLANT, WOOD, GLOW];
  const PALNAME = 'envp';
  const LAYERS = [
    { name: 'sky', z: Z.SKY, parallax: PARALLAX.SKY },
    { name: 'far', z: Z.BG3, parallax: PARALLAX.BG3 },
    { name: 'mid', z: Z.BG2, parallax: PARALLAX.BG2 },
    { name: 'play', z: Z.SURFACE, parallax: 1, finish: true },
    { name: 'front', z: Z.NEAR, parallax: PARALLAX.NEAR },
  ];
  const HORIZON = 200;
  const mesaH = (/** @type {number} */ x) => {
    // stepped butte/mesa profile (flat tops, sloped talus)
    const segs = [[-30, 62, 46, 14], [74, 130, 34, 15], [228, 286, 20, 13], [352, 414, 16, 11], [498, 548, 46, 14], [552, 668, 76, 20]];
    let h = 9 + 4 * Math.sin(x * 0.03 + 0.7) + 3 * Math.sin(x * 0.06 + 2.0);
    for (const [x0, x1, top, sl] of segs) {
      if (x >= x0 && x <= x1) {
        const edge = Math.min(x - x0, x1 - x);
        if (edge < sl) h = Math.max(h, top * (0.5 + 0.5 * (edge / sl)) - 4 * (1 - edge / sl));
        else h = Math.max(h, top + 1.6 * Math.sin((x - x0) * 0.11) + 1.1 * Math.sin((x - x0) * 0.29 + 1));
      }
    }
    return h;
  };
  const farH = (/** @type {number} */ x) => {
    let h = 18 + 12 * Math.sin(x * 0.017 + 1.3) + 7 * Math.sin(x * 0.041 + 0.4) + 4 * Math.sin(x * 0.09 + 2.0);
    for (const [x0, ph, pw] of [[-16, 72, 70], [56, 52, 42], [170, 34, 46], [262, 28, 52], [512, 54, 56], [592, 84, 68], [664, 58, 48]]) {
      const d = Math.abs(x - x0);
      if (d < pw) h = Math.max(h, ph * (1 - d / pw) ** 1.2 + 10);
    }
    return h;
  };
  /** @type {any[]} */
  const STAGES = [];
  STAGES.push({
    name: 'sky', paint(ctx) {
      const L = ctx.layers.sky, seed = ctx.seed;
      skyGradient(L, 0, 0, W, H, SKY, { seam: 5, warp: 7, curve: 0.95,
        glow: { x: NIGHT ? 62 : 64, y: NIGHT ? 78 : 112, r: NIGHT ? 200 : 240, ry: NIGHT ? 130 : 160, steps: 2.4 }, seed });
      if (NIGHT) {
        starField(L, 0, 0, W, 190, STAR, { density: 24, bright: 0.07, emis: 55, seed: seed + 4, fade: 0.8,
          mask: (x, y) => Math.hypot(x - 62, y - 78) > 28 && y < 176 });
        discBody(L, 62, 78, 21, MOON, { light: [0.55, -0.35], phase: 0.35, seed: seed + 6 });
      } else {
        starField(L, 0, 0, W, 62, STAR, { density: 3.2, bright: 0.04, seed: seed + 4, fade: 0.9,
          mask: (x, y) => Math.hypot(x - 64, y - 112) > 56 });
        discBody(L, 64, 112, 28, SUN, { light: [0.3, -0.4], markings: false, seed: seed + 6 });
      }
      // high wisps & main cloud bank
      const P1 = new Plate(L.w, L.h);
      cloudField(P1, { top: 20, bottom: 120, cover: 0.26, soft: 0.75, cell: [120, 15],
        tones: { shade: 1, body: 2, lit: 3, rim: 4 }, light: [1, 0.85], seed: seed + 8 });
      P1.flush(L, [CLOUD[0], CLOUD[1], CLOUD[2], CLOUD[3]]);
      const P2 = new Plate(L.w, L.h);
      cloudField(P2, { top: 104, bottom: 186, cover: 0.44, soft: 0.55, cell: [96, 14],
        tones: { shade: 1, body: 2, lit: 3, rim: 4 }, light: [1, 0.8], seed: seed + 9 });
      P2.flush(L, [CLOUD[1], CLOUD[2], CLOUD[3], CLOUD[4]]);
    },
  });
  STAGES.push({
    name: 'far', paint(ctx) {
      const L = ctx.layers.far, seed = ctx.seed;
      const tops = new Float32Array(W);
      for (let x = 0; x < W; x++) tops[x] = Math.round(HORIZON - farH(x));
      const shape = shapeFn(0, 0, L.w, L.h, (x, y) => (y >= tops[Math.min(W - 1, Math.max(0, x))] ? 1 : 0));
      const relief = { shape, round: 18, bumps: [[0.014, 26], [0.04, 9]], seed: seed + 3 };
      paintSurface(L, shape, formRelief(relief), { ramp: FAR, body: 4, wear: 0.25, seed: seed + 3, ...{ detail: 0.55 } });
      // snow caps
      const capLine = new Float32Array(W);
      for (let x = 0; x < W; x++) capLine[x] = tops[x] + 8 + 5 * Math.sin(x * 0.17) + 3 * Math.sin(x * 0.51);
      const capShape = shapeFn(0, 0, L.w, L.h, (x, y) => (y >= tops[x] && y < capLine[x] ? 1 : 0));
      paintSurface(L, capShape, formRelief({ shape: capShape, round: 10, bumps: [[0.03, 10]], seed: seed + 4 }),
        { ramp: SNOW, body: 3, detail: 0.7, seed: seed + 4 });
    },
  });
  STAGES.push({
    name: 'mesas', paint(ctx) {
      const L = ctx.layers.play, seed = ctx.seed;
      const mh = new Float32Array(L.w);
      for (let x = 0; x < W; x++) {
        const a = mesaH(Math.max(0, x - 2)), b = mesaH(x), c = mesaH(Math.min(W - 1, x + 2));
        mh[x] = (a + b * 2 + c) / 4;
      }
      const tops = new Float32Array(L.w);
      for (let x = 0; x < L.w; x++) tops[x] = Math.round(HORIZON + 6 - mh[Math.min(W - 1, Math.max(0, x))]);
      const shape = shapeFn(0, 0, L.w, L.h, (x, y) => (y >= tops[Math.min(W - 1, Math.max(0, x))] ? 1 : 0));
      paintSurface(L, shape, formRelief({ shape, round: 12, bumps: [[0.02, 16], [0.07, 5]], seed: seed + 11 }),
        { ramp: MESA, body: 3, pattern: patternOf('courses', { cell: [48, 15], seed: seed + 11, jitter: 0.25 }), wear: 0.3, seed: seed + 11, occ: OCC_CAST }, { z: Z.WALL });
    },
  });
  STAGES.push({
    name: 'ground', paint(ctx) {
      const L = ctx.layers.play, seed = ctx.seed;
      const gShape = shapeRect(0, HORIZON + 12, W, H - HORIZON - 12);
      const edge = shapeFn(0, 0, L.w, L.h, (x, y) => (y >= HORIZON + 12 + Math.round(2.5 * Math.sin(x * 0.03) + 1.5 * Math.sin(x * 0.11)) ? 1 : 0));
      paintSurface(L, edge, formRelief({ shape: edge, round: 9, bumps: [[0.02, 10], [0.06, 4]], seed: seed + 21 }),
        { ramp: GROUND, body: 3, wear: 0.3, seed: seed + 21, occ: 255 }, { z: Z.SURFACE });
      const crust = shapeFn(0, 0, L.w, L.h, (x, y) => { const yt = HORIZON + 12 + Math.round(2.5 * Math.sin(x * 0.03) + 1.5 * Math.sin(x * 0.11)); return y >= yt && y < yt + 3 ? 1 : 0; });
      paintSurface(L, crust, formPlane({ pitch: 62 }), { ramp: GROUND, body: 5, occ: 255, seed }, { z: Z.SURFACE - 0.001, ztest: false });

      // ---- oasis camp at far right: adobe hut, tent, palms, string lights, campfire
      const bx = 588, by = 212;
      const hut = shapeOp(shapeRect(bx, by - 17, 32, 17), shapeRect(bx - 3, by - 20, 38, 4), 'or');
      paintSurface(L, hut, formFlat({ origin: [bx, by - 20] }),
        { ramp: WOOD, body: 3, pattern: patternOf('courses', { cell: [12, 6], seed: seed + 31 }), wear: 0.3, occ: OCC_CAST, seed: seed + 31 }, { z: Z.PROP });
      // door + windows (emissive warm)
      L.brush({ z: Z.PROP - 0.002, occ: 0, emis: 0 });
      L.rect(bx + 12, by - 9, 6, 9, WOOD[1]); L.rect(bx + 19, by - 10, 2, 10, WOOD[2]);
      L.brush({ z: Z.PROP - 0.003, occ: 0, emis: 120 });
      L.rect(bx + 4, by - 12, 5, 5, GLOW[4]); L.rect(bx + 5, by - 11, 3, 3, GLOW[3]); L.rect(bx + 22, by - 12, 5, 5, GLOW[4]); L.rect(bx + 23, by - 11, 3, 3, GLOW[3]);
      L.brush({ z: Z.PROP, occ: 0, emis: 0 });
      // tent
      const tent = shapePoly([bx + 36, by, bx + 49, by - 15, bx + 63, by]);
      paintSurface(L, tent, formBevel(tent, { width: 2 }), { ramp: PLANT, body: 4, occ: OCC_CAST, seed: seed + 33 }, { z: Z.PROP - 0.004 });
      L.rect(bx + 48, by - 9, 2, 9, PLANT[1]);
      // palm trunks & fronds (silhouette ink, round forms on the play plane)
      for (const [tx, th, lean] of [[bx + 22, 40, 4], [bx + 36, 32, -3], [bx + 47, 26, 2]]) {
        const trunk = shapeFn(tx - 2, by - th, 6, th, (x, y) => {
          const u = 1 - y / th; const cxx = tx + lean * u * u; return Math.abs(x - cxx) <= 1.4 - 0.4 * u ? 1 : 0;
        });
        paintSurface(L, trunk, formRound({ of: 'cylinder', box: [tx - 3, by - th, 7, th] }),
          { ramp: PLANT, body: 2, occ: OCC_CAST, seed: seed + 35 + tx }, { z: Z.PROP - 0.005 });
        const topx = tx + lean, topy = by - th;
        const fronds = shapeFn(tx - 20, topy - 14, 40, 22, (x, y) => {
          const dx = x - topx, dy = y - topy;
          for (let k = 0; k < 6; k++) {
            const a = (-2.7 + k * 0.62) + 0.1 * Math.sin(k * 2.1);
            const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
            if (u > 0 && u < 15 && Math.abs(v - u * u * 0.045 * (k % 2 ? 1 : -1)) < 1.4 - u * 0.05) return 1;
          }
          return 0;
        });
        paintSurface(L, shapeOp(fronds, shapeEllipse(topx, topy, 3, 3), 'or'), formFlat({ origin: [topx, topy] }),
          { ramp: PLANT, body: 3, occ: 0, seed: seed + 38 + tx }, { z: Z.PROP - 0.006 });
      }
      // festoon string with glowing bulbs from hut to palm
      L.brush({ z: Z.PROP - 0.008, occ: 0 });
      for (let k = 0; k <= 40; k++) {
        const u = k / 40; const xx = bx + 2 + u * 66; const yy = by - 21 + u * -6 + Math.sin(u * Math.PI) * 8;
        L.rect(xx, yy, 1, 1, PLANT[0]);
      }
      L.brush({ z: Z.PROP - 0.009, occ: 0, emis: 130 });
      for (let k = 4; k < 40; k += 6) {
        const u = k / 40; const xx = Math.round(bx + 2 + u * 66); const yy = Math.round(by - 21 + u * -6 + Math.sin(u * Math.PI) * 8);
        L.rect(xx, yy + 1, 2, 2, GLOW[4]); L.rect(xx, yy + 1, 1, 1, GLOW[3]);
      }
      // campfire
      L.rect(bx + 40, by - 2, 7, 2, GLOW[2]); L.rect(bx + 42, by - 4, 3, 2, GLOW[3]); L.rect(bx + 43, by - 6, 1, 2, GLOW[4]);
      L.brush({ z: Z.SURFACE, occ: 255, emis: 0 });
      // dark water tower silhouette on the left horizon
      const wt = shapeRect(14, HORIZON - 50, 22, 14);
      paintSurface(L, wt, formRound({ of: 'cylinderX', box: [14, HORIZON - 50, 22, 14] }), { ramp: PLANT, body: 2, occ: OCC_CAST, seed: seed + 51 }, { z: Z.WALL + 0.01 });
      const cap = shapePoly([11, HORIZON - 50, 25, HORIZON - 58, 39, HORIZON - 50]);
      paintSurface(L, cap, formBevel(cap, { width: 1 }), { ramp: PLANT, body: 3, occ: OCC_CAST, seed: seed + 52 }, { z: Z.WALL + 0.005 });
      for (const lx of [17, 33]) {
        const leg = shapeRect(lx, HORIZON - 36, 2, 30);
        paintSurface(L, leg, formFlat(), { ramp: PLANT, body: 1, occ: 0, seed }, { z: Z.WALL + 0.02 });
      }
      // ---- scattered scrub & rocks on the plain
      let sd = seed + 77;
      for (let i = 0; i < 90; i++) {
        const gx = Math.round(hash1(i, sd) * W), gy = HORIZON + 18 + Math.round(hash1(i + 300, sd) ** 0.8 * (H - HORIZON - 30));
        const k = Math.floor(hash1(i + 700, sd) * 3);
        if (k === 0) {
          const w = 3 + Math.floor(hash1(i + 900, sd) * 6);
          const tuft = shapeFn(gx, gy - 5, w + 4, 7, (x, y) => { const u = (x - gx) / (w + 2); const hh = 4 - Math.abs(u - 0.5) * 6 + Math.round(1.5 * Math.sin(x * 1.7)); return y >= 5 - hh ? 1 : 0; });
          paintSurface(L, tuft, formFlat({ origin: [gx, gy] }), { ramp: PLANT, body: 3, occ: 0, seed: seed + i }, { z: Z.PROP - 0.02 });
        } else if (k === 1) {
          const r = 3 + Math.round(hash1(i + 1000, sd) * 5);
          const rock = shapeEllipse(gx, gy, r * 1.6, r);
          paintSurface(L, shapeOp(rock, shapeRect(gx - r * 2, gy + 1, r * 4, r + 2), 'and'), formRound({ of: 'dome', box: [gx - r * 1.6, gy - r, r * 3.2, r * 2] }),
            { ramp: GROUND, body: 4, occ: OCC_CAST, seed: seed + 60 + i }, { z: Z.PROP - 0.01 });
        }
      }
      bakeOcclusion(L);
    },
  });
  // foreground framing ink: low desert scrub silhouettes at the bottom corners
  STAGES.push({
    name: 'front', paint(ctx) {
      const L = ctx.layers.front, seed = ctx.seed;
      const shape = shapeFn(0, 0, L.w, L.h, (x, y) => {
        const endW = 150;
        const edge = (x < endW ? (1 - x / endW) : x > L.w - endW ? (1 - (L.w - x) / endW) : 0);
        const top = H - 10 - edge * edge * 44 - 6 * valueNoise(x * 0.06, 0.3, seed) * edge;
        return y >= top ? 1 : 0;
      });
      paintSurface(L, shape, formFlat({ origin: [0, 0] }), { ramp: GROUND, body: 1, occ: 0, detail: 1, seed }, { z: Z.NEAR });
    },
  });
  // palette
  registerPalette(PALNAME, buildPalette({ ramps: RAMPS }));
  const ENV = {
    palette: PALNAME, loop: 1,
    sky: { top: hexToLinear(SKY[0]), bottom: hexToLinear(SKY[SKY.length - 1]) },
    ambient: { near: NIGHT ? [0.10, 0.13, 0.24] : [0.30, 0.20, 0.30], far: NIGHT ? [0.20, 0.26, 0.42] : [0.62, 0.42, 0.42] },
    sun: NIGHT ? { dir: [0.42, 0.82], color: [0.55, 0.68, 1.0], intensity: 0.55 }
               : { dir: [-0.68, 0.52], color: [1.0, 0.68, 0.44], intensity: 1.0 },
    gi: { sky: NIGHT ? [0.06, 0.08, 0.14] : [0.14, 0.10, 0.14] },
    fog: NIGHT ? { near: [0.05, 0.08, 0.16], far: [0.16, 0.22, 0.36], start: 0.45 }
               : { near: [0.20, 0.12, 0.22], far: [0.62, 0.34, 0.34], start: 0.42 },
    bloom: { threshold: NIGHT ? 0.75 : 0.9, intensity: NIGHT ? 1.6 : 1.0, radius: NIGHT ? 9 : 7 },
    lights: { wobble: 0.25, dither: 0.02 },
    grade: { dither: 0.05, ditherFar: 0.02 },
    litClamp: 0.7, emissiveGain: 0.55,
  };
  let BAKED = /** @type {any} */ (null);
  const CAMP_LIGHTS = [
    { name: 'campWin', x: 596, y: 204, color: hexToLinear(0xffb264), intensity: NIGHT ? 1.2 : 0.5, radius: 70, kind: 'point', soft: true, gi: 0.3 },
    { name: 'campFire', x: 632, y: 211, color: hexToLinear(0xff9644), intensity: NIGHT ? 1.0 : 0.4, radius: 60, kind: 'point', soft: true, gi: 0.2 },
  ];
  const scene = (/** @type {any} */ app) => ({
    camera: { x: 0, y: 0 },
    enter() {
      BAKED = bakeScene({ seed: 20261218, view: [W, H], layers: LAYERS, stages: STAGES });
      app.renderer?.setEnvironment(ENV);
      app.renderer?.preloadPalette(PALNAME);
      app.setLayers(BAKED.layers);
    },
    render(/** @type {any} */ r) { for (const l of CAMP_LIGHTS) r.addLight(l); },
    inspect: () => ({ plate: 'env', night: NIGHT, layers: LAYERS.map((l) => l.name) }),
    boxes: () => [],
  });
  return { scene, ENV };
}

// ============================================================================================
//  RUN
// ============================================================================================
let sceneFactory = envScene;
if (PLATE === 'rv') sceneFactory = rvScene;
const made = sceneFactory();
const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('view'));
const app = await createApp({ canvas, width: W, height: H, seed: 20261218, scenes: { main: made.scene }, initial: 'main' });
const dbg = /** @type {any} */ (globalThis).__px;
if (dbg && made.ENV) dbg.env = made.ENV;
app.start();
