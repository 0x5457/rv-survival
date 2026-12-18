// Read-only pixel renderer: draws WorldState into a 640×360 buffer with blockout pixel art, lighting, particles & hit regions.
// This module never mutates the simulation: it only consumes WorldState / selectors and presentation options.
import { VIEW_W, VIEW_H, PX_PER_M, BIT_N, BIT_E, BIT_S, BIT_W } from '../core/constants';
import { cellIdx, cellX, cellY, clamp, lerp } from '../core/grid-utils';
import type { WorldState, MachineInstance, DomainEvent, TaskKind } from '../core/types';
import {
  getValves, getBreaker, getTemps, getPowerSummary, getResources, getPipeSummary, getCrewViews, getFires,
  findMachineByKind, sampleRoad,
} from '../core/selectors';

type Ctx = CanvasRenderingContext2D;
type RGB = [number, number, number];

const rgb = (c: RGB, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const R = (v: number): number => Math.round(v);
/** Vertical screen (buffer px) offset of the vehicle origin / camera anchor. */
const VIEW_OY = 170;

function px(ctx: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(R(x), R(y), Math.max(0, R(w)), Math.max(0, R(h)));
}

function circlePx(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  cx = R(cx);
  cy = R(cy);
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.floor(Math.sqrt(r * r - dy * dy));
    ctx.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
  }
}

function ringPx(ctx: Ctx, cx: number, cy: number, r: number, color: string): void {
  cx = R(cx);
  cy = R(cy);
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    ctx.fillRect(cx - w, cy + dy, 1, 1);
    ctx.fillRect(cx + w, cy + dy, 1, 1);
  }
}

function strokeLine(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, width: number, color: string, dash?: number[]): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(dash ?? []);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  if (dash) ctx.setLineDash([]);
}

