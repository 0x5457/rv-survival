// @ts-check
// RV cutaway plate (640x360, drawn at game rest pose: vehicle origin at 320,170; interior rect 128..512 x 106..234).
// Flat #ff00ff sky layer is keyed to alpha by tools/key_rv.py.
import * as px from './engine/pixelcore.js';
const { createApp, bakeScene, setFrame, Z, PARALLAX, rampFrom, buildPalette, registerPalette, hexToLinear,
  shapeFn, shapeRect, shapePoly, shapeEllipse, shapeOp, shapeEdge, shapeCurve, formFlat, formPlane, formRelief, formRound,
  formBevel, formRidged, patternOf, paintSurface, OCC_CAST, valueNoise, hash1, clamp, mixRamps } = px;

export function rvScene() {
  const W = 640, H = 360, S = setFrame(W, H), p = S.px;
  const MAG = rampFrom([0xff00ff, 0xff00ff], 2);
  const CREAM = rampFrom([0x6a4a56, 0xa87a6c, 0xd3ad8c, 0xefd2ad, 0xffe9c6, 0xfff6e0], 8);
  const TEAL = rampFrom([0x14323e, 0x1f4c5c, 0x2d6b7c, 0x3f8a9a, 0x5eafba, 0x8fd4d6], 7);
  const MUST = rampFrom([0x5a2e20, 0x8c4a26, 0xbf6a2e, 0xe48e3c, 0xf8b25c, 0xffd58a], 7);
  const WOOD = rampFrom([0x2a1820, 0x452630, 0x63363a, 0x824846, 0xa25e50, 0xc07c60, 0xdca07a], 8);
  const WOODD = rampFrom([0x1c1018, 0x2c1a22, 0x40242c, 0x583238, 0x744848, 0x966056], 6);
  const FLOOR = rampFrom([0x2e1a20, 0x4a2a2a, 0x6c3e34, 0x8e5642, 0xb07054, 0xd0906a], 7);
  const STEEL = rampFrom([0x222436, 0x40465e, 0x687490, 0x96a2ba, 0xc3cddc, 0xecf2fa], 7);
  const RUBBER = rampFrom([0x120e1c, 0x1e1a2c, 0x2e2a3e, 0x443f54, 0x625c72], 5);
  const GLASS = rampFrom([0x16304a, 0x244c6c, 0x357296, 0x54a0c0, 0x8ad2e2, 0xcaf2f4], 6);
  const LEATHER = rampFrom([0x2a1620, 0x4a2530, 0x6c363a, 0x8f4c44, 0xb46a52, 0xd48c68], 6);
  const LEAF = rampFrom([0x0e201c, 0x1c3e2e, 0x2f5f3c, 0x4e8650, 0x7cae66, 0xb8d488], 6);
  const ROSE = rampFrom([0x4a1e36, 0x7a2e48, 0xb0465a, 0xdc6a6a, 0xf69684, 0xffc4a8], 6);
  const PAPER = rampFrom([0x5e4a4c, 0x927a6a, 0xc4aa8a, 0xe8d4b2, 0xfff2d6, 0xfffcf0], 6);
  const GLOW = rampFrom([0x8a4216, 0xc86a20, 0xf09a34, 0xffc65c, 0xffe598, 0xfff8d8], 6);
  const SKYMINI = rampFrom([0x2a2468, 0x5a347c, 0x9a487e, 0xd06470, 0xf29062, 0xffc47c], 6);
  const RUG = rampFrom([0x2a1a2c, 0x4e2838, 0x7e3a3e, 0xb04e44, 0xd87850, 0xf0a470], 6);
  const MIDBLUE = rampFrom([0x16223e, 0x223a62, 0x355a8a, 0x5282b2, 0x7eb0d2, 0xb8dcf0], 6);
  const RAMPS = [MAG, CREAM, TEAL, MUST, WOOD, WOODD, FLOOR, STEEL, RUBBER, GLASS, LEATHER, LEAF, ROSE, PAPER, GLOW, SKYMINI, RUG, MIDBLUE];
  const PALNAME = 'rvp';

  const LAYERS = [
    { name: 'sky', z: Z.SKY, parallax: PARALLAX.SKY },
    { name: 'play', z: Z.SURFACE, parallax: 1, finish: true },
  ];
  /** @type {any[]} */
  const STAGES = [];
  STAGES.push({
    name: 'rv', paint(ctx) {
      const L = ctx.layers.play, seed = ctx.seed;
      const SK = ctx.layers.sky;
      SK.brush({ z: 1.0, occ: 0 });
      SK.rect(0, 0, W, H, 0xff00ff);

      const surface = (shape, ramp, body, o = {}) => {
        const form = o.form ?? formFlat({ origin: [shape.x, shape.y] });
        const material = { ramp, body, wear: o.wear ?? 0.12, seed: o.seed ?? seed + (shape.x * 7 + shape.y * 13), occ: o.occ ?? 0 };
        if (o.pat) material.pattern = patternOf(o.pat[0], { cell: o.pat[1], seed: o.seed ?? seed + 3, ...(o.pat[2] ?? {}) });
        if (o.light) material.light = o.light;
        if (o.unlit) material.light = { unlit: true };
        if (o.detail !== undefined) material.detail = o.detail;
        paintSurface(L, shape, form, material, { z: o.z ?? Z.PROP, ...(o.ztest !== undefined ? { ztest: o.ztest } : {}) });
      };
      /** flat unlit ink rect for tiny details, bulbs, glints (exact palette tone) */
      const ink = (x, y, w, h, ramp, body, z = 0.40) => {
        const sh = shapeRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
        paintSurface(L, sh, formFlat(), { ramp, body, light: { unlit: true }, occ: 0 }, { z });
      };
      const dot = (cx, cy, r, ramp, body, z = 0.40, form) => {
        const sh = shapeEllipse(cx, cy, r, r);
        const f = form ?? formRound({ of: 'sphere', box: [cx - r, cy - r, r * 2, r * 2] });
        paintSurface(L, sh, f, { ramp, body, occ: 0, seed: seed + 9 }, { z });
      };

      // ============================================================ INTERIOR BACKDROP (128..512, 106..234)
      const IX = 128, IY = 106, IW = 384, IH = 128;
      // ---- ceiling beam
      surface(shapeRect(120, 100, 400, 12), WOODD, 2, { z: 0.52, form: formBevel(shapeRect(120, 100, 400, 12), { width: 2 }), pat: ['boards', [34, 6], { along: 'u' }], occ: 0 });
      // ---- back wood wall (vertical planks)
      surface(shapeRect(IX, IY, IW, 114), WOOD, 4, { z: Z.WALL, form: formFlat({ origin: [IX, IY] }), pat: ['boards', [15, 90], { along: 'v', jitter: 0.35 }], wear: 0.28, occ: 0, seed: seed + 20 });
      // subtle coving shadow near ceiling & side frame posts
      surface(shapeRect(IX, 116, IW, 6), WOODD, 1, { z: 0.545, occ: 0, wear: 0.1 });
      surface(shapeRect(124, 104, 10, 132), WOODD, 3, { z: 0.53, form: formBevel(shapeRect(124, 104, 10, 132), { width: 2 }), occ: 0, pat: ['boards', [22, 8], { along: 'v' }] });
      surface(shapeRect(506, 104, 10, 132), WOODD, 3, { z: 0.53, form: formBevel(shapeRect(506, 104, 10, 132), { width: 2 }), occ: 0, pat: ['boards', [22, 8], { along: 'v' }] });
      // ---- baseboard + floor
      surface(shapeRect(IX, 208, IW, 8), WOODD, 3, { z: 0.535, form: formBevel(shapeRect(IX, 208, IW, 8), { width: 1 }), pat: ['boards', [40, 8], { along: 'u' }], occ: 0 });
      surface(shapeRect(IX, 216, IW, 20), FLOOR, 4, { z: 0.54, form: formFlat({ origin: [IX, 216] }), pat: ['boards', [58, 9], { along: 'u', jitter: 0.4 }], wear: 0.3, occ: 0, seed: seed + 22 });
      surface(shapeRect(IX, 231, IW, 5), WOODD, 1, { z: 0.53, occ: 0, wear: 0.1 });
      // woven kilim runner rug (unlit? lit with occ 0 so lamps touch it; use direct strips)
      surface(shapeRect(206, 219, 232, 13), RUG, 3, { z: 0.50, form: formFlat({ origin: [206, 219] }), pat: ['tiles', [16, 7], { bevel: 1 }], wear: 0.25, occ: 0, seed: seed + 24 });
      surface(shapeRect(206, 219, 232, 2), PAPER, 3, { z: 0.495, occ: 0 });
      surface(shapeRect(206, 230, 232, 2), PAPER, 2, { z: 0.495, occ: 0 });
      // diamonds on rug
      for (let k = 0; k < 11; k++) {
        const cx = 222 + k * 20, cy = 225;
        const d1 = shapePoly([cx, cy - 3, cx + 3, cy, cx, cy + 3, cx - 3, cy]);
        ink(cx - 3, cy - 3, 7, 7, TEAL, 4, 0.492); // base pixel block then overlay diamond pattern via unlit rects
        paintSurface(L, d1, formFlat(), { ramp: k % 2 ? MUST : PAPER, body: k % 2 ? 4 : 3, light: { unlit: true }, occ: 0 }, { z: 0.490 });
        ink(cx - 1, cy - 1, 2, 2, RUG, 1, 0.488);
      }
      // rug fringe
      for (let k = 0; k < 12; k++) { ink(204, 220 + (k % 4) * 3, 2, 1, PAPER, 2, 0.491); ink(438, 220 + (k % 4) * 3, 2, 1, PAPER, 2, 0.491); }

      // ---- string lights across the ceiling (sagging cable + colorful bulbs)
      for (let x = 132; x <= 508; x += 2) {
        const u = (x - 132) / 376;
        const sag = 6 + Math.sin(u * Math.PI) * 5 + 2 * Math.sin(u * Math.PI * 3);
        ink(x, 113 + Math.round(sag), 2, 1, WOODD, 0, 0.50);
      }
      const bulbCols = [3, 4, 5, 3, 4, 5, 3, 4, 5, 3, 4];
      for (let k = 0; k < 11; k++) {
        const u = (k + 0.5) / 11; const bx = Math.round(132 + u * 376); const by = Math.round(113 + 6 + Math.sin(u * Math.PI) * 5 + 2 * Math.sin(u * Math.PI * 3));
        ink(bx, by, 1, 2, WOODD, 0, 0.50);
        const ramp = [GLOW, [ROSE, ROSE], [TEAL, TEAL], GLOW, [MUST, MUST]][k % 5];
        const useRamp = Array.isArray(ramp) ? ramp[0] : ramp; const b = Array.isArray(ramp) ? 3 : 4;
        dot(bx + 0.5, by + 3.2, 2.2, useRamp, b, 0.48);
        ink(bx, by + 2, 1, 1, PAPER, 5, 0.47);
        void bulbCols;
      }

      // ---- pendant lamps (two amber cone shades)
      for (const [lx, ly, r] of [[262, 138, 12], [388, 140, 11]]) {
        for (let yy = 114; yy < ly - 10; yy++) ink(lx, yy, 1, 1, WOODD, 1, 0.54);
        // shade (trapezoid)
        const shade = shapePoly([lx - 4, ly - 11, lx + 4, ly - 11, lx + r, ly - 1, lx - r, ly - 1]);
        surface(shade, MUST, 4, { z: 0.50, form: formBevel(shade, { width: 2 }), occ: 0, wear: 0.1 });
        ink(lx - r + 2, ly - 2, r * 2 - 4, 2, GLOW, 4, 0.485);
        dot(lx, ly + 2, 3.2, GLOW, 5, 0.495);
        ink(lx - 1, ly + 1, 2, 2, PAPER, 5, 0.48);
      }

      // ---- framed sunset painting (center wall below heater: x 236..298, y 146..186)
      {
        const fx = 236, fy = 146, fw = 64, fh = 42;
        surface(shapeRect(fx, fy, fw, fh), MUST, 2, { z: 0.52, form: formBevel(shapeRect(fx, fy, fw, fh), { width: 3 }), occ: 0, pat: ['boards', [18, 4], { along: 'u' }], seed: seed + 33 });
        surface(shapeRect(fx + 4, fy + 4, fw - 8, fh - 8), SKYMINI, 4, { z: 0.515, occ: 0, wear: 0.08 });
        // tiny landscape inside (unlit painting pixels: sky bands, sun, mesas, ground)
        const bands = [[SKYMINI, 1], [SKYMINI, 2], [SKYMINI, 3], [SKYMINI, 4], [SKYMINI, 5], [GLOW, 4], [ROSE, 2]];
        for (let y = fy + 4; y < fy + fh - 4; y++) {
          const row = Math.min(5, Math.floor((y - fy - 4) / 5.2));
          const band = bands[row];
          ink(fx + 4, y, fw - 8, 1, band[0], band[1], 0.512);
        }
        ink(fx + 4, fy + fh - 14, fw - 8, 10, ROSE, 1, 0.511);
        dot(fx + 22, fy + 23, 5, GLOW, 4, 0.51, formFlat());
        // mesa silhouettes
        ink(fx + 6, fy + 28, 22, 4, WOODD, 2, 0.509); ink(fx + 12, fy + 25, 8, 3, WOODD, 2, 0.509);
        ink(fx + 36, fy + 27, 22, 5, WOODD, 1, 0.509); ink(fx + 42, fy + 24, 10, 3, WOODD, 1, 0.509);
        // canvas highlight streak
        ink(fx + 6, fy + 6, 1, 8, PAPER, 4, 0.508); ink(fx + 7, fy + 5, 3, 1, PAPER, 4, 0.508);
      }

      // ---- wall clock (x 338, y 152)
      {
        const cx = 342, cy = 153;
        paintSurface(L, shapeEllipse(cx, cy, 11, 11), formRound({ of: 'sphere', box: [cx - 11, cy - 11, 22, 22] }), { ramp: WOODD, body: 3, occ: 0, seed: seed + 41 }, { z: 0.52 });
        paintSurface(L, shapeEllipse(cx, cy, 8.4, 8.4), formFlat({ origin: [cx, cy] }), { ramp: PAPER, body: 4, wear: 0.08, occ: 0, seed: seed + 42 }, { z: 0.514 });
        for (let k = 0; k < 12; k++) {
          const a = (k * Math.PI) / 6; const rr = k % 3 === 0 ? 6 : 5.4;
          ink(Math.round(cx + Math.cos(a) * rr - 0.5), Math.round(cy + Math.sin(a) * rr - 0.5), 1, 1, WOODD, k % 3 === 0 ? 2 : 3, 0.512);
        }
        // hands ~ 18:02
        for (let k = 0; k < 4; k++) ink(Math.round(cx - k * 0.3), cy - k, 1, 1, WOODD, 0, 0.511);
        for (let k = 0; k < 5; k++) ink(Math.round(cx + k), Math.round(cy - 1 + k * 0.45), 1, 1, WOODD, 0, 0.511);
        ink(cx - 1, cy - 1, 2, 2, MUST, 3, 0.510);
      }

      // ---- shelf with books, radio & plants (x 362..408, y 162..190)
      {
        const sx = 364, sy = 172;
        surface(shapeRect(sx, sy, 46, 4), WOODD, 4, { z: 0.52, form: formBevel(shapeRect(sx, sy, 46, 4), { width: 1 }), occ: 0, pat: ['boards', [14, 4], { along: 'u' }] });
        surface(shapeRect(sx + 3, sy + 4, 2, 5), WOODD, 2, { z: 0.52, occ: 0 }); surface(shapeRect(sx + 41, sy + 4, 2, 5), WOODD, 2, { z: 0.52, occ: 0 });
        // books
        const books = [[sx + 4, 11, TEAL, 4, 4], [sx + 9, 9, ROSE, 4, 5], [sx + 13, 12, MUST, 3, 4], [sx + 18, 10, WOOD, 4, 5], [sx + 22, 8, PAPER, 3, 4]];
        for (const [bx, bh, ramp, body, bw] of books) {
          surface(shapeRect(bx, sy - bh, bw, bh), ramp, body, { z: 0.515, form: formBevel(shapeRect(bx, sy - bh, bw, bh), { width: 1 }), occ: 0, wear: 0.15 });
          ink(bx + 1, sy - bh + 2, bw - 2, 1, PAPER, 4, 0.514);
        }
        // little radio
        surface(shapeRect(sx + 27, sy - 9, 15, 9), STEEL, 3, { z: 0.512, form: formBevel(shapeRect(sx + 27, sy - 9, 15, 9), { width: 1 }), occ: 0 });
        dot(sx + 31, sy - 4.5, 2.4, WOODD, 1, 0.51, formFlat());
        ink(sx + 35, sy - 7, 5, 1, MUST, 4, 0.508); ink(sx + 35, sy - 5, 4, 1, WOODD, 2, 0.508);
        // potted plant on top
        surface(shapeRect(sx + 44, sy - 6, 6, 6), MUST, 3, { z: 0.512, form: formBevel(shapeRect(sx + 44, sy - 6, 6, 6), { width: 1 }), occ: 0 });
        paintSurface(L, shapeEllipse(sx + 47, sy - 11, 6, 5), formFlat(), { ramp: LEAF, body: 3, pattern: patternOf('scales', { cell: [4, 3], seed: seed + 51 }), occ: 0, seed: seed + 51 }, { z: 0.51 });
        ink(sx + 45, sy - 14, 4, 1, LEAF, 4, 0.508); ink(sx + 49, sy - 12, 3, 1, LEAF, 5, 0.508);
      }

      // ---- hanging plants (macrame) at left of window & beside right window
      for (const [hx, hy, len] of [[178, 108, 26], [456, 108, 24], [132, 142, 0]]) {
        if (len > 0) {
          for (let k = 0; k < len; k++) {
            ink(hx, hy + k, 1, 1, PAPER, 2, 0.50);
            if (k > len * 0.45 && k % 3 === 0) { ink(hx - 1, hy + k, 1, 2, LEAF, 3, 0.49); ink(hx + 1, hy + k + 1, 1, 2, LEAF, 4, 0.49); }
          }
          surface(shapePoly([hx - 3, hy + len - 4, hx + 4, hy + len - 4, hx + 2, hy + len + 2, hx - 1, hy + len + 2]), MUST, 3, { z: 0.495, form: formBevel(shapePoly([hx - 3, hy + len - 4, hx + 4, hy + len - 4, hx + 2, hy + len + 2, hx - 1, hy + len + 2]), { width: 1 }), occ: 0 });
          for (let k = 0; k < 4; k++) ink(hx - 2 + k, hy + len - 5 - (k % 2), 2, 2, LEAF, 4, 0.49);
        }
      }
      // ---- photo postcards & pennant string (right of clock, below heater-right)
      for (const [px_, py_, pw, ph, rot, ramp, body] of [[386, 182, 11, 13, 0, MIDBLUE, 3], [400, 180, 10, 12, 0, PAPER, 3], [412, 184, 12, 10, 0, ROSE, 3], [358, 192, 10, 12, 0, PAPER, 2]]) {
        surface(shapeRect(px_, py_, pw, ph), PAPER, 4, { z: 0.52, form: formBevel(shapeRect(px_, py_, pw, ph), { width: 1 }), occ: 0, wear: 0.08, seed: seed + px_ });
        ink(px_ + 1, py_ + 1, pw - 2, ph - 5, ramp, body, 0.515);
        ink(px_ + 1, py_ + ph - 3, pw - 2, 1, WOODD, 3, 0.515);
        ink(px_ + Math.floor(pw / 2) - 1, py_ - 1, 2, 2, MUST, 4, 0.514); // pin
        void rot; void ph;
      }
      // small shelf left of painting (below left window): jar & cup & tiny plant
      {
        const sx = 138, sy = 158;
        surface(shapeRect(sx, sy, 40, 3), WOODD, 4, { z: 0.52, form: formBevel(shapeRect(sx, sy, 40, 3), { width: 1 }), occ: 0, pat: ['boards', [12, 3], { along: 'u' }] });
        surface(shapeRect(sx + 4, sy - 9, 6, 9), GLASS, 3, { z: 0.512, form: formRound({ of: 'cylinder', box: [sx + 4, sy - 9, 6, 9] }), occ: 0, light: { transl: 0.3 }, wear: 0.1 });
        ink(sx + 4, sy - 10, 6, 2, WOOD, 4, 0.510);
        surface(shapeRect(sx + 14, sy - 6, 6, 6), PAPER, 3, { z: 0.512, form: formRound({ of: 'cylinder', box: [sx + 14, sy - 6, 6, 6] }), occ: 0 });
        ink(sx + 13, sy - 5, 2, 3, PAPER, 3, 0.51); // cup handle
        surface(shapeRect(sx + 25, sy - 5, 6, 5), MUST, 3, { z: 0.512, form: formBevel(shapeRect(sx + 25, sy - 5, 6, 5), { width: 1 }), occ: 0 });
        paintSurface(L, shapeEllipse(sx + 28, sy - 9, 5, 4.4), formFlat(), { ramp: LEAF, body: 3, pattern: patternOf('scales', { cell: [4, 3], seed: seed + 61 }), occ: 0, seed: seed + 61 }, { z: 0.51 });
      }
      // ---- wall trim / corner nicks: inner frame top strip & bottom sill occluder-free
      surface(shapeRect(IX, IY, IW, 6), WOODD, 2, { z: 0.515, form: formBevel(shapeRect(IX, IY, IW, 6), { width: 1 }), occ: 255, pat: ['boards', [40, 6], { along: 'u' }] });
      // NOTE: top strip occ 255 would block lights? it is a thin beam above lights, fine, but z .515 nearer than wall; lamps hang at 0.49 so unaffected.

      // ============================================================ EXTERIOR SHELL
      // body silhouette polygon (rounded retro motorhome)
      const bodyPts = [128, 66, 492, 62, 522, 68, 548, 82, 566, 102, 574, 128, 576, 186, 574, 232, 564, 250, 548, 256, 132, 256, 112, 248, 102, 228, 98, 196, 98, 100, 106, 78];
      let body = shapePoly(bodyPts);
      // round corners with ellipses (rear top & bottom, front bottom)
      body = shapeOp(body, shapeEllipse(120, 82, 26, 26), 'or');
      body = shapeOp(body, shapeEllipse(122, 242, 30, 26), 'or');
      body = shapeOp(body, shapeEllipse(548, 242, 30, 26), 'or');
      body = shapeOp(body, shapeEllipse(532, 78, 44, 22), 'or');
      body = shapeOp(body, shapeEllipse(150, 70, 36, 18), 'or');
      // cut the flat roof bottom slightly irregular? keep clean silhouette
      const hole = shapeRect(IX, IY, IW, IH);
      const shell = shapeOp(body, hole, 'sub');
      // interior clip border (painted behind shell edges) - dark inner frame to hide seams
      surface(shapeRect(126, 104, 388, 132), WOODD, 1, { z: 0.532, occ: 0 });

      // ---- cream main body (formBevel gives rounded painted-metal slab)
      surface(shell, CREAM, 4, { z: 0.49, form: formBevel(shell, { width: 5 }), wear: 0.16, occ: OCC_CAST, seed: seed + 70 });
      // top roof sunlit strip
      const roofBand = shapeOp(shell, shapeRect(0, 60, W, 13), 'and');
      surface(roofBand, CREAM, 5, { z: 0.487, form: formFlat(), occ: 0, wear: 0.08 });
      // cream lower shade line above the stripe
      const shadeBand = shapeOp(shell, shapeRect(0, 188, W, 8), 'and');
      surface(shadeBand, CREAM, 3, { z: 0.488, form: formFlat(), occ: 0, wear: 0.12 });
      // ---- retro two-tone: teal lower body (y 196..256) clipped to shell
      const lower = shapeOp(shell, shapeRect(0, 196, W, 90), 'and');
      surface(lower, TEAL, 3, { z: 0.486, form: formBevel(lower, { width: 2 }), wear: 0.2, occ: 0, seed: seed + 72 });
      // teal top highlight & bottom shade
      surface(shapeOp(shell, shapeRect(0, 196, W, 3), 'and'), TEAL, 5, { z: 0.484, occ: 0, wear: 0.08 });
      surface(shapeOp(shell, shapeRect(0, 247, W, 12), 'and'), TEAL, 1, { z: 0.484, occ: 0, wear: 0.15 });
      // mustard pin stripes
      surface(shapeOp(shell, shapeRect(111, 190, 448, 5), 'and'), MUST, 4, { z: 0.482, occ: 0, wear: 0.15 });
      surface(shapeOp(shell, shapeRect(111, 185, 448, 2), 'and'), CREAM, 2, { z: 0.482, occ: 0, wear: 0.1 });

      // ---- retro wave/sunrise decal on the teal band below interior (x 150..250) and on cab door (x 520..556)
      const decal1 = shapeOp(shapeOp(shell, shapeRect(140, 222, 110, 34), 'and'), shapePoly([140, 240, 170, 230, 200, 238, 230, 228, 250, 234, 250, 256, 140, 256]), 'and');
      surface(decal1, CREAM, 4, { z: 0.481, occ: 0, wear: 0.2 });
      const decal2 = shapeOp(decal1, shapeRect(140, 234, 110, 30), 'and');
      surface(decal2, MUST, 4, { z: 0.480, occ: 0, wear: 0.15 });
      // little sun emblem on rear & cab door
      for (const [cx, cy, r] of [[124, 222, 7], [540, 218, 8]]) {
        surface(shapeEllipse(cx, cy, r, r), MUST, 4, { z: 0.479, form: formFlat(), occ: 0, wear: 0.1 });
        surface(shapeEllipse(cx, cy, r - 3, r - 3), CREAM, 4, { z: 0.478, form: formFlat(), occ: 0 });
      }

      // ---- roof luggage rack & props
      // rack rails & legs
      const leg = (x, y, w, h, ramp, body, z = 0.46, o = {}) => surface(shapeRect(x, y, w, h), ramp, body, { z, form: formBevel(shapeRect(x, y, w, h), { width: 1 }), occ: OCC_CAST, ...o });
      for (const px_ of [146, 200, 256, 312, 342]) leg(px_, 52, 3, 15, STEEL, 3, 0.462);
      leg(140, 53, 216, 4, WOODD, 3, 0.46, { pat: ['boards', [24, 4], { along: 'u' }] });
      leg(140, 61, 216, 3, WOODD, 2, 0.461);
      // big leather suitcase
      surface(shapeRect(150, 30, 66, 32), LEATHER, 3, { z: 0.455, form: formBevel(shapeRect(150, 30, 66, 32), { width: 3 }), occ: OCC_CAST, pat: ['panels', [30, 26]], wear: 0.22, seed: seed + 81 });
      leg(150, 30, 66, 3, LEATHER, 5, 0.452, { occ: 0 });
      leg(172, 28, 22, 4, MUST, 2, 0.44, { occ: OCC_CAST }); // handle
      leg(168, 30, 5, 32, WOODD, 2, 0.448, { occ: 0 }); leg(194, 30, 5, 32, WOODD, 2, 0.448, { occ: 0 });
      leg(168, 44, 5, 4, GLOW, 3, 0.445, { occ: 0 }); leg(194, 44, 5, 4, GLOW, 3, 0.445, { occ: 0 });
      // teal cooler with cream lid
      surface(shapeRect(220, 38, 42, 24), TEAL, 4, { z: 0.456, form: formBevel(shapeRect(220, 38, 42, 24), { width: 2 }), occ: OCC_CAST, wear: 0.15, seed: seed + 82 });
      leg(218, 36, 46, 6, CREAM, 5, 0.453, { occ: OCC_CAST });
      leg(232, 34, 18, 2, STEEL, 4, 0.45); leg(238, 44, 6, 4, STEEL, 4, 0.45); leg(238, 44, 6, 1, STEEL, 5, 0.448);
      // rolled striped blanket/tarp
      const roll = shapeRect(266, 38, 58, 22);
      paintSurface(L, roll, formRound({ of: 'cylinderX', box: [266, 38, 58, 22] }), { ramp: CREAM, body: 4, wear: 0.2, occ: OCC_CAST, seed: seed + 83 }, { z: 0.456 });
      for (const sx of [276, 292, 308]) surface(shapeOp(roll, shapeRect(sx, 38, 6, 22), 'and'), sx === 292 ? TEAL : MUST, 3, { z: 0.454, form: formRound({ of: 'cylinderX', box: [266, 38, 58, 22] }), occ: 0, wear: 0.1 });
      // end spiral of the roll
      surface(shapeEllipse(267, 49, 4, 10), CREAM, 3, { z: 0.452, form: formFlat(), occ: 0 });
      surface(shapeEllipse(267, 49, 2, 5), WOOD, 3, { z: 0.451, form: formFlat(), occ: 0 });
      // wooden crate + potted vine on the rack end
      surface(shapeRect(328, 40, 28, 22), WOOD, 4, { z: 0.456, form: formBevel(shapeRect(328, 40, 28, 22), { width: 2 }), occ: OCC_CAST, pat: ['boards', [14, 7], { along: 'u' }], wear: 0.25, seed: seed + 84 });
      leg(328, 49, 28, 2, WOODD, 2, 0.454, { occ: 0 });
      surface(shapeEllipse(358, 38, 7, 6), LEAF, 3, { z: 0.45, form: formFlat(), occ: 0, wear: 0.15 });
      ink(355, 34, 5, 2, LEAF, 4, 0.448); ink(361, 38, 3, 2, LEAF, 5, 0.448); ink(351, 40, 3, 2, LEAF, 2, 0.448);
      leg(352, 42, 11, 9, MUST, 3, 0.452);
      // trailing vine down roof overhang
      for (let k = 0; k < 6; k++) { ink(360 + (k % 2), 50 + k * 3, 2, 2, LEAF, 3 + (k % 2), 0.44); ink(357 - (k % 2), 54 + k * 4, 2, 2, LEAF, 2, 0.44); }

      // ---- solar panel (tilted, dark blue cells + chrome frame)
      {
        const panel = shapePoly([364, 62, 376, 44, 452, 44, 444, 62]);
        surface(panel, MIDBLUE, 2, { z: 0.457, form: formPlane({ origin: [364, 62], axes: [1, 0, 0.6, -0.9], normal: [0, -0.85] }), pat: ['panels', [10, 6], { bevel: 1 }], wear: 0.1, occ: OCC_CAST, seed: seed + 86, light: { gloss: 0.6 } });
        for (let k = 0; k < 4; k++) ink(380 + k * 17, 46 + k * 0.5, 1, 14, STEEL, 3, 0.455);
        ink(372, 51, 68, 1, STEEL, 4, 0.455);
        leg(372, 61, 4, 6, STEEL, 3, 0.458); leg(444, 61, 4, 6, STEEL, 3, 0.458);
        ink(386, 45, 12, 2, GLASS, 5, 0.452); // glint
      }
      // ---- roof AC / vent unit + turbine mast (blades drawn in game at local 156,-134 = screen 476,36)
      surface(shapeRect(466, 48, 38, 18), CREAM, 4, { z: 0.457, form: formBevel(shapeRect(466, 48, 38, 18), { width: 2 }), occ: OCC_CAST, wear: 0.15, seed: seed + 87 });
      leg(468, 52, 34, 8, STEEL, 2, 0.454, { occ: 0, pat: ['panels', [5, 4]] });
      for (let k = 0; k < 4; k++) ink(470 + k * 8, 54, 4, 1, RUBBER, 1, 0.452);
      leg(474, 42, 6, 8, STEEL, 3, 0.458); leg(473, 40, 8, 3, STEEL, 4, 0.456);
      // front roof clearance lights
      for (let k = 0; k < 4; k++) ink(510 + k * 11, 66 + k * 1.5, 4, 2, MUST, 4, 0.485);

      // ---- rear ladder + jerrycan + tail light + bumper/plate
      for (const lx of [88, 97]) leg(lx, 118, 3, 132, STEEL, 3, 0.47, { occ: OCC_CAST, wear: 0.2 });
      for (let y = 126; y < 250; y += 12) leg(88, y, 12, 2, STEEL, 4, 0.469, { occ: OCC_CAST });
      // jerrycan strapped
      surface(shapeRect(86, 176, 12, 20), MUST, 3, { z: 0.468, form: formBevel(shapeRect(86, 176, 12, 20), { width: 2 }), occ: OCC_CAST, wear: 0.2, seed: seed + 91 });
      ink(88, 180, 8, 1, MUST, 5, 0.466); ink(90, 173, 4, 4, STEEL, 3, 0.466);
      // tail light
      surface(shapeRect(101, 210, 8, 18), ROSE, 3, { z: 0.48, form: formBevel(shapeRect(101, 210, 8, 18), { width: 2 }), occ: 0 });
      ink(102, 212, 6, 4, ROSE, 5, 0.478); ink(102, 219, 6, 4, MUST, 4, 0.478);
      // rear bumper & plate
      leg(82, 250, 42, 11, STEEL, 3, 0.475, { occ: OCC_CAST, wear: 0.25 });
      leg(83, 251, 40, 2, STEEL, 5, 0.472, { occ: 0 });
      surface(shapeRect(100, 238, 24, 14), PAPER, 4, { z: 0.481, form: formBevel(shapeRect(100, 238, 24, 14), { width: 1 }), occ: 0, wear: 0.08 });
      ink(104, 243, 5, 5, MUST, 4, 0.48, formFlat()); ink(116, 242, 5, 1, WOODD, 2, 0.48); ink(116, 245, 4, 1, WOODD, 2, 0.48); ink(116, 248, 5, 1, WOODD, 2, 0.48);

      // ---- cab side window (x 520..552, y 118..164) glass + curtains + frame
      {
        const wx = 520, wy = 116, ww = 34, wh = 48;
        leg(wx - 2, wy - 2, ww + 4, wh + 4, STEEL, 3, 0.47, { occ: OCC_CAST });
        surface(shapeRect(wx, wy, ww, wh), GLASS, 3, { z: 0.465, form: formBevel(shapeRect(wx, wy, ww, wh), { width: 2 }), occ: 0, light: { gloss: 0.7, reflect: 0.15 }, wear: 0.1, seed: seed + 95 });
        // curtains (cream valance with folds) top third
        for (let k = 0; k < 3; k++) surface(shapeRect(wx + 2 + k * 10, wy + 2, 9, 11 - (k % 2) * 2), CREAM, 4, { z: 0.462, form: formRidged(formFlat(), { along: 'v', period: 4, profile: 'round' }), occ: 0, wear: 0.1 });
        // glass glints
        ink(wx + 5, wy + 16, 2, 14, GLASS, 5, 0.46); ink(wx + 8, wy + 14, 1, 8, PAPER, 3, 0.46);
        ink(wx + 22, wy + 28, 7, 2, GLASS, 2, 0.46);
        // chrome divider
        leg(wx + ww / 2 - 1, wy + 12, 2, wh - 14, STEEL, 4, 0.458, { occ: 0 });
      }
      // ---- windshield (front slanted glass)
      {
        const ws = shapePoly([552, 90, 570, 108, 574, 168, 558, 158]);
        leg(548, 88, 26, 84, STEEL, 3, 0.47, { occ: OCC_CAST });
        surface(ws, GLASS, 3, { z: 0.465, form: formPlane({ origin: [552, 90], axes: [0.4, 1, 0.9, 0.1], normal: [0.7, 0.2] }), occ: 0, light: { gloss: 0.8 }, wear: 0.1, seed: seed + 97 });
        ink(560, 96, 2, 26, GLASS, 5, 0.46); ink(557, 118, 2, 16, GLASS, 4, 0.46); ink(566, 108, 1, 28, PAPER, 3, 0.46);
        leg(548, 164, 30, 4, STEEL, 4, 0.468, { occ: 0 }); // wiper/sill
      }
      // ---- front cab door seam, handle, mirror, grille, headlight, bumper
      for (let y = 170; y < 250; y += 4) ink(518, y, 1, 3, CREAM, 2, 0.482);
      ink(514, 170, 4, 1, CREAM, 2, 0.482); ink(518, 170, 1, 2, CREAM, 2, 0.482);
      leg(530, 186, 18, 5, STEEL, 4, 0.478, { occ: 0, }); ink(532, 187, 12, 1, STEEL, 5, 0.476);
      // mirror
      leg(548, 116, 10, 3, STEEL, 3, 0.46, { occ: OCC_CAST }); leg(556, 106, 12, 18, CREAM, 4, 0.455, { occ: OCC_CAST }); ink(558, 108, 8, 12, GLASS, 2, 0.452); ink(560, 110, 3, 3, GLASS, 5, 0.45);
      // grille slats
      for (let k = 0; k < 4; k++) leg(552, 198 + k * 6, 16, 3, STEEL, 1, 0.476, { occ: 0 });
      // round headlight
      surface(shapeEllipse(560, 230, 8, 8), STEEL, 4, { z: 0.47, form: formRound({ of: 'sphere', box: [552, 222, 16, 16] }), occ: 0 });
      surface(shapeEllipse(560, 230, 5.4, 5.4), GLOW, 4, { z: 0.468, form: formRound({ of: 'sphere', box: [555, 225, 11, 11] }), occ: 0 });
      ink(558, 227, 2, 2, PAPER, 5, 0.466);
      // indicator
      surface(shapeRect(564, 241, 8, 4), MUST, 4, { z: 0.47, form: formBevel(shapeRect(564, 241, 8, 4), { width: 1 }), occ: 0 });
      // front bumper & tow hook
      leg(548, 250, 36, 11, STEEL, 3, 0.465, { occ: OCC_CAST, wear: 0.25 });
      leg(549, 251, 34, 2, STEEL, 5, 0.462, { occ: 0 });
      leg(556, 256, 6, 7, STEEL, 2, 0.46, { occ: OCC_CAST }); leg(570, 258, 8, 5, STEEL, 2, 0.46, { occ: OCC_CAST });

      // ---- panel seams, rivets, roof trim, door seams on shell
      for (let x = 132; x < 556; x += 26) ink(x, 188, 1, 2, CREAM, 2, 0.483);
      for (let y = 214; y < 246; y += 9) ink(112, y, 1, 2, TEAL, 1, 0.483);
      // thin chrome trim line along roof edge
      const trim = shapeOp(shell, shapeRect(0, 74, W, 3), 'and');
      surface(trim, CREAM, 5, { z: 0.481, occ: 0, wear: 0.1 });
      ink(120, 78, 280, 1, CREAM, 5, 0.48);
      // panel line just above teal band
      ink(108, 184, 442, 1, CREAM, 2, 0.48);

      // ---- wheel wells & fender lips (wheel centers 179,257 and 486,257 radius 27 arch)
      for (const [wx, wy] of [[179, 257], [486, 257]]) {
        const well = shapeEllipse(wx, wy, 27, 27);
        paintSurface(L, shapeOp(well, shell, 'and'), formRound({ of: 'cylinder', box: [wx - 27, wy - 27, 54, 54], tilt: [0.2, -0.3] }), { ramp: RUBBER, body: 1, occ: 0, wear: 0.2, seed: seed + 101 }, { z: 0.478 });
        // fender lip (ring) clipped to shell
        const lip = shapeOp(shapeEllipse(wx, wy, 32, 32), shapeEllipse(wx, wy, 27, 27), 'sub');
        paintSurface(L, shapeOp(lip, shell, 'and'), formFlat(), { ramp: TEAL, body: 5, occ: 0, wear: 0.12, seed: seed + wx }, { z: 0.477 });
      }
      // under-skirt chassis shadow line
      const under = shapeOp(shell, shapeRect(0, 253, W, 8), 'and');
      surface(under, WOODD, 0, { z: 0.476, occ: 0, wear: 0.1 });
      // subtle dust/wear at the very bottom of the teal band
      for (let i = 0; i < 60; i++) {
        const dx = 130 + Math.round(hash1(i, seed + 111) * 420); const dy = 244 + Math.round(hash1(i + 50, seed + 111) * 0) + (i % 3);
        ink(dx, 246 + (i % 4), 2 + (i % 3), 1, MUST, 2, 0.475);
      }
      // soft top highlight arc on roof
      surface(shapeOp(shell, shapeRect(150, 64, 320, 4), 'and'), CREAM, 5, { z: 0.480, form: formFlat(), occ: 0, wear: 0.05 });
      // roof rack shadows: dark pixels under luggage feet
      leg(160, 63, 46, 2, WOODD, 1, 0.478, { occ: 0 }); leg(228, 63, 34, 2, WOODD, 1, 0.478, { occ: 0 }); leg(276, 63, 40, 2, WOODD, 1, 0.478, { occ: 0 });
    },
  });

  const LAMP_C = hexToLinear(0xffb264);
  const LIT = mixRamps([WOOD.slice(3, 7), CREAM.slice(3, 7), FLOOR.slice(2, 6), RUG.slice(2, 5)],
    [0.55, 1].map((u) => LAMP_C.map((c) => c * u * 2.2 * 1.25)), { fill: [0.30, 0.22, 0.28], steps: 5 });
  registerPalette(PALNAME, buildPalette({ ramps: [...RAMPS, ...LIT] }));
  const ENV = {
    palette: PALNAME,
    sky: { top: hexToLinear(0xff00ff), bottom: hexToLinear(0xff00ff) },
    ambient: { near: [0.42, 0.31, 0.38], far: [0.52, 0.39, 0.45] },
    sun: { dir: [-0.5, 0.62], color: [1.0, 0.74, 0.52], intensity: 0.95 },
    gi: { sky: [0.10, 0.08, 0.14], skyBelow: 0.1 },
    fog: { near: [0, 0, 0], far: [0, 0, 0], start: 1.2 },
    bloom: { threshold: 2.0, intensity: 0, radius: 0, halo: 0 },
    lights: { wobble: 0, dither: 0.03, pool: { min: 0.2 } },
    shafts: undefined,
    grade: { dither: 0.07, ditherFar: 0 },
    litClamp: 0.9, emissiveGain: 0.3, toe: [0, 0, 0, 1],
  };
  const LIGHTS = [
    { name: 'cabinA', x: 262, y: 148, color: hexToLinear(0xffb264), intensity: 1.5, radius: 170, kind: 'point', soft: true, gi: 1.0 },
    { name: 'cabinB', x: 388, y: 150, color: hexToLinear(0xffb264), intensity: 1.35, radius: 165, kind: 'point', soft: true, gi: 1.0 },
    { name: 'fill', x: 320, y: 170, color: hexToLinear(0xffc078), intensity: 0.55, radius: 220, kind: 'point', soft: true, gi: 0.6 },
  ];
  let BAKED = null;
  const scene = (/** @type {any} */ app) => ({
    camera: { x: 0, y: 0 },
    enter() {
      BAKED = bakeScene({ seed: 20261218, view: [W, H], layers: LAYERS, stages: STAGES });
      app.renderer?.setEnvironment(ENV);
      app.renderer?.preloadPalette(PALNAME);
      app.setLayers(BAKED.layers);
    },
    render(/** @type {any} */ r) { for (const l of LIGHTS) r.addLight(l); },
    inspect: () => ({ plate: 'rv' }),
    boxes: () => [],
  });
  return { scene, ENV };
}