function textPx(ctx: Ctx, text: string, x: number, y: number, color: string, size = 8, align: CanvasTextAlign = 'center'): void {
  ctx.font = `bold ${size}px "Courier New", monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(12,10,18,0.85)';
  ctx.fillText(text, R(x) + 1, R(y) + 1);
  ctx.fillStyle = color;
  ctx.fillText(text, R(x), R(y));
}

// ------------------------------------------------------------------ types
export interface HitRegion {
  kind: 'machine' | 'ballast' | 'breaker' | 'valve';
  id: string;
  numId: number;
  label: string;
  sub: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RenderOptions {
  alpha: number;
  dtReal: number;
  dtSim: number;
  selectedItemId: number;
  hoverBufX: number;
  hoverBufY: number;
  debug: boolean;
  heatView: boolean;
}

interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
  size: number; color: string; grav: number; kind: 'drop' | 'spark' | 'smoke' | 'ember' | 'dust' | 'snow' | 'steam';
}

interface SnowFlake { x: number; y: number; sp: number; ph: number; sz: number; }

interface Pose {
  vx: number; vy: number; theta: number; cosT: number; sinT: number;
  camX: number; camY: number; vScreenX: number; vScreenY: number;
}

const MACHINE_LABELS: Record<string, string> = {
  engine: '引擎', fuelTank: '燃油箱', battery: '电池组', radiator: '散热器', cabinHeater: '暖风换热器',
  waterTank: '净水箱', wasteTank: '废水箱', pump: '生活水泵', breaker: '主断路器 K', junctionBox: '接线盒',
  light: '车灯', faucet: '水龙头',
};

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: Ctx;

  private particles: Particle[] = [];
  private arcs: { cell: number; ttl: number; seed: number }[] = [];
  private shake = 0;
  private flickerT = 0;
  private camX: number | null = null;
  private camY: number | null = null;
  private prevVeh: { x: number; y: number; theta: number } | null = null;
  private prevCrew: Record<number, { x: number; y: number }> = {};
  private fxRng = 0x1234abcd;
  private leakAcc = 0;
  private smokeAcc = 0;
  private emberAcc = 0;
  private snow: SnowFlake[] | null = null;
  private hitRegions: HitRegion[] = [];
  private tooltip: { x: number; y: number; title: string; sub: string } | null = null;
  private cur: Pose = { vx: 0, vy: 0, theta: 0, cosT: 1, sinT: 0, camX: 0, camY: 0, vScreenX: 320, vScreenY: VIEW_OY };
  private alpha = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2D context unavailable');
    this.ctx = c;
    this.ctx.imageSmoothingEnabled = false;
  }

  reset(): void {
    this.particles = [];
    this.arcs = [];
    this.shake = 0;
    this.flickerT = 0;
    this.camX = null;
    this.camY = null;
    this.prevVeh = null;
    this.prevCrew = {};
    this.snow = null;
    this.hitRegions = [];
  }

  /** Jump presentation caches to the current sim state (after loading a save / dev fast-forward). */
  snapCamera(world: WorldState): void {
    const v = world.vehicle;
    this.camX = v.x;
    this.camY = sampleRoad(world, v.x).y + 1.70;
    this.prevVeh = { x: v.x, y: v.y, theta: v.theta };
    const pc: Record<number, { x: number; y: number }> = {};
    for (const c of world.crew) if (c) pc[c.id] = { x: c.pos.x, y: c.pos.y };
    this.prevCrew = pc;
  }

  /** Capture previous transforms before a sim step so render() can interpolate. */
  capturePrev(world: WorldState): void {
    const v = world.vehicle;
    this.prevVeh = { x: v.x, y: v.y, theta: v.theta };
    const pc: Record<number, { x: number; y: number }> = {};
    for (const c of world.crew) if (c) pc[c.id] = { x: c.pos.x, y: c.pos.y };
    this.prevCrew = pc;
  }

  private rand(): number {
    let t = (this.fxRng = (this.fxRng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private cellToI(cell: number): { ix: number; iy: number } {
    return { ix: cellX(cell, 12) * 32 + 16, iy: (3 - cellY(cell, 12)) * 32 + 16 };
  }

  private sp(kind: Particle['kind'], ix: number, iy: number, vx: number, vy: number, life: number, color: string, size: number, grav: number): void {
    if (this.particles.length > 360) return;
    this.particles.push({ x: ix, y: iy, vx, vy, life, max: life, size, color, grav, kind });
  }

  private spawnCellBurst(cell: number, kind: Particle['kind'], count: number, speed: number, life: number, color: string, size: number, grav: number, upBias = 0): void {
    const { ix, iy } = this.cellToI(cell);
    for (let i = 0; i < count; i++) {
      const a = this.rand() * Math.PI * 2;
      const s = speed * (0.35 + this.rand() * 0.8);
      this.sp(kind, ix + (this.rand() - 0.5) * 12, iy + (this.rand() - 0.5) * 10, Math.cos(a) * s, Math.sin(a) * s - upBias, life * (0.6 + this.rand() * 0.7), color, size + Math.round(this.rand()), grav);
    }
  }

  pushEvents(events: DomainEvent[], world: WorldState): void {
    for (const e of events) {
      switch (e.type) {
        case 'pipeBurst':
          this.shake = Math.max(this.shake, 5);
          this.spawnCellBurst(e.cell, 'drop', 16, 70, 0.7, '#8fd4f2', 1, 260);
          break;
        case 'pipeLeakStarted':
          this.spawnCellBurst(e.cell, 'drop', 6, 40, 0.5, '#8fd4f2', 1, 260);
          break;
        case 'shortCircuit':
          this.arcs.push({ cell: e.cell, ttl: 0.3, seed: Math.floor(this.rand() * 9999) });
          this.shake = Math.max(this.shake, 3);
          this.spawnCellBurst(e.cell, 'spark', 10, 90, 0.4, '#fff2a8', 1, 180);
          break;
        case 'breakerTripped':
          this.flickerT = 0.85;
          this.shake = Math.max(this.shake, 2);
          {
            const br = findMachineByKind(world, 'breaker');
            if (br) this.spawnCellBurst(cellIdx(br.x, br.y, 12), 'spark', 5, 50, 0.3, '#ffd27a', 1, 160);
          }
          break;
        case 'breakerChanged':
          this.flickerT = Math.max(this.flickerT, 0.3);
          break;
        case 'fireStarted':
          this.spawnCellBurst(e.cell, 'smoke', 6, 22, 1.4, '#4b4652', 3, -18, 14);
          this.shake = Math.max(this.shake, 1.5);
          break;
        case 'fireOut':
          this.spawnCellBurst(e.cell, 'steam', 6, 18, 1.1, '#d9dee8', 2, -22, 16);
          break;
        case 'ballastMoved':
          this.spawnCellBurst(e.cell, 'dust', 8, 26, 0.6, '#cbbfa6', 1, -4, 6);
          break;
        case 'pumpFinished':
          this.spawnCellBurst(cellIdx(1, 1, 12), 'drop', 10, 30, 0.6, '#8fd4f2', 1, 240);
          break;
        default:
          break;
      }
    }
  }

  /** Hit test in 640×360 buffer coordinates. Returns the topmost region (valves/breaker/ballast take priority). */
  hitTest(bufX: number, bufY: number): HitRegion | null {
    for (let i = this.hitRegions.length - 1; i >= 0; i--) {
      const r = this.hitRegions[i];
      if (bufX >= r.x - r.w / 2 && bufX <= r.x + r.w / 2 && bufY >= r.y - r.h / 2 && bufY <= r.y + r.h / 2) return r;
    }
    return null;
  }

  getTooltip(): { x: number; y: number; title: string; sub: string } | null {
    return this.tooltip;
  }

  /** Convert buffer coordinates to a chassis-local cell (for ballast placement). */
  bufferToCell(bufX: number, bufY: number): number {
    const c = this.cur;
    const wx = c.camX + (bufX - 320) / PX_PER_M;
    const wy = c.camY - (bufY - VIEW_OY) / PX_PER_M;
    const dx = wx - c.vx;
    const dy = wy - c.vy;
    const lx = dx * c.cosT + dy * c.sinT; // chassis-local meters
    const ly = -dx * c.sinT + dy * c.cosT;
    const cx = Math.floor(lx / 0.5 + 6);
    const cy = Math.floor(ly / 0.5 + 2);
    if (cx < 0 || cy < 0 || cx >= 12 || cy >= 4) return -1;
    return cellIdx(cx, cy, 12);
  }

  // ------------------------------------------------------------------ main render
  render(world: WorldState, opts: RenderOptions): void {
    const ctx = this.ctx;
    const veh = world.vehicle;
    const alpha = opts.alpha;
    this.alpha = alpha;
    let vx = veh.x, vy = veh.y, theta = veh.theta;
    if (this.prevVeh && alpha > 1e-4) {
      vx = lerp(this.prevVeh.x, veh.x, alpha);
      vy = lerp(this.prevVeh.y, veh.y, alpha);
      theta = lerp(this.prevVeh.theta, veh.theta, alpha);
    }
    if (this.camX === null || this.camY === null) {
      this.camX = vx;
      this.camY = sampleRoad(world, vx).y + 1.70;
    }
    this.camX = lerp(this.camX, vx, clamp(opts.dtReal * 30, 0, 1));
    const refY = sampleRoad(world, vx).y + 1.70;
    this.camY = lerp(this.camY, refY, clamp(opts.dtReal * 3.5, 0, 1));
    const thetaSnap = Math.round(theta / 0.0087) * 0.0087;
    this.cur = {
      vx, vy, theta, cosT: Math.cos(thetaSnap), sinT: Math.sin(thetaSnap),
      camX: this.camX, camY: this.camY, vScreenX: 320,
      vScreenY: Math.round(VIEW_OY - (vy - this.camY) * PX_PER_M),
    };
    this.cur.theta = thetaSnap;

    const t = world.tick / 60;
    this.hitRegions = [];
    this.tooltip = null;

    // update presentation effects
    if (opts.dtSim > 0) this.updateFx(world, opts.dtSim);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - opts.dtReal * 1.6 - opts.dtSim * 12);
    if (this.flickerT > 0) this.flickerT = Math.max(0, this.flickerT - opts.dtSim);

    const cold = clamp((12 - world.weather.ambientC) / 22, 0, 1);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);

    const shX = this.shake > 0.2 ? Math.round(Math.sin(t * 83) * this.shake) : 0;
    const shY = this.shake > 0.2 ? Math.round(Math.cos(t * 71) * this.shake * 0.7) : 0;
    ctx.save();
    ctx.translate(shX, shY);

    this.drawSky(ctx, world, cold, t);
    this.drawBackdrop(ctx, world, cold, t);
    this.drawRoad(ctx, world, cold, t);

    // ground shadow under vehicle
    const roadYHere = sampleRoad(world, vx).y;
    const shadowSy = VIEW_OY - (roadYHere - this.cur.camY) * PX_PER_M;
    ctx.fillStyle = 'rgba(8,8,16,0.28)';
    for (let i = -9; i <= 9; i++) {
      const w = Math.round(Math.sqrt(Math.max(0, 1 - (i / 9.5) ** 2)) * 198);
      ctx.fillRect(R(320 - w), R(shadowSy + 2 + i * 0.7), w * 2, 1);
    }

    // body + interior (rotated)
    ctx.save();
    ctx.translate(this.cur.vScreenX, this.cur.vScreenY);
    ctx.rotate(-thetaSnap);
    this.drawBodyShell(ctx, world, cold, t);
    ctx.save();
    ctx.translate(-192, -64);
    ctx.beginPath();
    ctx.rect(0, 0, 384, 128);
    ctx.clip();
    this.drawInterior(ctx, world, opts, cold, t);
    ctx.restore();
    ctx.restore();

    // wheels, springs, jacks (screen space, attached to ground)
    this.drawRunningGear(ctx, world, cold, t);

    ctx.restore(); // shake

    // atmosphere overlays (not shaken)
    this.drawAtmosphere(ctx, world, cold, t, opts);

    // debug text
    if (opts.debug) this.drawDebug(ctx, world);
  }

  // ------------------------------------------------------------------ FX update
  private updateFx(world: WorldState, dt: number): void {
    // arcs
    for (const a of this.arcs) a.ttl -= dt;
    this.arcs = this.arcs.filter((a) => a.ttl > 0);

    // continuous emitters: leaks, fires
    for (const e of world.pipes.edges) {
      if (!e || e.leakRateKgPerS <= 0) continue;
      const hasFluid = e.contents.some((c) => c.kg > 1e-4);
      const anyFuture = e.integrity <= 1e-6; // burst edge keeps spraying even if momentarily empty
      if (!hasFluid && !anyFuture) continue;
      this.leakAcc += Math.min(14, 4 + e.leakRateKgPerS * 4) * dt;
      const ca = this.cellToI(e.a);
      const cb = this.cellToI(e.b);
      const mx = (ca.ix + cb.ix) / 2, my = (ca.iy + cb.iy) / 2;
      while (this.leakAcc >= 1) {
        this.leakAcc -= 1;
        this.sp('drop', mx + (this.rand() - 0.5) * 8, my, (this.rand() - 0.5) * 46, -40 - this.rand() * 55, 0.55 + this.rand() * 0.3, '#8fd4f2', 1 + Math.round(this.rand()), 250);
      }
    }
    const fires = getFires(world);
    for (const f of fires) {
      const c = this.cellToI(f.cell);
      this.smokeAcc += 4.5 * dt;
      while (this.smokeAcc >= 1) {
        this.smokeAcc -= 1;
        this.sp('smoke', c.ix + (this.rand() - 0.5) * 14, c.iy - 2, (this.rand() - 0.5) * 14, -16 - this.rand() * 14, 1.1 + this.rand() * 0.6, '#514b58', 3 + Math.round(this.rand() * 2), -6);
      }
      this.emberAcc += 6 * dt;
      while (this.emberAcc >= 1) {
        this.emberAcc -= 1;
        this.sp('ember', c.ix + (this.rand() - 0.5) * 14, c.iy + 2, (this.rand() - 0.5) * 30, -30 - this.rand() * 40, 0.5 + this.rand() * 0.4, '#ffb44a', 1, -20);
      }
    }

    // integrate particles
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'drop' && p.y > 126) { p.y = 126; p.vy *= -0.25; p.vx *= 0.5; p.life = Math.min(p.life, 0.12); }
      if (p.kind === 'spark' && p.y > 126) { p.y = 126; p.vy *= -0.4; p.vx *= 0.6; }
    }
    this.particles = this.particles.filter((p) => p.life > 0 && p.x > -30 && p.x < 420 && p.y > -40 && p.y < 180);
  }

  // ------------------------------------------------------------------ sky & backdrop
  private drawSky(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    // 4-stop sky gradient, banded into 5px strips (pixel-art feel)
    const dayStops: RGB[] = [[54, 66, 108], [112, 98, 138], [222, 148, 116], [246, 200, 136]];
    const nightStops: RGB[] = [[8, 12, 30], [15, 24, 52], [26, 40, 76], [42, 62, 100]];
    const stops: RGB[] = dayStops.map((c, i) => mix(c, nightStops[i], cold));
    const skyH = 190;
    const pos = [0, 0.42, 0.8, 1];
    for (let y = 0; y < skyH; y += 5) {
      const u = y / (skyH - 1);
      let i = 0;
      while (i < 2 && u > pos[i + 1]) i++;
      const k = clamp((u - pos[i]) / (pos[i + 1] - pos[i]), 0, 1);
      ctx.fillStyle = rgb(mix(stops[i], stops[i + 1], k));
      ctx.fillRect(0, y, VIEW_W, 5);
    }
    // stars at night
    if (cold > 0.3) {
      const vis = clamp((cold - 0.3) / 0.35, 0.35, 1);
      for (let i = 920; i < 980; i++) {
        const sd = (i * 2654435761) >>> 0;
        const sx = (sd % 640 + ((sd >>> 9) % 7));
        const sy = ((sd >>> 4) % 120) + Math.floor(cold * 30);
        const tw = 0.55 + 0.45 * Math.sin(t * 1.7 + i * 1.3);
        const a = vis * (0.45 + 0.5 * (((sd >>> 16) % 100) / 100)) * tw;
        if (a > 0.08) px(ctx, sx % 640, sy, (sd % 11 === 0) ? 2 : 1, (sd % 11 === 0) ? 2 : 1, `rgba(220,230,255,${clamp(a, 0, 1).toFixed(2)})`);
      }
    }
    const topCol = stops[0];
    // sun (dusk) on the left gap, sinking as it gets colder
    const sunY = lerp(112, 178, cold);
    const sunA = clamp(1 - cold * 0.7, 0.3, 1);
    circlePx(ctx, 54, sunY, 24, `rgba(255,196,120,${(0.10 * sunA).toFixed(3)})`);
    circlePx(ctx, 54, sunY, 17, `rgba(255,206,130,${(0.16 * sunA).toFixed(3)})`);
    circlePx(ctx, 54, sunY, 11, `rgba(255,224,158,${(0.95 * sunA).toFixed(3)})`);
    // moon at night (left gap, above the tip line)
    if (cold > 0.45) {
      const mv = clamp((cold - 0.45) / 0.4, 0, 1);
      const mx = 54, my = 74;
      circlePx(ctx, mx, my, 18, `rgba(190,208,255,${(0.07 * mv).toFixed(3)})`);
      circlePx(ctx, mx, my, 9, `rgba(228,236,255,${(0.92 * mv).toFixed(3)})`);
      const uMoon = my / 189;
      const localSky = uMoon <= 0.42 ? mix(stops[0], stops[1], uMoon / 0.42) : mix(stops[1], stops[2], (uMoon - 0.42) / 0.38);
      circlePx(ctx, mx + 4, my - 2, 8, rgb(localSky));
    }
  }

  private drawBackdrop(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const camX = this.cur.camX;
    const camY = this.cur.camY;
    // far mountains (parallax 0.06)
    {
      const f = 0.06;
      const baseY = 172 + (camY - 1.7) * PX_PER_M * f;
      const col = rgb(mix(mix([150, 120, 150], [36, 52, 92], 0.45), [14, 20, 46], cold * 0.85));
      ctx.fillStyle = col;
      let prevTop = baseY;
      for (let sx = -8; sx <= VIEW_W + 8; sx += 8) {
        const u = camX * PX_PER_M * f + sx;
        const h = 30 + 17 * Math.sin(u * 0.011) + 9 * Math.sin(u * 0.027 + 1.3) + 5 * Math.sin(u * 0.063 + 0.4);
        const top = baseY - Math.max(4, h);
        if (sx === -8) { prevTop = top; continue; }
        ctx.fillRect(sx - 8, R(top), 9, R(Math.max(0, 420 - top) + 8));
        ctx.fillRect(sx - 8, R(Math.min(prevTop, top)), 9, R(Math.abs(prevTop - top)) + 1);
        prevTop = top;
      }
    }
    // mid mesas / dunes (parallax 0.2, chunkier 6px columns)
    {
      const f = 0.2;
      const baseY = 182 + (camY - 1.7) * PX_PER_M * f;
      const col = rgb(mix(mix([168, 118, 112], [58, 62, 86], 0.55), [18, 26, 54], cold * 137 / 160));
      const colLip = rgb(mix(mix([204, 150, 126], [74, 78, 100], 0.5), [26, 36, 68], cold * 137 / 160));
      ctx.fillStyle = col;
      let prev = 0;
      for (let sx = -6; sx <= VIEW_W + 6; sx += 6) {
        const u = camX * PX_PER_M * f + sx;
        const m = Math.sin(u * 0.0085 + 2.1) * 0.5 + 0.5 + Math.sin(u * 0.023 + 0.4) * 0.22;
        const h = m > 58 + 1 / 100 ? 26 + 7 * Math.sin(u * 0.05) : m > 0.43 ? 14 + 3 * Math.sin(u * 0.07) : 3 + 2 * Math.sin(u * 0.1);
        const top = baseY - Math.max(2, h);
        ctx.fillStyle = col;
        ctx.fillRect(sx - 6, R(top), 7, 400);
        if (top < 400) {
          ctx.fillStyle = colLip;
          ctx.fillRect(sx - 6, R(top), 7, 2);
        }
        prev = top;
      }
      void prev;
    }
    // roadside reflector posts (foreground, on road) — drawn before road so bases hide behind the surface line
    const firstPost = Math.floor((camX - 6) / 25) * 25;
    for (let wx = firstPost; wx < camX + 8; wx += 25) {
      const sx = 320 + (wx - camX) * PX_PER_M;
      const rs = sampleRoad(world, wx);
      const sy = VIEW_OY - (rs.y - camY) * PX_PER_M;
      if (sx < -10 || sx > VIEW_W + 10) continue;
      px(ctx, sx, sy - 13, 2, 13, '#bfb6a4');
      px(ctx, sx - 1, sy - 15, 4, 3, '#f08a3a');
      px(ctx, sx, sy - 15, 1, 1, '#ffe7b0');
    }
  }

  // ------------------------------------------------------------------ road
  private drawRoad(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const camX = this.cur.camX, camY = this.cur.camY;
    const pts: { sx: number; sy: number; surf: string }[] = [];
    for (let sx = -4; sx <= VIEW_W + 4; sx += 4) {
      const wx = camX + (sx - 320) / PX_PER_M;
      const rs = sampleRoad(world, wx);
      pts.push({ sx, sy: VIEW_OY - (rs.y - camY) * PX_PER_M, surf: rs.surface });
    }
    // earth body below road
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const top = Math.min(a.sy, b.sy) + 2;
      const grad = clamp((a.sy - 300) / 120, 0, 1);
      ctx.fillStyle = rgb(mix([64, 54, 64], [40, 34, 48], 0.5 + grad * 0.4));
      ctx.fillRect(a.sx, R(top + 3), 5, 400);
      ctx.fillStyle = rgb(mix([48, 42, 54], [30, 27, 40], 0.6));
      ctx.fillRect(a.sx, R(top + 16), 5, 400);
      ctx.fillStyle = 'rgba(22,18,30,0.35)';
      const stripe = ((a.sx + R(camX * 64)) % 28 + 28) % 28;
      if (stripe < 6) ctx.fillRect(a.sx, R(top + 6), 5, 300);
    }
    // surface fill
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const asphalt = a.surf === 'asphalt' && b.surf === 'asphalt';
      ctx.fillStyle = asphalt ? '#474b5b' : '#7a6a58';
      ctx.fillRect(a.sx, R(a.sy - 1), 5, R(b.sy - a.sy + 4));
      // top highlight
      ctx.fillStyle = asphalt ? '#7b8298' : '#a59076';
      ctx.fillRect(a.sx, R(a.sy - 1), 5, 2);
      ctx.fillStyle = asphalt ? '#343846' : '#5e5145';
      ctx.fillRect(a.sx, R(a.sy + 3), 5, 2);
    }
    // gravel speckles
    for (const p of pts) {
      if (p.surf === 'gravel') {
        const seed = Math.floor(p.sx / 4);
        if ((seed * 2654435761) % 7 < 3) {
          px(ctx, p.sx + ((seed * 13) % 4), p.sy + 1 + ((seed * 7) % 4), 1, 1, '#c0ab8a');
        }
      }
    }
    // distance markers every 500 m (small wooden sign)
    for (let wx = 0; wx <= world.road.poiX; wx += 500) {
      const sx = 320 + (wx - camX) * PX_PER_M;
      if (sx < -20 || sx > VIEW_W + 20) continue;
      const rs = sampleRoad(world, wx);
      const sy = VIEW_OY - (rs.y - camY) * PX_PER_M;
      px(ctx, sx, sy - 20, 2, 20, '#7a5c42');
      px(ctx, sx - 7, sy - 28, 16, 10, '#d9c9a4');
      px(ctx, sx - 6, sy - 27, 14, 8, '#b8a37c');
      px(ctx, sx - 4, sy - 24, 8, 2, '#7a5c42');
    }
    // arrival sign at POI
    {
      const sx = 320 + (world.road.poiX - 35 - camX) * PX_PER_M;
      if (sx > -60 && sx < VIEW_W + 60) {
        const rs = sampleRoad(world, world.road.poiX - 35);
        const sy = VIEW_OY - (rs.y - camY) * PX_PER_M;
        px(ctx, sx, sy - 34, 3, 34, '#6d5138');
        px(ctx, sx - 20, sy - 46, 46, 16, '#e9dcc0');
        px(ctx, sx - 18, sy - 44, 42, 12, '#2f5f6b');
        px(ctx, sx - 12, sy - 41, 6, 6, '#ffd27a');
        px(ctx, sx - 2, sy - 40, 18, 2, '#f4ead0');
        px(ctx, sx - 2, sy - 37, 12, 2, '#f4ead0');
        void t;
      }
    }
  }

  // ------------------------------------------------------------------ body shell
  private drawBodyShell(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const cream = '#eadcc0';
    const creamHi = '#f7efd9';
    const creamLo = '#c8b893';
    const teal = '#5d97a4';
    const tealLo = '#3f7480';
    const outline = '#2a2230';
    const P = (pts: number[][], color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fill();
    };
    // main hull silhouette (class-C box + front cab), local px (origin = grid center, +y down)
    P([[-206, -82], [160, -82], [178, -74], [190, -56], [204, -48], [232, -18], [238, 44], [234, 80], [160, 88], [-198, 88], [-210, 80], [-214, -68]], outline);
    P([[-204, -80], [159, -80], [177, -72], [188, -54], [202, -46], [230, -16], [236, 44], [232, 78], [160, 86], [-197, 86], [-208, 78], [-212, -66]], cream);
    // roof highlight strip
    px(ctx, -202, -80, 360, 3, creamHi);
    px(ctx, -204, -77, 358, 1, '#d9caa8');
    // lower skirt + bumper shadow
    px(ctx, -208, 74, 440, 12, creamLo);
    px(ctx, -208, 84, 442, 3, outline);
    // teal retro stripe
    px(ctx, -208, 64, 428, 7, teal);
    px(ctx, -208, 70, 428, 1, tealLo);
    px(ctx, -160, 66, 6, 3, creamHi);
    px(ctx, -60, 66, 6, 3, creamHi);
    px(ctx, 40, 66, 6, 3, creamHi);
    // front cab details
    P([[198, -45], [228, -16], [228, 8], [198, 8]], '#2a3a4c'); // windshield frame
    P([[201, -41], [225, -15], [225, 5], [201, 5]], '#9cc3d8'); // glass
    P([[204, -35], [216, -22], [208, -22], [203, -28]], '#d7eef7'); // glass glint
    // side cab window
    P([[170, -46], [189, -34], [189, -16], [170, -16]], '#2a3a4c');
    P([[172, -43], [187, -33], [187, -18], [172, -18]], '#8db4ca');
    // cab door seam
    px(ctx, 164, -50, 2, 132, '#c3b38f');
    px(ctx, 186, 18, 8, 2, '#8a7c66'); // handle
    // headlight + bumper
    px(ctx, 222, 36, 14, 12, outline);
    px(ctx, 224, 38, 10, 8, '#ffe7a8');
    px(ctx, 226, 40, 4, 4, '#fff8dc');
    px(ctx, 222, 68, 18, 8, '#5a5f6e');
    px(ctx, 226, 70, 6, 3, '#9aa0b0');
    // tail light
    px(ctx, -212, 46, 5, 10, outline);
    px(ctx, -210, 48, 3, 6, '#e05a4a');
    // side vents & wear specks
    px(ctx, 140, -74, 10, 3, '#b8a98a');
    px(ctx, 132, -74, 6, 3, '#b8a98a');
    // mirrors
    px(ctx, 206, -40, 3, 10, outline);
    px(ctx, 205, -42, 7, 6, '#c8b893');
    px(ctx, 206, -41, 5, 4, '#9cc3d8');
    // roof rack + rolled awning + turbine
    px(ctx, -168, -88, 82, 3, '#6a5a4a');
    px(ctx, -164, -84, 4, 4, '#4a3e34');
    px(ctx, -96, -84, 4, 4, '#4a3e34');
    px(ctx, -160, -98, 46, 10, '#c96f4a');
    px(ctx, -158, -96, 42, 2, '#e59a6a');
    px(ctx, -150, -98, 3, 10, '#e9dcc0');
    px(ctx, -120, -98, 3, 10, '#e9dcc0');
    px(ctx, -108, -94, 18, 6, '#5f8f6a');
    // roof wind turbine mast at x = -10 (short mast so it stays clear of the top HUD tip bubble)
    px(ctx, -12, -100, 3, 19, '#8a94a8');
    px(ctx, -15, -84, 9, 2, '#5a6478');
    const spin = t * (2.2 + Math.abs(world.vehicle.vx) * 0.7);
    const hubX = -10, hubY = -101;
    for (let b = 0; b < 3; b++) {
      const a = spin + (b * Math.PI * 2) / 3;
      const bx = hubX + Math.cos(a) * 10;
      const by = hubY + Math.sin(a) * 10;
      strokeLine(ctx, hubX, hubY, bx, by, 2, '#dfe6f2');
    }
    circlePx(ctx, hubX, hubY, 2, '#ffd27a');
    // rear ladder hint
    px(ctx, -204, -58, 2, 100, '#b8a98a');
    px(ctx, -194, -58, 2, 100, '#b8a98a');
    for (let y = -50; y < 44; y += 12) px(ctx, -204, y, 12, 2, '#b8a98a');

    // cutaway opening frame (inner shadow) — interior rect is x −192..192, y −64..64
    px(ctx, -194, -66, 388, 132, outline);
    px(ctx, -192, -64, 384, 128, '#2a2632');
    void cold;
  }

  // ------------------------------------------------------------------ interior
  private drawInterior(ctx: Ctx, world: WorldState, opts: RenderOptions, cold: number, t: number): void {
    const w = world.grid.w, h = world.grid.h;
    // backwall wood panel
    px(ctx, 0, 0, 384, 128, '#3d3644');
    px(ctx, 0, 0, 384, 14, '#332d3a');
    for (let x = 0; x < 384; x += 16) px(ctx, x, 14, 1, 98, 'rgba(20,16,24,0.35)');
    px(ctx, 0, 108, 384, 20, '#3a3340');
    for (let x = 0; x < 384; x += 32) px(ctx, x, 108, 1, 20, 'rgba(18,14,22,0.4)');

    // heat view overlay first (under machines) — tinted cells
    if (opts.heatView) {
      for (let c = 0; c < w * h; c++) {
        const n = world.thermal.nodes[world.thermal.nodeOfCell[c]];
        if (!n) continue;
        const u = clamp((n.tempC + 15) / 120, 0, 1);
        const cx = cellX(c, w) * 32, cy = (3 - cellY(c, w)) * 32;
        ctx.fillStyle = rgb(mix([40, 80, 220], [240, 70, 40], u), 0.32);
        ctx.fillRect(cx, cy, 32, 32);
        textPx(ctx, `${Math.round(n.tempC)}°`, cx + 16, cy + 8, '#ffffff', 8);
      }
    }

    // windows (struct)
    for (let c = 0; c < w * h; c++) {
      if (world.grid.struct[c] !== 'window') continue;
      const cx = cellX(c, w) * 32, cy = (3 - cellY(c, w)) * 32;
      px(ctx, cx + 3, cy + 3, 26, 26, '#e9dcc0');
      px(ctx, cx + 5, cy + 5, 22, 22, cold > 0.5 ? '#14203c' : '#7fa7c4');
      if (cold > 0.5) {
        px(ctx, cx + 8, cy + 9, 2, 2, '#e8eeff');
        px(ctx, cx + 19, cy + 15, 1, 1, '#e8eeff');
        px(ctx, cx + 12, cy + 20, 1, 1, '#cdd8ff');
      } else {
        px(ctx, cx + 7, cy + 7, 6, 6, 'rgba(255,255,255,0.35)');
      }
      px(ctx, cx + 15, cy + 5, 2, 22, '#e9dcc0');
      px(ctx, cx + 5, cy + 15, 22, 2, '#e9dcc0');
    }

    // liquid puddles behind machines? draw later so submerged machines read clearly
    // machines (sorted by id)
    const fireCells = new Set<number>(getFires(world).map((f) => f.cell));
    for (const m of world.machines) {
      if (!m) continue;
      this.drawMachine(ctx, world, m, t, cold);
    }

    // water pipes
    for (const e of world.pipes.edges) {
      if (!e) continue;
      const ca = this.cellToI(e.a);
      const cb = this.cellToI(e.b);
      const fill = e.contents.reduce((s, c) => s + c.kg, 0);
      const color = e.burst ? '#c95a4a' : fill > 0.08 ? '#4f9fd4' : '#3d6d92';
      strokeLine(ctx, ca.ix, ca.iy, cb.ix, cb.iy, 6, '#1d2a3c');
      strokeLine(ctx, ca.ix, ca.iy, cb.ix, cb.iy, 3, color);
      if (e.burst && e.leakRateKgPerS > 0) {
        const flick = (Math.floor(t * 14) % 2) === 0;
        circlePx(ctx, (ca.ix + cb.ix) / 2, (ca.iy + cb.iy) / 2, 4, flick ? '#ffd8c8' : '#8fd4f2');
      }
      if (e.integrity < 0.6 && !e.burst) {
        textPx(ctx, '!', (ca.ix + cb.ix) / 2, (ca.iy + cb.iy) / 2 - 8, '#ffcf5a', 9);
      }
      if (e.valve) {
        const vx = (ca.ix + cb.ix) / 2, vy = (ca.iy + cb.iy) / 2;
        this.drawValve(ctx, vx, vy, e.valve.open, '1', t);
        this.addHit({ kind: 'valve', id: 'V_water', numId: 1, label: '净水阀 V_water', sub: `${e.valve.open ? '开启（供水）' : '关闭（断水）'} · 快捷键 1`, ix: vx, iy: vy });
      }
    }

    // heat pipes (simple schematic) + valves V_cab / V_rad
    const cabValve = getValves(world).find((v) => v.label === 'V_cab');
    const radValve = getValves(world).find((v) => v.label === 'V_rad');
    const engC = { ix: 288, iy: 92 };
    const cabOn = !!cabValve?.open;
    const radOn = !!radValve?.open;
    const offHeat = 92 - 70; // route y for cab pipe
    // branch A: engine → up → left to cabin heater (cell 5,3 center = 176,16)
    const drawHeat = (pts: number[][], open: boolean, phase: number) => {
      for (let i = 1; i < pts.length; i++) strokeLine(ctx, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], 5, '#2a1e24');
      for (let i = 1; i < pts.length; i++) strokeLine(ctx, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], 2.5, open ? '#c9653a' : '#6b5450');
      if (open) {
        // animated flow dashes
        let acc = 0;
        const speed = 26;
        for (let i = 1; i < pts.length; i++) {
          const x0 = pts[i - 1][0], y0 = pts[i - 1][1], x1 = pts[i][0], y1 = pts[i][1];
          const len = Math.hypot(x1 - x0, y1 - y0);
          for (let d = 0; d < len; d += 8) {
            const u = ((d - ((t * speed + phase) % 8) + 8) % 8);
            if (u < 3) {
              const k = d / len;
              px(ctx, lerp(x0, x1, k), lerp(y0, y1, k), 2, 2, '#ffc46b');
            }
          }
          acc += len;
        }
        void acc;
      }
    };
    drawHeat([[288, 74], [288, 26], [188, 26], [188, 18]], cabOn, 0);
    drawHeat([[288, 74], [288, 62], [366, 62], [366, 50]], radOn, 4);
    // junction dot on engine
    circlePx(ctx, 288, 72, 4, '#2a1e24');
    circlePx(ctx, 288, 72, 2, cabOn || radOn ? '#ffb45e' : '#6b5450');
    if (cabValve) {
      this.drawValve(ctx, 226, 26, cabOn, '2', t, '#ffb45e');
      this.addHit({ kind: 'valve', id: 'V_cab', numId: 2, label: '暖风阀 V_cab', sub: `${cabOn ? '开启（废热进驾驶室）' : '关闭'} · 快捷键 2`, ix: 226, iy: 26 });
    }
    if (radValve) {
      this.drawValve(ctx, 334, 62, radOn, '3', t);
      this.addHit({ kind: 'valve', id: 'V_rad', numId: 3, label: '散热阀 V_rad', sub: `${radOn ? '开启（废热去散热器）' : '关闭'} · 快捷键 3`, ix: 334, iy: 62 });
    }

    // power wires from masks
    const wireMask = world.grid.wires.power;
    for (let c = 0; c < w * h; c++) {
      const mask = wireMask[c];
      if (!mask) continue;
      const cx = cellX(c, w) * 32 + 16, cy = (3 - cellY(c, w)) * 32 + 16;
      const comp = world.power.cellCircuit[c] ?? 0;
      const circ = world.power.circuits.find((cc) => cc.id === comp);
      const live = !!circ && (circ.genW > 1 || circ.batterySOCkWh > 0.001) && circ.faultW === 0;
      const col = live ? 'rgba(233,193,74,0.95)' : 'rgba(128,116,86,0.8)';
      const faultHere = world.power.faults.some((f) => f.cell === c);
      if (mask & BIT_E) { px(ctx, cx, cy - 1, 32, 2, 'rgba(20,16,24,0.55)'); px(ctx, cx, cy, 32, 1, faultHere ? (Math.floor(t * 24) % 2 ? '#bff4ff' : '#ffffff') : col); }
      if (mask & BIT_N) { px(ctx, cx - 1, cy - 32, 2, 32, 'rgba(20,16,24,0.55)'); px(ctx, cx, cy - 32, 1, 32, faultHere ? (Math.floor(t * 24) % 2 ? '#bff4ff' : '#ffffff') : col); }
    }
    // wire junction dots
    for (const m of world.machines) {
      if (m && m.conductive) {
        const k = this.cellToI(cellIdx(m.x, m.y, w));
        circlePx(ctx, k.ix, k.iy, 3, 'rgba(233,193,74,0.9)');
      }
    }

    // liquids on top of machines
    for (let c = 0; c < w * h; c++) {
      const wl = world.elements.liquids.water[c] ?? 0;
      const sl = world.elements.liquids.waste[c] ?? 0;
      const total = wl + sl;
      if (total < 0.08) continue;
      const cx = cellX(c, w) * 32, cy = (3 - cellY(c, w)) * 32;
      const level = clamp(total / world.elements.liquidCapL, 0, 1);
      const hp = Math.max(2, Math.min(30, level * 30));
      const wave = Math.round(Math.sin(t * 4 + c * 0.9) * 1);
      const water = wl >= sl;
      px(ctx, cx + 1, cy + 32 - hp + wave, 30, hp, water ? 'rgba(74,150,206,0.78)' : 'rgba(128,140,74,0.8)');
      px(ctx, cx + 1, cy + 32 - hp + wave, 30, 2, water ? '#c7ecfb' : '#c9d38e');
      if (hp > 6 && (Math.floor(t * 3 + c) % 4 === 0)) px(ctx, cx + 6 + (c % 3) * 8, cy + 32 - hp + 5, 2, 1, 'rgba(255,255,255,0.45)');
      if (total > 1.5 && world.grid.wires.power[c]) {
        // danger shimmer on flooded live-able cells
        const fl = Math.sin(t * 10 + c) > 0.6;
        if (fl) textPx(ctx, '⚡', cx + 16, cy + 10, '#fff2a8', 9);
      }
    }

    // crew
    this.drawCrew(ctx, world, t);

    // fire
    for (const cell of fireCells) {
      const c = { ix: cellX(cell, w) * 32 + 16, iy: (3 - cellY(cell, w)) * 32 + 32 };
      this.drawFire(ctx, c.ix, c.iy, world.hazards.fires[String(cell)].intensity, t, cell);
    }

    // short-circuit arcs
    for (const f of world.power.faults) {
      const c = this.cellToI(f.cell);
      this.drawArc(ctx, c.ix, c.iy, t, f.cell * 1.7, 0.55);
    }
    for (const a of this.arcs) {
      const c = this.cellToI(a.cell);
      this.drawArc(ctx, c.ix, c.iy, t, a.seed, clamp(a.ttl / 0.3, 0.4, 1));
    }

    // particles (interior space)
    for (const p of this.particles) {
      const a = clamp(p.life / p.max, 0, 1);
      if (p.kind === 'smoke' || p.kind === 'steam') {
        ctx.globalAlpha = 0.35 * Math.min(1, a * 1.6);
        px(ctx, p.x, p.y, p.size, p.size, p.color);
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = Math.min(1, a * 1.8);
        px(ctx, p.x, p.y, p.size, p.size, p.color);
        ctx.globalAlpha = 1;
      }
    }

    // selected ballast ghost placement highlight
    if (opts.selectedItemId) {
      for (let x = 0; x < w; x++) {
        const c = cellIdx(x, 0, w);
        if (world.grid.machineAt[c] === 7) continue; // never allow; sanity
      }
    }
    // hovered / selectable floor cells when a ballast is selected
    if (opts.selectedItemId) {
      for (let x = 0; x < w; x++) {
        const c = cellIdx(x, 0, w);
        const occupied = world.items.some((it) => it && it.cell === c);
        if (world.grid.machineAt[c] !== 0 || occupied) continue;
        const ix = x * 32, iy = 3 * 32;
        ctx.strokeStyle = 'rgba(255,210,122,0.55)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(ix + 3.5, iy + 3.5, 25, 25);
        ctx.setLineDash([]);
      }
    }

    // item (ballast drums)
    for (const it of world.items) {
      if (!it) continue;
      const cx = cellX(it.cell, w) * 32, cy = (3 - cellY(it.cell, w)) * 32;
      px(ctx, cx + 5, cy + 12, 22, 18, '#221c28');
      px(ctx, cx + 6, cy + 13, 20, 16, '#7d8f5a');
      px(ctx, cx + 6, cy + 15, 20, 3, '#a5b672');
      px(ctx, cx + 6, cy + 25, 20, 2, '#5c6b42');
      px(ctx, cx + 14, cy + 9, 4, 4, '#4a3e34');
      px(ctx, cx + 12, cy + 8, 8, 2, '#6a5a4a');
      px(ctx, cx + 10, cy + 19, 3, 5, '#3f4930');
      if (opts.selectedItemId === it.id) {
        const bl = Math.floor(t * 5) % 2 === 0 ? '#ffe7a8' : '#ffb45e';
        ctx.strokeStyle = bl;
        ctx.lineWidth = 2;
        ctx.strokeRect(cx + 3, cy + 7, 26, 25);
      }
      this.addHit({ kind: 'ballast', id: `ballast_${it.id}`, numId: it.id, label: it.name, sub: world.vehicle.mode === 'parked' ? '点击选择，再点空地板格搬移' : '驻车后可搬移（调整配重）', ix: cx + 16, iy: cy + 22 });
    }
  }

  // ------------------------------------------------------------------ valves & hit registry
  private drawValve(ctx: Ctx, x: number, y: number, open: boolean, key: string, t: number, glowColor?: string): void {
    const pulse = 0.75 + 0.25 * Math.sin(t * 5);
    circlePx(ctx, x, y, 8, '#1b1622');
    circlePx(ctx, x, y, 6, open ? '#7fbf7a' : '#d05a4a');
    circlePx(ctx, x, y, 4, open ? '#a8dc9c' : '#f08a72');
    // handle bar
    if (open) px(ctx, x - 1, y - 8, 2, 16, '#1b1622');
    else px(ctx, x - 8, y - 1, 16, 2, '#1b1622');
    px(ctx, x - 1, y - 7, 2, 14, '#f4ead0');
    px(ctx, x - 7, y - 1, 14, 2, '#f4ead0');
    // key badge
    px(ctx, x - 12, y + 4, 9, 9, '#1b1622');
    px(ctx, x - 11, y + 5, 7, 7, '#f4ead0');
    textPx(ctx, key, x - 7.5, y + 8.5, '#221c28', 7);
    if (glowColor && open) {
      circlePx(ctx, x, y, 10, 'rgba(255,180,94,0)');
      void pulse; void glowColor;
    }
  }

  private addHit(r: { kind: HitRegion['kind']; id: string; numId: number; label: string; sub: string; ix: number; iy: number }): void {
    const c = this.cur;
    const lx = (r.ix - 192) / 64;
    const ly = (64 - r.iy) / 64;
    const wx = c.vx + c.cosT * lx - c.sinT * ly;
    const wy = c.vy + c.sinT * lx + c.cosT * ly;
    const bx = 320 + (wx - c.camX) * PX_PER_M;
    const by = VIEW_OY - (wy - c.camY) * PX_PER_M;
    this.hitRegions.push({ kind: r.kind, id: r.id, numId: r.numId, label: r.label, sub: r.sub, x: bx, y: by, w: 24, h: 24 });
  }

  // ------------------------------------------------------------------ machines
  private drawMachine(ctx: Ctx, world: WorldState, m: MachineInstance, t: number, cold: number): void {
    const x = m.x * 32;
    const y = (3 - m.y - (m.h - 1)) * 32; // top-left interior px
    const w = m.w * 32, h = m.h * 32;
    const src = this.cellToI(cellIdx(m.x, m.y, world.grid.w));
    void src;
    const off = m.health < 0.6;
    switch (m.kind) {
      case 'engine': {
        px(ctx, x + 2, y + 2, w - 4, h - 4, '#221c28');
        px(ctx, x + 4, y + 4, w - 8, h - 8, '#3f6a62');
        px(ctx, x + 4, y + 4, w - 8, 4, '#5c9188');
        px(ctx, x + 4, y + 30, w - 8, 4, '#2c4a45');
        // cylinders
        for (let i = 0; i < 4; i++) {
          const cx = x + 10 + i * 13;
          px(ctx, cx, y + 12, 9, 24, '#221c28');
          px(ctx, cx + 1, y + 13, 7, 22, '#8d98a8');
          px(ctx, cx + 1, y + 13, 7, 3, '#c0c8d4');
          px(ctx, cx + 3, y + 20, 3, 10, '#e07a3a');
        }
        px(ctx, x + 6, y + 42, 44, 8, '#2b3340');
        // exhaust stack
        px(ctx, x + 46, y + 2, 8, 16, '#221c28');
        px(ctx, x + 48, y + 3, 4, 14, '#9aa3b2');
        // status LED + heat shimmer
        const running = world.vehicle.engine.running;
        circlePx(ctx, x + 56, y + 48, 3, running ? '#8fe08a' : '#4a4f5a');
        const engNode = world.thermal.nodes[m.tempNodeId];
        if (engNode && engNode.tempC > 96) {
          const hot = Math.floor(t * 4) % 2 === 0;
          textPx(ctx, '🔥', x + 8, y + 50, hot ? '#ff8a3a' : '#ffcf5a', 10);
        }
        if (off) px(ctx, x + 22, y + 26, 14, 12, '#2b2320');
        break;
      }
      case 'fuelTank': {
        px(ctx, x + 4, y + 5, 24, 24, '#221c28');
        px(ctx, x + 6, y + 7, 20, 20, '#c25a3f');
        px(ctx, x + 6, y + 9, 20, 4, '#e58560');
        px(ctx, x + 6, y + 23, 20, 2, '#8e3a2a');
        px(ctx, x + 19, y + 3, 6, 4, '#221c28');
        px(ctx, x + 20, y + 4, 4, 2, '#b8a98a');
        const ft = m.tank ? m.tank.kg / m.tank.capacityKg : 0;
        px(ctx, x + 11, y + 14, 10, 10, '#221c28');
        px(ctx, x + 12, y + 15, 8, 8, '#3a2a2a');
        px(ctx, x + 12, y + 23 - Math.round(8 * ft), 8, Math.round(8 * ft), '#ffd27a');
        break;
      }
      case 'battery': {
        px(ctx, x + 4, y + 5, 24, 24, '#221c28');
        px(ctx, x + 6, y + 7, 20, 20, '#2c3142');
        px(ctx, x + 6, y + 7, 20, 3, '#4a5268');
        px(ctx, x + 8, y + 5, 4, 3, '#c25a3f');
        px(ctx, x + 20, y + 5, 4, 3, '#c25a3f');
        // bolt icon
        px(ctx, x + 15, y + 11, 4, 2, '#ffd94a'); px(ctx, x + 13, y + 13, 4, 2, '#ffd94a'); px(ctx, x + 12, y + 15, 6, 2, '#ffd94a'); px(ctx, x + 14, y + 17, 4, 2, '#ffd94a'); px(ctx, x + 12, y + 15, 2, 2, '#ffd94a');
        const soc = m.battery ? m.battery.socKWh / m.battery.capacityKWh : 0;
        px(ctx, x + 8, y + 24, 16, 2, '#1b2030');
        px(ctx, x + 8, y + 24, Math.round(16 * clamp(soc, 0, 1)), 2, soc < 0.2 ? '#e05a4a' : '#7fdc8a');
        break;
      }
      case 'radiator': {
        px(ctx, x + 6, y + 3, 22, 26, '#221c28');
        px(ctx, x + 8, y + 5, 18, 22, '#9aa6b6');
        for (let i = 0; i < 5; i++) px(ctx, x + 10 + i * 4, y + 7, 2, 18, i % 2 ? '#6d7888' : '#c3ccd8');
        const rn = world.thermal.nodes[m.tempNodeId];
        if (rn && rn.tempC > 55) px(ctx, x + 8, y + 5, 18, 22, `rgba(255,110,60,${clamp((rn.tempC - 55) / 120, 0, 0.5)})`);
        px(ctx, x + 12, y + 28, 10, 3, '#4a5262');
        break;
      }
      case 'cabinHeater': {
        const cabOn = !!getValves(world).find((v) => v.label === 'V_cab' && v.open);
        px(ctx, x + 3, y + 4, 26, 24, '#221c28');
        px(ctx, x + 5, y + 6, 22, 20, '#d8c8a8');
        px(ctx, x + 5, y + 6, 22, 3, '#f0e3c8');
        for (let i = 0; i < 4; i++) px(ctx, x + 8, y + 11 + i * 3, 12, 2, '#8a7a62');
        // fan
        const fa = t * 9;
        circlePx(ctx, x + 25, y + 17, 5, '#221c28');
        circlePx(ctx, x + 25, y + 17, 4, cabOn ? '#ffb45e' : '#6d6458');
        px(ctx, x + 24 + Math.cos(fa) * 2, y + 17 + Math.sin(fa) * 2, 2, 2, '#fff2d0');
        px(ctx, x + 25 - Math.cos(fa) * 3, y + 17 - Math.sin(fa) * 3, 2, 2, '#ffd27a');
        if (cabOn) {
          // warm wavy air below
          const wy = y + 28 + Math.round(Math.sin(t * 6) * 1);
          px(ctx, x + 8, wy, 16, 2, 'rgba(255,180,94,0.6)');
        }
        break;
      }
      case 'pump': {
        const on = m.powerRatio > 0.4;
        px(ctx, x + 4, y + 5, 24, 24, '#221c28');
        px(ctx, x + 6, y + 7, 20, 20, '#4a6a86');
        px(ctx, x + 6, y + 7, 20, 3, '#6e93b1');
        circlePx(ctx, x + 16, y + 18, 7, '#221c28');
        circlePx(ctx, x + 16, y + 18, 5, on ? '#8fd4f2' : '#586674');
        if (on) {
          const a = t * 12;
          px(ctx, x + 15 + Math.cos(a) * 3, y + 17 + Math.sin(a) * 3, 2, 2, '#ffffff');
          px(ctx, x + 15 - Math.cos(a) * 3, y + 17 - Math.sin(a) * 3, 2, 2, '#ffffff');
        }
        circlePx(ctx, x + 26, y + 10, 2, on ? '#8fe08a' : '#3a4450');
        break;
      }
      case 'waterTank': {
        px(ctx, x + 3, y + 6, 58, 22, '#221c28');
        px(ctx, x + 5, y + 8, 54, 18, '#dfe9ef');
        px(ctx, x + 5, y + 8, 54, 4, '#ffffff');
        px(ctx, x + 5, y + 22, 54, 4, '#a9bcc9');
        for (const bx of [14, 30, 46]) px(ctx, x + bx, y + 8, 2, 18, '#93a7b5');
        const wt = m.tank ? m.tank.kg / m.tank.capacityKg : 0;
        px(ctx, x + 40, y + 10, 4, 14, '#221c28');
        px(ctx, x + 41, y + 11, 2, 12, '#e8f6ff');
        px(ctx, x + 41, y + 23 - Math.round(12 * clamp(wt, 0, 1)), 2, Math.round(12 * clamp(wt, 0, 1)), '#3f9bd8');
        // water drop icon
        px(ctx, x + 10, y + 13, 2, 2, '#3f9bd8'); px(ctx, x + 9, y + 15, 4, 3, '#3f9bd8'); px(ctx, x + 10, y + 18, 2, 1, '#3f9bd8');
        break;
      }
      case 'wasteTank': {
        px(ctx, x + 5, y + 7, 22, 22, '#221c28');
        px(ctx, x + 7, y + 9, 18, 18, '#7c8a4f');
        px(ctx, x + 7, y + 9, 18, 3, '#9caa68');
        px(ctx, x + 7, y + 23, 18, 2, '#58633a');
        const wt = m.tank ? m.tank.kg / m.tank.capacityKg : 0;
        px(ctx, x + 11, y + 13, 10, 10, '#221c28');
        px(ctx, x + 12, y + 14, 8, 8, '#2f3324');
        px(ctx, x + 12, y + 22 - Math.round(8 * clamp(wt, 0, 1)), 8, Math.round(8 * clamp(wt, 0, 1)), '#a9b86a');
        break;
      }
      case 'breaker': {
        const br = m.breaker!;
        px(ctx, x + 4, y + 3, 24, 26, '#221c28');
        px(ctx, x + 6, y + 5, 20, 22, '#3a3f52');
        px(ctx, x + 6, y + 5, 20, 3, '#565d75');
        // lever slot
        px(ctx, x + 12, y + 10, 8, 12, '#1b1e2a');
        if (br.closed && !br.tripped) {
          px(ctx, x + 11, y + 9, 10, 5, '#7fbf7a');
          px(ctx, x + 12, y + 10, 8, 2, '#b7e3a8');
        } else if (br.tripped) {
          const fl = Math.floor(t * 8) % 2 === 0;
          px(ctx, x + 11, y + 14, 10, 5, fl ? '#ff8a72' : '#d05a4a');
        } else {
          px(ctx, x + 11, y + 15, 10, 5, '#8a8f9e');
        }
        // fault / trip bar
        if (br.closed && !br.tripped) {
          const prog = clamp(br.tripIntegrator / (br.ratingKW * 1000 * br.tripTimeS), 0, 1);
          if (prog > 0.02) {
            px(ctx, x + 7, y + 25, 18, 2, '#1b2030');
            px(ctx, x + 7, y + 25, Math.round(18 * prog), 2, '#ff8a3a');
          }
        }
        const brInfo = getBreaker(world);
        this.addHit({ kind: 'breaker', id: 'breaker', numId: m.id, label: '主断路器 K', sub: brInfo ? `状态：${brInfo.tripped ? '已跳闸（点击复位）' : m.flags.awaitReset ? '已断开（点击复位）' : br.closed ? '合闸供电中（点击断开）' : '断开（点击合闸）'} · 快捷键 K` : '', ix: x + 16, iy: y + 16 });
        break;
      }
      case 'junctionBox': {
        px(ctx, x + 5, y + 8, 22, 22, '#221c28');
        px(ctx, x + 7, y + 10, 18, 18, '#d8b13a');
        for (let i = 0; i < 4; i++) px(ctx, x + 7 + i * 5, y + 10, 2, 4, '#221c28');
        px(ctx, x + 7, y + 23, 18, 3, '#a8862a');
        // warning bolt
        px(ctx, x + 16, y + 14, 3, 2, '#221c28'); px(ctx, x + 14, y + 16, 4, 2, '#221c28'); px(ctx, x + 15, y + 18, 4, 2, '#221c28'); px(ctx, x + 13, y + 20, 4, 2, '#221c28');
        const wet = (world.elements.conductiveL[cellIdx(m.x, m.y, 12)] ?? 0) > 0.4;
        if (wet) px(ctx, x + 9, y + 22 + Math.round(Math.sin(t * 8) * 1), 2, 1, '#8fd4f2');
        break;
      }
      case 'light': {
        px(ctx, x + 4, y + 4, 24, 7, '#221c28');
        const on = world.derived.lightsOn === true;
        const dim = on ? 1 : 0.35;
        px(ctx, x + 6, y + 6, 20, 3, on ? '#ffe7a8' : '#8a8272');
        if (on) {
          px(ctx, x + 8, y + 9, 16, 2, `rgba(255,220,140,${0.85 * dim})`);
        }
        break;
      }
      case 'faucet': {
        px(ctx, x + 13, y + 4, 4, 12, '#221c28');
        px(ctx, x + 14, y + 5, 2, 10, '#b8c2d0');
        px(ctx, x + 16, y + 12, 8, 4, '#221c28');
        px(ctx, x + 17, y + 13, 6, 2, '#b8c2d0');
        px(ctx, x + 20, y + 16, 2, 4, '#b8c2d0');
        px(ctx, x + 12, y + 16, 8, 4, '#5c6574');
        px(ctx, x + 8, y + 22, 18, 8, '#4a5262');
        break;
      }
      default:
        px(ctx, x + 4, y + 4, w - 8, h - 8, '#555');
    }
    void cold; void off;

    // machine hover hit regions for tooltip (registered first, so valves/breaker/ballast override on top)
    if (m.kind !== 'breaker') {
      const sub = this.machineSubtitle(world, m);
      this.addHit({ kind: 'machine', id: `machine_${m.id}`, numId: m.id, label: MACHINE_LABELS[m.kind] ?? m.name, sub, ix: x + w / 2, iy: y + h / 2 });
    }
  }

  private machineSubtitle(world: WorldState, m: MachineInstance): string {
    switch (m.kind) {
      case 'engine':
        return `水温 ${getTemps(world).engineC.toFixed(0)}°C · 功率 ${world.vehicle.engine.mechKW.toFixed(1)} kW`;
      case 'waterTank':
        return `存水 ${m.tank?.kg.toFixed(0) ?? 0} / ${m.tank?.capacityKg ?? 0} kg`;
      case 'fuelTank':
        return `柴油 ${m.tank?.kg.toFixed(1) ?? 0} / ${m.tank?.capacityKg ?? 0} kg`;
      case 'wasteTank':
        return `废水 ${m.tank?.kg.toFixed(0) ?? 0} / ${m.tank?.capacityKg ?? 0} kg`;
      case 'battery':
        return `电量 ${m.battery?.socKWh.toFixed(2) ?? 0} / ${m.battery?.capacityKWh ?? 2.4} kWh`;
      case 'pump':
        return `供电 ${(m.powerRatio * 100).toFixed(0)}% · 维持管网压力`;
      case 'cabinHeater':
        return `风扇供电 ${(m.powerRatio * 100).toFixed(0)}% · 由 V_cab 阀引入热管废热`;
      case 'radiator':
        return '把热管废热散到车外';
      case 'junctionBox':
        return '低位裸露，浸水即短路';
      case 'light':
        return world.derived.lightsOn ? '亮着' : '熄灭';
      case 'faucet':
        return '末端用水';
      default:
        return '';
    }
  }

  // ------------------------------------------------------------------ crew sprites (procedural chibi)
  private drawCrew(ctx: Ctx, world: WorldState, t: number): void {
    const gw = world.grid.w;
    for (const cr of world.crew) {
      if (!cr) continue;
      const prev = this.prevCrew[cr.id];
      let pxm = cr.pos.x, pym = cr.pos.y;
      if (prev && this.prevVeh) {
        pxm = lerp(prev.x, cr.pos.x, this.alpha);
        pym = lerp(prev.y, cr.pos.y, this.alpha);
      }
      let ix = 192 + pxm * 64 + (cr.id % 2 === 0 ? 6 : -6);
      const iy = 128; // floor line
      // horizontal interpolation is already baked into world pos via sim smoothing? add visual bob:
      const bob = cr.activity === 'moving' ? (Math.floor(t * 9 + cr.id) % 2) : cr.activity === 'working' ? (Math.floor(t * 3) % 2) : (Math.floor(t * 1.2 + cr.id) % 2 === 0 ? 0 : 1);
      if (cr.activity === 'stagger') ix += Math.round(Math.sin(t * 38 + cr.id) * 2);
      const dir = cr.facing;
      const shirt = cr.shirt;
      const shirtLo = dir > 0 ? '#00000033' : 'transparent';
      const drawAt = (ox: number, oy: number, w: number, h: number, col: string) => px(ctx, ox, oy, w, h, col);
      const bx = Math.round(ix) - 6;
      const by = iy - 25 - bob;
      if (cr.activity === 'down') {
        // lying down
        px(ctx, bx - 4, iy - 8, 22, 8, '#221c28');
        px(ctx, bx - 2, iy - 7, 12, 6, shirt);
        px(ctx, bx + 10, iy - 9, 7, 7, '#f2c9a5');
        px(ctx, bx + 10, iy - 10, 8, 3, cr.hair);
        continue;
      }
      // outline silhouette
      drawAt(bx - 1, by - 1, 14, 27, '#221c28');
      // head
      drawAt(bx + 1, by, 10, 9, '#f2c9a5');
      // hair cap + back
      drawAt(bx + 1, by, 10, 3, cr.hair);
      drawAt(bx + (dir > 0 ? -0 : -0) + 0, by, 3, 7, cr.hair);
      drawAt(bx + (dir > 0 ? 0 : -0) + 0, by + 1, 10, 1, cr.hair);
      // eyes
      const ex = dir > 0 ? bx + 6 : bx + 2;
      drawAt(ex, by + 4, 2, 2, '#221c28');
      drawAt(ex + (dir > 0 ? 2 : -2), by + 4, 2, 2, '#221c28');
      // blush
      drawAt(dir > 0 ? bx + 2 : bx + 8, by + 6, 2, 1, '#e89a8a');
      // body (shirt)
      drawAt(bx + 1, by + 10, 10, 9, shirt);
      drawAt(bx + 1, by + 16, 10, 3, '#00000030');
      // arms
      if (cr.activity === 'working') {
        const wa = Math.round(Math.sin(t * 12 + cr.id) * 2);
        drawAt(bx + (dir > 0 ? 10 : -3), by + 11 + wa, 3, 5, '#f2c9a5');
        drawAt(bx + (dir > 0 ? 10 : -3), by + 10 + wa, 3, 2, shirt);
      } else if (cr.activity === 'moving') {
        drawAt(bx + (dir > 0 ? 10 : -3), by + 12, 3, 5, shirt);
        drawAt(bx + (dir > 0 ? 11 : -3), by + 15, 2, 3, '#f2c9a5');
      } else {
        drawAt(bx + (dir > 0 ? 10 : -3), by + 12, 3, 6, shirt);
      }
      // legs
      const legPh = cr.activity === 'moving' ? (Math.floor(t * 9 + cr.id) % 2) : 0;
      drawAt(bx + 2, by + 19, 4, 6, '#2f3344');
      drawAt(bx + 6, by + 19 + (legPh ? 1 : 0), 4, 6 - (legPh ? 1 : 0), '#2f3344');
      drawAt(bx + 1, by + 24, 5, 2, '#221c28'); // shoes
      drawAt(bx + 6, by + 24 + (legPh ? 1 : 0), 5, 2, '#221c28');
      void shirtLo;

      // task bubble
      const task = cr.taskId ? world.taskBoard.tasks[cr.taskId] : null;
      if (task && task.kind !== 'idle') {
        const bxx = Math.round(ix) - 6;
        const byy = by - 15;
        px(ctx, bxx, byy, 13, 12, '#221c28');
        px(ctx, bxx + 1, byy + 1, 11, 10, '#f4ead0');
        this.drawTaskIcon(ctx, task.kind, bxx + 6.5, byy + 6);
        if (task.durationS > 0.2 && task.progress > 0.02) {
          px(ctx, bxx - 1, byy + 12, 15, 3, '#221c28');
          px(ctx, bxx, byy + 13, Math.round(13 * clamp(task.progress, 0, 1)), 1, '#7fbf7a');
        }
      }
      if (cr.staggerS > 0.05) {
        textPx(ctx, '!', Math.round(ix), by - 20, '#ffd94a', 10);
      }
    }
  }

  private drawTaskIcon(ctx: Ctx, kind: TaskKind, cx: number, cy: number): void {
    const c = Math.round(cx), y = Math.round(cy);
    switch (kind) {
      case 'extinguishFire':
        px(ctx, c - 1, y - 4, 3, 2, '#e0482e'); px(ctx, c - 2, y - 2, 5, 3, '#ff8a3a'); px(ctx, c - 1, y - 1, 2, 2, '#ffe08a'); break;
      case 'shutValve':
      case 'patchPipe':
        px(ctx, c - 1, y - 4, 3, 2, '#3f9bd8'); px(ctx, c - 3, y - 2, 7, 3, '#3f9bd8'); px(ctx, c - 2, y + 1, 4, 1, '#2a6e9e'); break;
      case 'tripBreaker':
      case 'resetBreaker':
        px(ctx, c, y - 4, 3, 2, '#e5c04c'); px(ctx, c - 2, y - 2, 4, 2, '#e5c04c'); px(ctx, c - 1, y, 3, 1, '#e5c04c'); px(ctx, c - 2, y + 1, 3, 2, '#e5c04c'); break;
      case 'dryCell':
        px(ctx, c - 3, y, 7, 2, '#8fb6cc'); px(ctx, c - 2, y + 2, 5, 1, '#6b93aa'); break;
      case 'eat':
        px(ctx, c - 3, y - 1, 5, 2, '#e9dcc0'); px(ctx, c + 2, y - 3, 2, 5, '#c8b893'); break;
      case 'warmUp':
        px(ctx, c - 2, y - 3, 5, 5, '#ffb45e'); px(ctx, c - 1, y - 2, 3, 3, '#ffe08a'); break;
      default:
        px(ctx, c - 2, y - 1, 4, 2, '#8a8272');
    }
  }

  private drawFire(ctx: Ctx, cx: number, baseY: number, intensity: number, t: number, cell: number): void {
    const n = 3;
    const maxH = 10 + intensity * 20;
    for (let i = 0; i < n; i++) {
      const ph = Math.floor(t * 11 + i * 1.7 + cell * 0.37) % 3;
      const fx = cx - 8 + i * 7;
      const h = Math.round(maxH * (0.55 + 0.2 * i + 0.12 * ((ph + i) % 3) / 2));
      const w = i === 1 ? 7 : 5;
      px(ctx, fx - w / 2, baseY - h, w, h, '#d9422a');
      px(ctx, fx - w / 2 + 1, baseY - Math.round(h * 0.78), w - 2, Math.round(h * 0.78), '#ff8a3a');
      px(ctx, fx - 1, baseY - Math.round(h * 0.5), 2, Math.round(h * 0.5), '#ffe08a');
      // flicking tip
      px(ctx, fx + (ph - 1), baseY - h - 2, 2, 3, ph === 1 ? '#ffcf5a' : '#ff8a3a');
    }
    // charred base
    px(ctx, cx - 10, baseY - 2, 20, 2, 'rgba(30,20,22,0.65)');
  }

  private drawArc(ctx: Ctx, cx: number, cy: number, t: number, seed: number, strength: number): void {
    const flick = Math.floor(t * 26) % 2 === 0;
    if (!flick) return;
    const r = 9 * strength;
    ctx.strokeStyle = 'rgba(190,236,255,0.45)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r * 0.3, cy - r * 0.7);
    ctx.lineTo(cx + r * 0.6, cy + r * 0.4);
    ctx.lineTo(cx + r, cy - r * 0.2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r * 0.3, cy - r * 0.7);
    ctx.lineTo(cx + r * 0.6, cy + r * 0.4);
    ctx.lineTo(cx + r, cy - r * 0.2);
    ctx.stroke();
    const s = Math.floor(seed) % 9;
    if (s < 3) {
      px(ctx, cx + (s - 1) * 5, cy - 12, 2, 2, '#fff2a8');
      px(ctx, cx - 10 + s * 5, cy + 9, 1, 2, '#bfe9ff');
    }
  }

  // ------------------------------------------------------------------ running gear (wheels, springs, jacks)
  private drawRunningGear(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const c = this.cur;
    const veh = world.vehicle;
    const ch = world.chassis;
    const axles: { key: 'front' | 'rear'; st: typeof veh.axles.front; def: typeof ch.frontAxle }[] = [
      { key: 'front', st: veh.axles.front, def: ch.frontAxle },
      { key: 'rear', st: veh.axles.rear, def: ch.rearAxle },
    ];

    // jacks
    const jp = veh.jacks.progress;
    if (jp > 0.02) {
      for (const jx of [ch.jacks.anchorRearX, ch.jacks.anchorFrontX]) {
        const a = { x: jx, y: -0.98 };
        const rw = this.localToBuffer(c, a.x, a.y);
        const wx = c.vx + c.cosT * a.x - c.sinT * a.y;
        const rs = sampleRoad(world, wx);
        const footSy = VIEW_OY - (rs.y - c.camY) * PX_PER_M;
        const topY = rw.y;
        const targetFootY = footSy - 3;
        const curFootY = topY + (targetFootY - topY) * jp;
        px(ctx, rw.x - 2, topY, 4, curFootY - topY, '#2a2c38');
        px(ctx, rw.x - 1, topY, 2, curFootY - topY, '#9aa3b2');
        px(ctx, rw.x - 9, curFootY, 18, 4, '#221c28');
        px(ctx, rw.x - 8, curFootY + 1, 16, 2, '#f08a3a');
        if (jp > 0.2) px(ctx, rw.x - 2, topY, 4, 3, jp > 0.95 ? '#7fbf7a' : '#ffcf5a');
      }
    }

    for (const ax of axles) {
      const anchor = this.localToBuffer(c, ax.def.anchorLocal.x, ax.def.anchorLocal.y);
      const contactX = ax.st.contactX;
      const rs = sampleRoad(world, contactX);
      const wheelCx = this.cur.vScreenX + (contactX - c.camX) * PX_PER_M;
      const wheelCy = VIEW_OY - (rs.y + ax.def.wheelRadiusM - c.camY) * PX_PER_M;
      // coil spring from anchor down to wheel top
      const topY = anchor.y;
      const bottomY = wheelCy - ax.def.wheelRadiusM * 0.55;
      const len = Math.max(4, bottomY - topY);
      const coils = 5;
      ctx.strokeStyle = '#2a2c38';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(anchor.x, topY);
      for (let i = 0; i <= coils * 2; i++) {
        const yy = topY + (len * i) / (coils * 2);
        const xx = anchor.x + (i === 0 || i === coils * 2 ? 0 : i % 2 === 0 ? -5 : 5);
        ctx.lineTo(xx, yy);
      }
      ctx.lineTo(anchor.x, bottomY);
      ctx.stroke();
      ctx.strokeStyle = ax.st.contact ? '#d9a441' : '#7a6a54';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(anchor.x, topY);
      for (let i = 0; i <= coils * 2; i++) {
        const yy = topY + (len * i) / (coils * 2);
        const xx = anchor.x + (i === 0 || i === coils * 2 ? 0 : i % 2 === 0 ? -5 : 5);
        ctx.lineTo(xx, yy);
      }
      ctx.lineTo(anchor.x, bottomY);
      ctx.stroke();
      // axle hub bracket
      px(ctx, anchor.x - 4, anchor.y - 3, 8, 5, '#221c28');
      px(ctx, anchor.x - 3, anchor.y - 2, 6, 3, '#8a94a8');

      // wheel
      const wr = Math.round(ax.def.wheelRadiusM * PX_PER_M); // ~22px
      circlePx(ctx, wheelCx, wheelCy, wr + 1, '#15131c');
      circlePx(ctx, wheelCx, wheelCy, wr, '#242731');
      ringPx(ctx, wheelCx, wheelCy, wr - 4, '#323644');
      circlePx(ctx, wheelCx, wheelCy, Math.round(wr * 0.56), '#8a90a2');
      circlePx(ctx, wheelCx, wheelCy, Math.round(wr * 0.56) - 2, '#c3c8d4');
      circlePx(ctx, wheelCx, wheelCy, Math.round(wr * 0.3), '#4a4f5e');
      // spokes (rotate with wheelSpinRad)
      const a0 = ax.st.wheelSpinRad;
      for (let s = 0; s < 4; s++) {
        const aa = a0 + (s * Math.PI) / 4;
        for (let k = 4; k <= wr * 0.5; k += 3) {
          px(ctx, wheelCx + Math.cos(aa) * k, wheelCy + Math.sin(aa) * k, 2, 2, k > wr * 0.4 ? '#5d6374' : '#697082');
        }
      }
      circlePx(ctx, wheelCx, wheelCy, 3, '#2b2f3d');
      circlePx(ctx, wheelCx, wheelCy, 1, '#ffd27a');
    }
    void cold; void t;
  }

  /** chassis-local meters → buffer coordinates */
  private localToBuffer(c: Pose, lx: number, ly: number): { x: number; y: number } {
    const wx = c.vx + c.cosT * lx - c.sinT * ly;
    const wy = c.vy + c.sinT * lx + c.cosT * ly;
    return { x: 320 + (wx - c.camX) * PX_PER_M, y: VIEW_OY - (wy - c.camY) * PX_PER_M };
  }

  // ------------------------------------------------------------------ atmosphere: night tint, snow, warm lights
  private drawAtmosphere(ctx: Ctx, world: WorldState, cold: number, t: number, opts: RenderOptions): void {
    // hover highlight ring on hit region
    const hover = this.hitRegions.find((r) => opts.hoverBufX >= r.x - r.w / 2 && opts.hoverBufX <= r.x + r.w / 2 && opts.hoverBufY >= r.y - r.h / 2 && opts.hoverBufY <= r.y + r.h / 2);
    if (hover) {
      ctx.strokeStyle = 'rgba(255,240,200,0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(hover.x - hover.w / 2) + 0.5, Math.round(hover.y - hover.h / 2) + 0.5, hover.w, hover.h);
    }

    // night tint
    if (cold > 0.02) {
      ctx.fillStyle = `rgba(10,16,44,${(0.46 * cold).toFixed(3)})`;
      ctx.fillRect(0, 26, VIEW_W, VIEW_H - 36 + 10);
      // Hmm: keep sky tinted too but lighter (sky already blends night colors) → tint only below horizon area
    }

    // snow
    if (cold > 0.6) {
      if (!this.snow) {
        this.snow = [];
        for (let i = 0; i < 70; i++) this.snow.push({ x: this.rand() * VIEW_W, y: this.rand() * VIEW_H, sp: 18 + this.rand() * 34, ph: this.rand() * 6.28, sz: this.rand() < 0.3 ? 2 : 1 });
      }
      if (opts.dtSim > 0) {
        for (const f of this.snow) {
          f.y += f.sp * opts.dtSim;
          f.x -= (10 + f.sp * 0.45) * opts.dtSim + Math.sin(t * 1.5 + f.ph) * 0.25;
          if (f.y > VIEW_H + 2) { f.y = -3; f.x = this.rand() * (VIEW_W + 60); }
          if (f.x < -4) f.x += VIEW_W + 8;
        }
      }
      for (const f of this.snow) px(ctx, f.x, f.y, f.sz, f.sz, `rgba(236,243,255,${f.sz === 2 ? 0.85 : 0.65})`);
    }

    // additive warm lights
    const c = this.cur;
    const eng = world.vehicle.engine;
    const strength = 0.22 + 0.78 * cold;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glow = (x: number, y: number, r: number, color: string) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    // headlight beam
    const hl = this.localToBuffer(c, 3.6, -0.18);
    glow(hl.x + 26, hl.y, 120, `rgba(255,222,150,${(0.20 * strength).toFixed(3)})`);
    glow(hl.x, hl.y, 14, `rgba(255,240,200,${(0.5 * strength).toFixed(3)})`);
    // interior lamp
    const lightsOn = world.derived.lightsOn === true && this.flickerT <= 0;
    if (lightsOn) {
      const lamp = this.localToBuffer(c, 0.72, 0.9);
      glow(lamp.x, lamp.y + 20, 150, `rgba(255,196,110,${(0.26 * strength).toFixed(3)})`);
    }
    // heater glow when V_cab open
    const cabOn = !!getValves(world).find((v) => v.label === 'V_cab' && v.open);
    const cabTemp = getTemps(world).engineC;
    if (cabOn && cabTemp > 35) {
      const hpt = this.localToBuffer(c, -0.22, 0.72);
      glow(hpt.x, hpt.y, 46, `rgba(255,150,70,${(0.22 * strength).toFixed(3)})`);
    }
    // fires
    for (const f of getFires(world)) {
      const ca = this.localToBuffer(c, ((cellX(f.cell, 12) + 0.5 - 6) * 32) / 64, ((1.5 - cellY(f.cell, 12)) * 32) / 64);
      void ca;
      const ix = cellX(f.cell, 12) * 32 + 16;
      const iy = (3 - cellY(f.cell, 12)) * 32 + 20;
      const b = this.localToBuffer(c, (ix - 192) / 64, (64 - iy) / 64);
      glow(b.x, b.y, 90, `rgba(255,120,50,${(0.38 * strength).toFixed(3)})`);
    }
    // short-circuit electric flash
    for (const f of world.power.faults) {
      if (Math.floor(t * 26) % 2 !== 0) continue;
      const ix = cellX(f.cell, 12) * 32 + 16, iy = (3 - cellY(f.cell, 12)) * 32 + 16;
      const b = this.localToBuffer(c, (ix - 192) / 64, (64 - iy) / 64);
      glow(b.x, b.y, 62, 'rgba(150,220,255,0.4)');
    }
    // brake lights
    if (world.vehicle.cruise.brake > 0.25 && world.vehicle.mode === 'driving') {
      const tl = this.localToBuffer(c, -3.3, -0.66);
      glow(tl.x, tl.y, 22, 'rgba(255,70,60,0.4)');
    }
    // rear / front position lamps at night
    if (cold > 0.3) {
      const tl = this.localToBuffer(c, -3.3, -0.68);
      glow(tl.x, tl.y, 12, `rgba(255,80,70,${(0.25 * cold).toFixed(3)})`);
    }
    ctx.restore();
    void eng;
  }

  private drawDebug(ctx: Ctx, world: WorldState): void {
    const v = world.vehicle;
    const lines = [
      `tick ${world.tick} x=${v.x.toFixed(1)} v=${(v.vx * 3.6).toFixed(1)}km/h θ=${(v.theta * 57.3).toFixed(1)}° jolt=${v.jolt.toFixed(1)}`,
      `mass ${v.mass.totalKg.toFixed(0)}kg comX=${v.mass.comLocal.x.toFixed(3)} I=${v.mass.inertiaKgM2.toFixed(0)}`,
      `eng ${v.engine.mechKW.toFixed(1)}kW heat=${(v.engine.heatW / 1000).toFixed(1)}kW alt=${v.engine.alternatorAvailW.toFixed(0)}W derate=${v.engine.derated}`,
      `axles F=${v.axles.front.normalN.toFixed(0)} R=${v.axles.rear.normalN.toFixed(0)} comp=${(v.axles.front.compressionM * 100).toFixed(1)}/${(v.axles.rear.compressionM * 100).toFixed(1)}cm`,
      `tasks=${world.taskBoard.tasks.filter(Boolean).length} steals=${getPowerSummary(world).socKWh.toFixed(2)}kWh`,
      `pipe joint=${getPipeSummary(world).oldJointIntegrity.toFixed(2)} p=${getPipeSummary(world).maxPressureBar.toFixed(2)}bar`,
    ];
    px(ctx, 6, 246, 250, lines.length * 10 + 6, 'rgba(10,10,20,0.72)');
    lines.forEach((l, i) => {
      ctx.font = '7px "Courier New", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#bfe9ff';
      ctx.fillText(l, 10, 250 + i * 10);
    });
    ctx.textBaseline = 'middle';
  }
}

export { R, rgb, mix, px, circlePx };
