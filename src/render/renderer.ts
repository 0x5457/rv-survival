// Read-only pixel renderer (Dave-the-Diver-inspired rich pixel art):
// layered sky/clouds/mesas/road backdrop, cached cozy RV shell + cabin background, detailed machines & chibi crew,
// animated pipes/wires/liquids/fire/electric arcs, warm lighting, snow, floating feedback text & hazard callouts.
// Never mutates the simulation: consumes WorldState / selectors + presentation options only.
import { VIEW_W, VIEW_H, PX_PER_M, BIT_N, BIT_E, BIT_S, BIT_W } from '../core/constants';
import { cellIdx, cellX, cellY, clamp, lerp } from '../core/grid-utils';
import type { WorldState, MachineInstance, DomainEvent, TaskKind } from '../core/types';
import { getValves, getValveByLabel, getBreaker, getTemps, getFires, findMachineByKind, sampleRoad } from '../core/selectors';
import {
  PAL, px, polyPx, circlePx, ringPx, ellipsePx, linePx, pipePx, textPx, glow, rgb, mixHex, clamp01,
  buildCabinBackground, buildShellSprite, type Ctx, type RGB,
} from './art';
import { drawMachine, drawCrewSprite, drawDrum } from './actors';

const VIEW_OX = 320;
const VIEW_OY = 170;

// ------------------------------------------------------------------ exports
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

export interface BuildOverlayView {
  ghost: { cell: number; valid: boolean }[];
  selectedCell: number;
  hoverCell: number;
  label: string;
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
  buildOverlay?: BuildOverlayView | null;
}

interface Particle {
  ix: number;
  iy: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  grav: number;
  kind: 'drop' | 'spark' | 'smoke' | 'ember' | 'dust' | 'steam' | 'mist';
  floor: number;
}

interface FloatText {
  ix: number;
  iy: number;
  text: string;
  color: string;
  size: number;
  life: number;
  max: number;
}

interface SnowFlake {
  x: number;
  y: number;
  sp: number;
  ph: number;
  sz: number;
  depth: number;
}

interface Pose {
  vx: number;
  vy: number;
  theta: number;
  cosT: number;
  sinT: number;
  camX: number;
  camY: number;
  vScreenX: number;
  vScreenY: number;
}

const MACHINE_LABELS: Record<string, string> = {
  engine: '引擎', fuelTank: '燃油箱', battery: '电池组', radiator: '散热器', cabinHeater: '暖风换热器',
  waterTank: '净水箱', wasteTank: '废水箱', pump: '生活水泵', breaker: '主断路器 K', junctionBox: '接线盒',
  light: '车灯', faucet: '水龙头',
};
const VALVE_NAMES: Record<string, string> = { V_water: '净水阀', V_cab: '暖风阀', V_rad: '散热阀' };

const SKY_DUSK: RGB[] = [[40, 34, 92], [124, 62, 122], [232, 112, 108], [255, 184, 106]];
const SKY_NIGHT: RGB[] = [[8, 12, 34], [15, 24, 58], [25, 40, 84], [42, 64, 110]];
const DUSK_U = [0, 0.4, 0.74, 1];

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: Ctx;

  private particles: Particle[] = [];
  private arcs: { cell: number; ttl: number; seed: number }[] = [];
  private floats: FloatText[] = [];
  private shake = 0;
  private flash = 0;
  private flickerT = 0;
  private camX: number | null = null;
  private camY: number | null = null;
  private prevVeh: { x: number; y: number; theta: number } | null = null;
  private prevCrew: Record<number, { x: number; y: number }> = {};
  private fxRng = 0x51f15e;
  private leakAcc = 0;
  private smokeAcc = 0;
  private emberAcc = 0;
  private snow: SnowFlake[] | null = null;
  private hitRegions: HitRegion[] = [];
  private tooltip: { x: number; y: number; title: string; sub: string } | null = null;
  private cur: Pose = { vx: 0, vy: 0, theta: 0, cosT: 1, sinT: 0, camX: 0, camY: 0, vScreenX: VIEW_OX, vScreenY: VIEW_OY };
  private alpha = 1;
  private cabinBg: HTMLCanvasElement | null = null;
  private shellBg: HTMLCanvasElement | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    canvas.width = VIEW_W;
    canvas.height = VIEW_H;
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2D context unavailable');
    this.ctx = c;
    this.ctx.imageSmoothingEnabled = false;
  }

  // ------------------------------------------------------------------ lifecycle
  reset(): void {
    this.particles = [];
    this.arcs = [];
    this.floats = [];
    this.shake = 0;
    this.flash = 0;
    this.flickerT = 0;
    this.camX = null;
    this.camY = null;
    this.prevVeh = null;
    this.prevCrew = {};
    this.snow = null;
    this.hitRegions = [];
    this.tooltip = null;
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

  /** QA/dev fast-forward: advance visual fx (particles, floats, arcs) alongside a host.step() taken while paused. */
  fastForwardFx(world: WorldState, dt: number): void {
    this.updateFx(world, dt);
    for (const f of this.floats) f.life -= dt;
    this.floats = this.floats.filter((f) => f.life > 0);
  }

  /** Capture previous transforms before a sim step so render() can interpolate. */
  capturePrev(world: WorldState): void {
    const v = world.vehicle;
    this.prevVeh = { x: v.x, y: v.y, theta: v.theta };
    const pc: Record<number, { x: number; y: number }> = {};
    for (const c of world.crew) if (c) pc[c.id] = { x: c.pos.x, y: c.pos.y };
    this.prevCrew = pc;
  }

  // ------------------------------------------------------------------ coordinate transforms
  private cellToI(cell: number): { ix: number; iy: number } {
    return { ix: cellX(cell, 12) * 32 + 16, iy: (3 - cellY(cell, 12)) * 32 + 16 };
  }

  private localToBuffer(c: Pose, lx: number, ly: number): { x: number; y: number } {
    const wx = c.vx + c.cosT * lx - c.sinT * ly;
    const wy = c.vy + c.sinT * lx + c.cosT * ly;
    return { x: VIEW_OX + (wx - c.camX) * PX_PER_M, y: VIEW_OY - (wy - c.camY) * PX_PER_M };
  }

  private interiorToBuffer(ix: number, iy: number): { x: number; y: number } {
    return this.localToBuffer(this.cur, (ix - 192) / 64, (64 - iy) / 64);
  }

  /** Buffer coordinates of an interior grid cell center (QA / build UI helpers). */
  cellToBuffer(cell: number): { x: number; y: number } {
    const cx = cellX(cell, 12), cy = cellY(cell, 12);
    return this.interiorToBuffer(cx * 32 + 16, (3 - cy) * 32 + 16);
  }

  bufferToCell(bufX: number, bufY: number): number {
    const c = this.cur;
    const wx = c.camX + (bufX - VIEW_OX) / PX_PER_M;
    const wy = c.camY - (bufY - VIEW_OY) / PX_PER_M;
    const dx = wx - c.vx;
    const dy = wy - c.vy;
    const lx = dx * c.cosT + dy * c.sinT;
    const ly = -dx * c.sinT + dy * c.cosT;
    const cx = Math.floor(lx / 0.5 + 6);
    const cy = Math.floor(ly / 0.5 + 2);
    if (cx < 0 || cy < 0 || cx >= 12 || cy >= 4) return -1;
    return cellIdx(cx, cy, 12);
  }

  private addHit(r: { kind: HitRegion['kind']; id: string; numId: number; label: string; sub: string; ix: number; iy: number }): void {
    const c = this.cur;
    const lx = (r.ix - 192) / 64;
    const ly = (64 - r.iy) / 64;
    const p = this.localToBuffer(c, lx, ly);
    this.hitRegions.push({ kind: r.kind, id: r.id, numId: r.numId, label: r.label, sub: r.sub, x: p.x, y: p.y, w: 26, h: 26 });
  }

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

  // ------------------------------------------------------------------ fx helpers
  private rand(): number {
    const next = (this.fxRng = (this.fxRng + 0x6d2b79f5) >>> 0);
    let t = next;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private sp(kind: Particle['kind'], ix: number, iy: number, vx: number, vy: number, life: number, color: string, size: number, grav: number, floor = 126): void {
    if (this.particles.length > 420) return;
    this.particles.push({ ix, iy, vx, vy, life, max: life, size, color, grav, kind, floor });
  }

  private burst(cell: number, kind: Particle['kind'], count: number, speed: number, life: number, color: string, size: number, grav: number, upBias = 0, floor = 126): void {
    const { ix, iy } = this.cellToI(cell);
    for (let i = 0; i < count; i++) {
      const a = this.rand() * Math.PI * 2;
      const s = speed * (0.3 + this.rand() * 0.85);
      this.sp(kind, ix + (this.rand() - 0.5) * 14, iy + (this.rand() - 0.5) * 10, Math.cos(a) * s, Math.sin(a) * s - upBias, life * (0.55 + this.rand() * 0.75), color, size + Math.round(this.rand()), grav, floor);
    }
  }

  private float(ix: number, iy: number, text: string, color: string, size = 9): void {
    if (this.floats.length > 12) this.floats.shift();
    this.floats.push({ ix, iy, text, color, size, life: 1.5, max: 1.5 });
  }

  private machineCenterI(m: MachineInstance): { ix: number; iy: number } {
    return { ix: (m.x + m.w / 2) * 32, iy: (3 - (m.y + m.h - 1)) * 32 + m.h * 16 };
  }

  private valveIx(world: WorldState, label: string): { ix: number; iy: number } {
    if (label === 'V_water') {
      for (const e of world.pipes.edges) {
        if (e && e.valve && e.valve.label === 'V_water') {
          const a = this.cellToI(e.a), b = this.cellToI(e.b);
          return { ix: (a.ix + b.ix) / 2, iy: (a.iy + b.iy) / 2 };
        }
      }
    }
    const kind = label === 'V_cab' ? 'cabinHeater' : 'radiator';
    const m = findMachineByKind(world, kind);
    if (m) {
      const c = this.machineCenterI(m);
      return { ix: c.ix, iy: c.iy - 10 };
    }
    return { ix: 192, iy: 20 };
  }

  pushEvents(events: DomainEvent[], world: WorldState): void {
    for (const e of events) {
      switch (e.type) {
        case 'pipeBurst':
          this.shake = Math.max(this.shake, 6);
          this.burst(e.cell, 'drop', 26, 92, 0.85, '#aee6ff', 2, 280);
          this.burst(e.cell, 'mist', 8, 34, 0.7, 'rgba(205,240,255,0.75)', 3, 30, 14);
          this.float(this.cellToI(e.cell).ix, this.cellToI(e.cell).iy - 18, '爆管!', '#ffd0c0', 11);
          break;
        case 'pipeLeakStarted':
          this.burst(e.cell, 'drop', 8, 44, 0.6, '#aee6ff', 1, 280);
          break;
        case 'shortCircuit':
          this.arcs.push({ cell: e.cell, ttl: 0.34, seed: Math.floor(this.rand() * 9999) });
          this.shake = Math.max(this.shake, 3.5);
          this.flash = Math.max(this.flash, 0.5);
          this.burst(e.cell, 'spark', 14, 110, 0.45, '#fff2a8', 1, 200);
          this.float(this.cellToI(e.cell).ix, this.cellToI(e.cell).iy - 24, '短路!', '#bff4ff', 12);
          break;
        case 'breakerTripped':
          this.flickerT = 0.9;
          this.shake = Math.max(this.shake, 2.5);
          this.flash = Math.max(this.flash, 0.25);
          {
            const br = findMachineByKind(world, 'breaker');
            if (br) {
              const c = this.machineCenterI(br);
              this.burst(cellIdx(br.x, br.y, 12), 'spark', 6, 55, 0.35, '#ffd27a', 1, 170);
              this.float(c.ix - 12, c.iy - 16, '跳闸!', '#ff9a7a', 11);
            }
          }
          break;
        case 'breakerChanged':
          this.flickerT = Math.max(this.flickerT, 0.3);
          break;
        case 'fireStarted':
          this.burst(e.cell, 'smoke', 7, 24, 1.5, '#4b4452', 4, -18, 16);
          this.burst(e.cell, 'ember', 8, 40, 0.6, '#ffb44a', 1, -24, 16);
          this.shake = Math.max(this.shake, 2);
          this.float(this.cellToI(e.cell).ix, this.cellToI(e.cell).iy - 22, '起火!', '#ffb45e', 11);
          break;
        case 'fireOut':
          this.burst(e.cell, 'steam', 8, 22, 1.1, '#dfe6f0', 2, -24, 18);
          break;
        case 'ballastMoved':
          this.burst(e.cell, 'dust', 9, 28, 0.6, '#d4c8ae', 2, -4, 6);
          {
            const c = this.cellToI(e.cell);
            this.float(c.ix, c.iy - 14, '配重变了', '#ffe08a', 9);
          }
          break;
        case 'valveChanged': {
          let label = '';
          if (e.valveKind === 'pipe') label = '净水阀 V_water';
          else {
            const v = getValves(world).find((vv) => vv.kind === 'heat' && vv.edgeId === e.edgeId);
            if (v) label = `${VALVE_NAMES[v.label] ?? v.label} ${{ V_water: 'V_water', V_cab: 'V_cab', V_rad: 'V_rad' }[v.label] ?? ''}`;
          }
          if (label) {
            const base = label.split(' ')[0];
            const code = label.split(' ')[1] ?? '';
            const p = this.valveIx(world, code);
            this.float(p.ix, p.iy - 16, `${base}${e.open ? '开启' : '关闭'}`, e.open ? '#a8e8a0' : '#ffc0b0', 9);
          }
          break;
        }
        case 'engineDerated':
          if (e.on) {
            const eng = findMachineByKind(world, 'engine');
            if (eng) {
              const c = this.machineCenterI(eng);
              this.float(c.ix, c.iy - 24, '过热降额!', '#ff9a7a', 11);
            }
          }
          break;
        case 'pumpFinished': {
          const tank = findMachineByKind(world, 'waterTank');
          if (tank) {
            const c = this.machineCenterI(tank);
            this.float(c.ix, c.iy - 16, '+190 kg 压向车尾', '#ffe08a', 10);
          }
          this.burst(cellIdx(1, 1, 12), 'drop', 10, 30, 0.6, '#aee6ff', 1, 250);
          break;
        }
        case 'arrivedAtPOI':
          this.float(192, 22, '抵达芦湾营地!', '#ffe08a', 13);
          break;
        default:
          break;
      }
    }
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
      vx, vy, theta: thetaSnap, cosT: Math.cos(thetaSnap), sinT: Math.sin(thetaSnap),
      camX: this.camX, camY: this.camY, vScreenX: VIEW_OX,
      vScreenY: Math.round(VIEW_OY - (vy - this.camY) * PX_PER_M),
    };

    const t = world.tick / 60;
    this.hitRegions = [];
    if (!this.cabinBg) this.cabinBg = buildCabinBackground();
    if (!this.shellBg) this.shellBg = buildShellSprite();

    if (opts.dtSim > 0) this.updateFx(world, opts.dtSim);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - opts.dtReal * 1.2 - opts.dtSim * 13);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - opts.dtReal * 2.4 - opts.dtSim * 1.6);
    if (this.flickerT > 0) this.flickerT = Math.max(0, this.flickerT - opts.dtSim);
    // floats use sim time
    if (opts.dtSim > 0) {
      for (const f of this.floats) f.life -= opts.dtSim;
      this.floats = this.floats.filter((f) => f.life > 0);
    }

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
    this.drawClouds(ctx, world, cold, t);
    this.drawBackdrop(ctx, world, cold, t);
    this.drawRoad(ctx, world, cold, t);

    // ground shadow under RV
    const roadYHere = sampleRoad(world, vx).y;
    const shadowSy = VIEW_OY - (roadYHere - this.cur.camY) * PX_PER_M;
    ellipsePx(ctx, VIEW_OX, shadowSy + 5, 196, 10, 'rgba(8,6,18,0.26)');
    ellipsePx(ctx, VIEW_OX, shadowSy + 4, 150, 6, 'rgba(8,6,18,0.24)');

    // body + interior (rotated around vehicle origin)
    ctx.save();
    ctx.translate(this.cur.vScreenX, this.cur.vScreenY);
    ctx.rotate(-thetaSnap);
    ctx.drawImage(this.shellBg, -SHELL_DX, -SHELL_DY);
    this.drawShellDynamic(ctx, world, cold, t);
    ctx.save();
    ctx.translate(-192, -64);
    ctx.beginPath();
    ctx.rect(0, 0, 384, 128);
    ctx.clip();
    this.drawInterior(ctx, world, opts, cold, t);
    ctx.restore();
    ctx.restore();

    // running gear (screen space, attached to ground)
    this.drawRunningGear(ctx, world, cold, t);

    ctx.restore(); // shake

    // screen flash (short-circuit / sparks) before atmosphere tint
    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(200,236,255,${(this.flash * 0.28).toFixed(3)})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    this.drawAtmosphere(ctx, world, cold, t, opts);
    this.drawFloats(ctx, world, cold);
    this.drawHazardCues(ctx, world, t);
    if (opts.buildOverlay) this.drawBuildOverlay(ctx, opts.buildOverlay, t);
    if (opts.debug) this.drawDebug(ctx, world);
    if (opts.hoverBufX >= 0 && opts.hoverBufY >= 0 && !opts.buildOverlay) {
      const hov = this.hitTest(opts.hoverBufX, opts.hoverBufY);
      if (hov) {
        ctx.strokeStyle = 'rgba(255,240,200,0.85)';
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(hov.x - hov.w / 2) + 0.5, Math.round(hov.y - hov.h / 2) + 0.5, hov.w, hov.h);
      }
    }
  }

  // ------------------------------------------------------------------ fx update
  private updateFx(world: WorldState, dt: number): void {
    for (const a of this.arcs) a.ttl -= dt;
    this.arcs = this.arcs.filter((a) => a.ttl > 0);

    // leaking / burst pipes: continuous spray
    for (const e of world.pipes.edges) {
      if (!e || e.leakRateKgPerS <= 0) continue;
      const hasFluid = e.contents.some((c) => c.kg > 1e-4);
      const burst = e.integrity <= 1e-6;
      if (!hasFluid && !burst) continue;
      this.leakAcc += Math.min(16, 5 + e.leakRateKgPerS * 4.5) * dt;
      const ca = this.cellToI(e.a), cb = this.cellToI(e.b);
      const mx = (ca.ix + cb.ix) / 2, my = (ca.iy + cb.iy) / 2;
      while (this.leakAcc >= 1) {
        this.leakAcc -= 1;
        this.sp('drop', mx + (this.rand() - 0.5) * 8, my + 2, (this.rand() - 0.5) * 52, -44 - this.rand() * 62, 0.55 + this.rand() * 0.35, this.rand() < 0.4 ? '#d6f6ff' : '#8fd8f6', 1 + Math.round(this.rand() * 1.4), 270);
      }
    }
    // engine heat / exhaust steam
    const engM = findMachineByKind(world, 'engine');
    const engNodeT = engM && engM.tempNodeId >= 0 ? world.thermal.nodes[engM.tempNodeId]?.tempC ?? 0 : 0;
    if (engM && world.vehicle.engine.running && engNodeT > 82) {
      this.smokeAcc += 2.2 * dt;
      const c = this.machineCenterI(engM);
      while (this.smokeAcc >= 1) {
        this.smokeAcc -= 1;
        this.sp('steam', c.ix + 14 + (this.rand() - 0.5) * 4, (3 - (engM.y + engM.h - 1)) * 32 - 2, (this.rand() - 0.5) * 10, -14 - this.rand() * 10, 0.8 + this.rand() * 0.5, '#e9eef6', 2 + Math.round(this.rand() * 2), -8, -20);
      }
    }
    // fires: smoke + embers + heat sparks
    for (const f of getFires(world)) {
      const c = this.cellToI(f.cell);
      this.smokeAcc += 5 * dt;
      while (this.smokeAcc >= 1) {
        this.smokeAcc -= 1;
        this.sp('smoke', c.ix + (this.rand() - 0.5) * 16, c.iy - 4, (this.rand() - 0.5) * 16, -18 - this.rand() * 16, 1.0 + this.rand() * 0.7, this.rand() < 0.5 ? '#4d4656' : '#6a6076', 3 + Math.round(this.rand() * 3), -8, -14);
      }
      this.emberAcc += 7 * dt;
      while (this.emberAcc >= 1) {
        this.emberAcc -= 1;
        this.sp('ember', c.ix + (this.rand() - 0.5) * 16, c.iy + 4, (this.rand() - 0.5) * 34, -34 - this.rand() * 46, 0.5 + this.rand() * 0.45, this.rand() < 0.4 ? '#ffe08a' : '#ffb44a', 1 + Math.round(this.rand()), -18, -14);
      }
    }
    // crew work feedback: extinguisher mist / mopping sparkles
    for (const cr of world.crew) {
      if (!cr || cr.activity !== 'working' || !cr.taskId) continue;
      const task = world.taskBoard.tasks[cr.taskId];
      if (!task) continue;
      if (task.kind === 'extinguishFire' && task.target.kind === 'cell') {
        const tc = this.cellToI(task.target.cell);
        this.leakAcc += 9 * dt;
        while (this.leakAcc >= 1) {
          this.leakAcc -= 1;
          this.sp('mist', tc.ix + (this.rand() - 0.5) * 18, tc.iy + (this.rand() - 0.5) * 14, (this.rand() - 0.5) * 26, -12 - this.rand() * 18, 0.45 + this.rand() * 0.3, 'rgba(226,244,255,0.85)', 2 + Math.round(this.rand() * 2), -18, -20);
        }
      } else if (task.kind === 'dryCell') {
        const ci = cellIdx(cr.cell % 12, 0, 12);
        const tc = this.cellToI(ci);
        if (this.rand() < dt * 9) this.sp('spark', tc.ix + (this.rand() - 0.5) * 22, 126, (this.rand() - 0.5) * 20, -22 - this.rand() * 16, 0.4, '#bff4ff', 1, 60);
      }
    }

    // integrate
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.grav * dt;
      if (p.kind === 'smoke' || p.kind === 'steam' || p.kind === 'mist') {
        p.vx *= 1 - 0.8 * dt;
      }
      p.ix += p.vx * dt;
      p.iy += p.vy * dt;
      if ((p.kind === 'drop' || p.kind === 'spark') && p.iy > p.floor) {
        p.iy = p.floor;
        p.vy *= -0.28;
        p.vx *= 0.55;
        if (p.kind === 'drop') p.life = Math.min(p.life, 0.14);
        else p.life = Math.min(p.life, 0.1);
      }
    }
    this.particles = this.particles.filter((p) => p.life > 0 && p.ix > -40 && p.ix < 430 && p.iy > -60 && p.iy < 190);
  }

  // ------------------------------------------------------------------ sky, clouds, backdrop, road
  private skyColor(stops: RGB[], u: number): RGB {
    const uu = clamp01(u);
    let i = 0;
    while (i < 2 && uu > DUSK_U[i + 1]) i++;
    const k = clamp01((uu - DUSK_U[i]) / (DUSK_U[i + 1] - DUSK_U[i]));
    return [lerp(stops[i][0], stops[i + 1][0], k), lerp(stops[i][1], stops[i + 1][1], k), lerp(stops[i][2], stops[i + 1][2], k)];
  }

  private drawSky(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const stops: RGB[] = SKY_DUSK.map((c, i) => [
      lerp(c[0], SKY_NIGHT[i][0], cold), lerp(c[1], SKY_NIGHT[i][1], cold), lerp(c[2], SKY_NIGHT[i][2], cold),
    ]);
    const skyH = 208;
    for (let y = 0; y < skyH; y++) {
      ctx.fillStyle = rgb(this.skyColor(stops, y / (skyH - 1)));
      ctx.fillRect(0, y, VIEW_W, 1);
    }
    ctx.fillStyle = rgb(stops[3]);
    ctx.fillRect(0, skyH, VIEW_W, VIEW_H - skyH);

    // stars
    if (cold > 0.2) {
      const vis = clamp01((cold - 0.2) / 0.4);
      for (let i = 0; i < 110; i++) {
        const sd = ((i + 7) * 2654435761) >>> 0;
        const sx = (sd % 640 + ((sd >>> 9) % 9)) % 640;
        const sy = ((sd >>> 4) % 150) + 4;
        const tw = 0.55 + 0.45 * Math.sin(t * (1.2 + (i % 5) * 0.3) + i * 1.3);
        const base = 0.35 + 0.55 * (((sd >>> 16) % 100) / 100);
        const a = clamp01(vis * base * tw);
        if (a < 0.06) continue;
        const big = sd % 13 === 0;
        const col = big ? `rgba(230,238,255,${a.toFixed(2)})` : `rgba(200,214,255,${(a * 0.9).toFixed(2)})`;
        px(ctx, sx, sy, big ? 2 : 1, big ? 2 : 1, col);
        if (big) {
          px(ctx, sx - 1, sy, 1, 1, `rgba(200,214,255,${(a * 0.5).toFixed(2)})`);
          px(ctx, sx + 2, sy + 1, 1, 1, `rgba(200,214,255,${(a * 0.5).toFixed(2)})`);
          px(ctx, sx + 1, sy - 1, 1, 1, `rgba(200,214,255,${(a * 0.5).toFixed(2)})`);
          px(ctx, sx, sy + 2, 1, 1, `rgba(200,214,255,${(a * 0.5).toFixed(2)})`);
        }
      }
      // occasional shooting star
      const cycle = (t + 3) % 11;
      if (cold > 0.55 && cycle < 0.55) {
        const u = cycle / 0.55;
        const sx = 420 - u * 110;
        const sy = 26 + u * 34;
        for (let k = 0; k < 8; k++) px(ctx, sx + k * 3, sy - k * 1.1, 2 - Math.floor(k / 4), 1, `rgba(230,240,255,${((1 - u) * (1 - k / 8) * 0.9).toFixed(2)})`);
      }
    }

    // sun (dusk, sinking as cold rises)
    const sunY = lerp(114, 186, cold);
    const sunA = clamp01(1 - cold * 0.95);
    if (sunA > 175 / 1000) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, 56, sunY, 86, `rgba(255,150,90,${(0.22 * sunA).toFixed(3)})`);
      glow(ctx, 56, sunY, 40, `rgba(255,196,120,${(0.34 * sunA).toFixed(3)})`);
      ctx.restore();
      circlePx(ctx, 56, sunY, 13, `rgba(255,226,160,${(0.95 * sunA).toFixed(3)})`);
      circlePx(ctx, 54, sunY - 2, 9, `rgba(255,246,214,${(0.95 * sunA).toFixed(3)})`);
      // sun band cut (retro sunset stripes)
      px(ctx, 40, sunY + 3, 32, 1, rgb(this.skyColor(stops, sunY / skyH), 0.6 * sunA));
      px(ctx, 43, sunY + 6, 26, 1, rgb(this.skyColor(stops, sunY / skyH), 0.75 * sunA));
    }
    // crescent moon at night
    if (cold > 0.32) {
      const mv = clamp01((cold - 0.32) / 0.35);
      const mx = 62, my = 54;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      glow(ctx, mx, my, 54, `rgba(150,180,255,${(0.16 * mv).toFixed(3)})`);
      ctx.restore();
      circlePx(ctx, mx, my, 12, `rgba(232,238,255,${(0.95 * mv).toFixed(3)})`);
      circlePx(ctx, mx - 3, my - 3, 8, `rgba(255,255,255,${(0.65 * mv).toFixed(3)})`);
      const cut = this.skyColor(stops, my / skyH);
      circlePx(ctx, mx + 5, my - 3, 10, rgb(cut, mv));
      px(ctx, mx - 5, my + 2, 2, 2, `rgba(200,214,255,${(0.5 * mv).toFixed(3)})`);
      px(ctx, mx - 1, my + 5, 1, 1, `rgba(200,214,255,${(0.45 * mv).toFixed(3)})`);
    }
  }

  private drawClouds(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const camX = this.cur.camX;
    const clouds: { x0: number; y: number; s: number; f: number; layer: number }[] = [
      { x0: 40, y: 52, s: 1.25, f: 0.018, layer: 0 },
      { x0: 300, y: 38, s: 0.9, f: 0.014, layer: 0 },
      { x0: 520, y: 76, s: 1.5, f: 0.022, layer: 1 },
      { x0: 760, y: 46, s: 1.1, f: 0.018, layer: 0 },
      { x0: 980, y: 66, s: 1.35, f: 0.026, layer: 1 },
    ];
    const wrap = 900;
    for (const c of clouds) {
      const x = (((c.x0 - camX * PX_PER_M * c.f * 6) % wrap) + wrap) % wrap - 130;
      const y = c.y + (this.cur.camY - 1.7) * PX_PER_M * c.f * 1.6;
      if (x < -160 || x > VIEW_W + 80) continue;
      this.drawCloud(ctx, x, y, c.s, cold, c.layer === 0);
      void t;
    }
  }

  private drawCloud(ctx: Ctx, x: number, y: number, s: number, cold: number, far: boolean): void {
    // 3-tone sunset clouds: shadow body, mid, sun-lit underside rim; at night turn into deep blue shapes with moon rim
    const body = mixHex(far ? '#63447e' : '#6a4784', '#1a2550', cold);
    const bodyLo = mixHex(far ? '#5a3a74' : '#7a4f8c', '#131c40', cold);
    const rim = mixHex(far ? '#c9749a' : '#f08a92', '#3a4c84', cold);
    const rimHi = mixHex(far ? '#ffb48a' : '#ffcf9a', '#5a70a8', cold);
    const rx = Math.round(30 * s), ry = Math.round(10 * s);
    // shadow body
    ellipsePx(ctx, x, y + Math.round(4 * s), rx, ry, bodyLo);
    ellipsePx(ctx, x - Math.round(16 * s), y + Math.round(3 * s), Math.round(16 * s), Math.round(7 * s), bodyLo);
    ellipsePx(ctx, x + Math.round(18 * s), y + Math.round(3 * s), Math.round(18 * s), Math.round(8 * s), bodyLo);
    // main lumps
    ellipsePx(ctx, x - Math.round(6 * s), y, rx - 3, ry - 2, body);
    ellipsePx(ctx, x - Math.round(20 * s), y - Math.round(2 * s), Math.round(12 * s), Math.round(6 * s), body);
    ellipsePx(ctx, x + Math.round(14 * s), y - Math.round(1 * s), Math.round(14 * s), Math.round(6 * s), body);
    ellipsePx(ctx, x + Math.round(30 * s), y + Math.round(1 * s), Math.round(10 * s), Math.round(5 * s), body);
    // flat-ish bottom + sunset rim light
    ellipsePx(ctx, x + Math.round(4 * s), y + Math.round(6 * s), rx - 6, Math.max(2, Math.round(4 * s)), rim);
    ellipsePx(ctx, x + Math.round(6 * s), y + Math.round(7 * s), rx - 16, Math.max(1, Math.round(2 * s)), rimHi);
    // wispy tips
    ellipsePx(ctx, x - Math.round(30 * s), y - Math.round(4 * s), Math.round(8 * s), 2, body);
    ellipsePx(ctx, x + Math.round(6 * s), y - Math.round(6 * s), Math.round(9 * s), 2, body);
  }

  private drawBackdrop(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const camX = this.cur.camX;
    const camY = this.cur.camY;

    // ---- layer 1: far mountain range (parallax 0.035)
    {
      const f = 0.035;
      const baseY = 178 + (camY - 1.7) * PX_PER_M * f;
      const haze = mixHex('#c9789a', '#1c2a58', cold);
      const bodyC = mixHex('#6d4a8a', '#16234c', cold);
      ctx.fillStyle = haze;
      ctx.fillRect(0, Math.round(baseY - 26), VIEW_W, 260);
      for (let sx = -8; sx <= VIEW_W + 8; sx += 4) {
        const u = camX * PX_PER_M * f * 6 + sx;
        const h = 30 + 17 * Math.sin(u * 0.011) + 10 * Math.sin(u * 0.027 + 1.3) + 5 * Math.sin(u * 0.063 + 0.4);
        const top = baseY - Math.max(6, h);
        px(ctx, sx, top, 5, 300, bodyC);
        // snow / rim lit crest
        px(ctx, sx, top, 5, 1, mixHex('#ffd0a0', '#7f9de0', cold));
        if (h > 40) px(ctx, sx, top + 1, 5, 2, mixHex('#f4b48c', '#4f6cae', cold));
      }
    }
    // ---- layer 1.5: mid ridge (parallax 0.07)
    {
      const f = 0.07;
      const baseY = 190 + (camY - 1.7) * PX_PER_M * f;
      const bodyC = mixHex('#5a3f7c', '#121d44', cold);
      const rimC = mixHex('#ff9a7e', '#4a66a8', cold);
      for (let sx = -6; sx <= VIEW_W + 6; sx += 6) {
        const u = camX * PX_PER_M * f * 6 + sx;
        const h = 22 + 13 * Math.sin(u * 0.009 + 2.2) + 7 * Math.sin(u * 0.024 + 0.7) + 3 * Math.sin(u * 0.05);
        const top = baseY - Math.max(4, h);
        px(ctx, sx, top, 7, 320, bodyC);
        px(ctx, sx, top, 7, 1, rimC);
        if (((sx / 6) | 0) % 7 === 0) px(ctx, sx + 2, top + 3, 2, 6, rimC); // ridge facet glint
      }
    }
    // ---- layer 2: chunky mesas (parallax 0.16) with strata & silhouette cacti / poles (parallax 0.36)
    {
      const f = 0.16;
      const baseY = 204 + (camY - 1.7) * PX_PER_M * f;
      const bodyC = mixHex('#473362', '#0f1938', cold * 0.92);
      const darkC = mixHex('#392a52', '#0b132e', cold * 0.92);
      const lipC = mixHex('#ffa57e', '#4262a4', cold);
      const lip2C = mixHex('#ffd09a', '#6f8fcf', cold);
      const cols: { sx: number; top: number; h: number }[] = [];
      for (let sx = -6; sx <= VIEW_W + 6; sx += 6) {
        const u = camX * PX_PER_M * f * 6 + sx;
        const m = Math.sin(u * 0.0085 + 2.1) * 0.5 + 0.5 + Math.sin(u * 0.023 + 0.4) * 0.22;
        let h = 3 + 2 * Math.sin(u * 0.1);
        if (m > 0.58) h = 32 + 6 * Math.sin(u * 0.05) + 3 * Math.sin(u * 0.2);
        else if (m > 0.45) h = 14 + 3 * Math.sin(u * 0.07);
        const top = baseY - Math.max(2, h);
        cols.push({ sx, top, h });
        px(ctx, sx, top, 7, 300, h > 20 ? bodyC : darkC);
        // rim light on top
        px(ctx, sx, top, 7, 1, lipC);
        px(ctx, sx + 1, top + 1, 5, 1, lipC);
        if (h > 28) px(ctx, sx + 2, top + 1, 3, 1, lip2C);
        // strata lines on mesas
        if (h > 24) {
          px(ctx, sx, top + 9, 7, 1, 'rgba(12,10,30,0.25)');
          px(ctx, sx, top + 16, 7, 1, 'rgba(12,10,30,0.2)');
          px(ctx, sx, top + 23, 7, 1, 'rgba(12,10,30,0.18)');
          px(ctx, sx + 4, top + 6, 2, 4, 'rgba(255,200,160,0.12)');
        }
      }
      // --- silhouette saguaro cacti & telegraph poles on a nearer parallax plane (0.36)
      const f2 = 0.36;
      const base2 = 212 + (camY - 1.7) * PX_PER_M * f2;
      const silC = mixHex('#33274e', '#0a1226', cold);
      const rim2 = mixHex('#ff9f7c', '#3f5a98', cold);
      const scroll = camX * PX_PER_M * f2 * 6;
      for (let i = 0; i < 16; i++) {
        const wx = i * 118 + 40 + ((i * 53) % 31);
        let sx = ((wx - scroll) % 1900 + 1900) % 1900 - 40;
        if (sx > VIEW_W + 30) continue;
        // telegraph pole every 4th
        if (i % 4 === 1) {
          const ph = 46;
          px(ctx, sx, base2 - ph, 3, ph, silC);
          px(ctx, sx - 7, base2 - ph + 6, 17, 3, silC);
          px(ctx, sx - 5, base2 - ph + 10, 2, 2, silC);
          px(ctx, sx + 8, base2 - ph + 10, 2, 2, silC);
          px(ctx, sx, base2 - ph, 3, 1, rim2);
          // wires to next pole
          for (let k = 0; k < 3; k++) {
            const x0 = sx - 7 + k * 6, x1 = sx + 118 - 7 + k * 6;
            for (let q = 0; q <= 10; q++) {
              const u = q / 10;
              const yy = base2 - ph + 6 + Math.round(Math.sin(u * Math.PI) * 7);
              px(ctx, lerp(x0, x1, u), yy, 3, 1, `rgba(22,16,40,${(0.55).toFixed(2)})`);
            }
          }
        } else {
          // saguaro cactus
          const ch = 18 + (i % 3) * 5;
          const cw = 4;
          px(ctx, sx, base2 - ch, cw, ch, silC);
          px(ctx, sx, base2 - ch, 1, ch, rim2);
          // arms
          px(ctx, sx - 5, base2 - ch + 8, 5, 3, silC);
          px(ctx, sx - 5, base2 - ch + 3, 3, 8, silC);
          px(ctx, sx + cw, base2 - ch + 11, 5, 3, silC);
          px(ctx, sx + cw + 2, base2 - ch + 6, 3, 8, silC);
          px(ctx, sx - 5, base2 - ch + 3, 1, 5, rim2);
        }
      }
    }
    void t;
  }

  private drawRoad(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const camX = this.cur.camX, camY = this.cur.camY;
    const step = 2;
    // collect samples
    const pts: { sx: number; sy: number; surf: string; wx: number }[] = [];
    for (let sx = -4; sx <= VIEW_W + 4; sx += step) {
      const wx = camX + (sx - VIEW_OX) / PX_PER_M;
      const rs = sampleRoad(world, wx);
      pts.push({ sx, sy: VIEW_OY - (rs.y - camY) * PX_PER_M, surf: rs.surface, wx });
    }
    // ---- roadside flora / rocks behind the road surface (parallax 1.8 – far shoulder)
    for (let wx = Math.floor((camX - 14) / 7) * 7; wx < camX + 14; wx += 7) {
      const hsh = Math.abs(Math.imul(wx * 265443576819 + 19, 40503)) % 1000;
      const rs = sampleRoad(world, wx);
      const sx = VIEW_OX + (wx - camX) * PX_PER_M;
      const sy = VIEW_OY - (rs.y - camY) * PX_PER_M;
      const kind = hsh % 7;
      const sil = mixHex('#3a2c54', '#0c1630', cold);
      const lit = mixHex('#ff9e7a', '#4a64a0', cold);
      if (kind === 0) {
        // desert bush
        ellipsePx(ctx, sx, sy - 3, 7, 4, sil);
        ellipsePx(ctx, sx - 4, sy - 5, 4, 3, sil);
        ellipsePx(ctx, sx + 3, sy - 6, 4, 3, sil);
        px(ctx, sx - 5, sy - 8, 3, 1, lit);
        px(ctx, sx + 2, sy - 9, 3, 1, lit);
      } else if (kind === 3) {
        // small rock
        polyPx(ctx, [[sx - 6, sy + 2], [sx - 3, sy - 4], [sx + 2, sy - 6], [sx + 6, sy - 1], [sx + 7, sy + 2]], sil);
        px(ctx, sx - 2, sy - 4, 4, 1, lit);
        px(ctx, sx, sy - 5, 2, 1, mixHex('#c9848e', '#3a4f88', cold));
      } else if (kind === 5) {
        // grass tuft
        for (let k = 0; k < 4; k++) px(ctx, sx - 4 + k * 2 + (k % 2), sy - 5 - (k % 3) * 2, 1, 6 + (k % 3) * 2, sil);
      }
    }
    // ---- earth body cross-section (stratified soil / rock)
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const top = a.sy + 2;
      const depth = clamp((300 - top) / 80, 0, 1);
      px(ctx, a.sx, top + 3, step + 1, 400, mixHex('#3a2e4a', '#1f1932', 0.3 + depth * 0.5));
      px(ctx, a.sx, top + 15, step + 1, 400, mixHex('#2b223c', '#181329', 0.5 + depth * 0.4));
      px(ctx, a.sx, top + 30, step + 1, 400, mixHex('#231b33', '#110e20', 0.6));
      if (i % 4 === 0) {
        const hsh = Math.abs(Math.imul(Math.floor(a.wx * 3) + 11, 2654435761)) % 100;
        px(ctx, a.sx, top + 8 + (hsh % 9), 2, 1, 'rgba(150,120,150,0.25)');
        if (hsh % 3 === 0) px(ctx, a.sx + 1, top + 18 + (hsh % 12), 2, 2, 'rgba(120,100,140,0.35)');
        if (hsh % 5 === 0) px(ctx, a.sx, top + 34 + (hsh % 10), 2, 1, 'rgba(90,75,110,0.4)');
      }
    }
    // ---- road surface fill
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const asphalt = a.surf === 'asphalt';
      const col = asphalt ? mixHex('#484d63', '#262c48', cold * 0.55) : mixHex('#7d6a58', '#3c3448', cold * 0.5);
      px(ctx, a.sx, a.sy - 1, step + 1, 5, col);
      px(ctx, a.sx, a.sy - 1, step + 1, 2, asphalt ? mixHex('#8b93ad', '#4a5580', cold * 0.55) : mixHex('#b49c80', '#5a5270', cold * 0.5));
      px(ctx, a.sx, a.sy + 3, step + 1, 2, asphalt ? mixHex('#33374c', '#1a1f38', cold * 0.5) : mixHex('#5e5044', '#2c2638', cold * 0.5));
      // speckles
      if (i % 3 === 0) {
        const hsh = Math.abs(Math.imul(a.wx * 17 + 7, 2654435761)) % 100;
        if (asphalt && hsh < 34) px(ctx, a.sx, a.sy + 1 + (hsh % 5), 2, 1, 'rgba(156,164,190,0.4)');
        if (!asphalt && hsh < 55) px(ctx, a.sx, a.sy + 1 + (hsh % 5), 2, 1, 'rgba(196,176,148,0.5)');
      }
    }

    // ---- roadside reflector posts every 25 m (foreground, just behind road surface line)
    const firstPost = Math.floor((camX - 6) / 25) * 25;
    for (let wx = firstPost; wx < camX + 8; wx += 25) {
      const sx = VIEW_OX + (wx - camX) * PX_PER_M;
      const rs = sampleRoad(world, wx);
      const sy = VIEW_OY - (rs.y - camY) * PX_PER_M;
      if (sx < -10 || sx > VIEW_W + 10) continue;
      px(ctx, sx - 1, sy - 15, 4, 16, O_C('26,18,38'));
      px(ctx, sx, sy - 14, 2, 14, mixHex('#cfc4b0', '#6c7396', cold * 0.5));
      px(ctx, sx, sy - 14, 1, 13, mixHex('#f4ead6', '#9aa6cc', cold * 0.5));
      px(ctx, sx - 2, sy - 17, 6, 4, O_C('26,18,38'));
      px(ctx, sx - 1, sy - 16, 4, 2, '#ff9a3e');
      px(ctx, sx, sy - 16, 1, 1, '#ffe7b0');
    }

    // ---- distance markers every 500 m
    for (let wx = 250; wx <= world.road.poiX; wx += 500) {
      const sx = VIEW_OX + (wx - camX) * PX_PER_M;
      if (sx < -30 || sx > VIEW_W + 30) continue;
      const rs = sampleRoad(world, wx);
      const sy = VIEW_OY - (rs.y - camY) * PX_PER_M;
      px(ctx, sx - 3, sy - 24, 6, 26, 'rgba(20,14,32,1)');
      px(ctx, sx - 2, sy - 23, 4, 24, '#8a5c3a');
      px(ctx, sx - 2, sy - 23, 1, 24, '#c08a56');
      px(ctx, sx - 9, sy - 36, 18, 13, O_C('26,18,38'));
      px(ctx, sx - 8, sy - 35, 16, 11, '#f0e2c4');
      px(ctx, sx - 7, sy - 34, 14, 2, '#fff7de');
      px(ctx, sx - 5, sy - 30, 10, 1, '#8a5c3a');
      px(ctx, sx - 5, sy - 27, 6, 1, '#8a5c3a');
      px(ctx, sx + 3, sy - 29, 3, 3, '#3f95a6');
    }

    // ---- arrival sign at POI (oasis camp) with bunting + lantern
    {
      const signWx = world.road.poiX - 35;
      const sx = VIEW_OX + (signWx - camX) * PX_PER_M;
      if (sx > -80 && sx < VIEW_W + 90) {
        const rs = sampleRoad(world, signWx);
        const sy = VIEW_OY - (rs.y - camY) * PX_PER_M;
        px(ctx, sx - 3, sy - 36, 6, 38, O_C('26,18,38'));
        px(ctx, sx - 2, sy - 35, 4, 36, '#8a5c3a');
        px(ctx, sx - 2, sy - 35, 1, 36, '#c08a56');
        px(ctx, sx - 24, sy - 52, 54, 20, O_C('26,18,38'));
        px(ctx, sx - 23, sy - 51, 52, 18, '#2f707e');
        px(ctx, sx - 23, sy - 51, 52, 3, '#7ccfda');
        px(ctx, sx - 23, sy - 36, 52, 3, '#1f4e5a');
        // pictogram: sun + dunes
        circlePx(ctx, sx + 14, sy - 43, 4, '#ffd88a');
        polyPx(ctx, [[sx - 12, sy - 35], [sx - 2, sy - 44], [sx + 8, sy - 35]], '#f4e6c7');
        polyPx(ctx, [[sx + 2, sy - 35], [sx + 14, sy - 46], [sx + 26, sy - 35]], '#c9b48c');
        // bunting on top
        for (let k = 0; k < 5; k++) {
          const fx = sx - 20 + k * 11;
          px(ctx, fx, sy - 56, 6, 4, O_C('26,18,38'));
          px(ctx, fx + 1, sy - 55, 4, 2, ['#e8853c', '#f6e8c9', '#4d9fae', '#c86486', '#e8853c'][k]);
        }
        px(ctx, sx - 24, sy - 57, 56, 1, '#1c1428');
        // little lantern hanging from pole
        px(ctx, sx - 11, sy - 44, 1, 6, '#1c1428');
        circlePx(ctx, sx - 11, sy - 41, 3, '#ffd27a');
        circlePx(ctx, sx - 11, sy - 41, 1, '#fff8dc');
      }
    }
    void t;
  }

  // ------------------------------------------------------------------ RV shell dynamic bits
  private drawShellDynamic(ctx: Ctx, world: WorldState, cold: number, t: number): void {
    const speed = Math.abs(world.vehicle.vx);
    // wind turbine blades (hub at local px (-10, -101), local-down coords inside rotated ctx)
    const hx = -10, hy = -101;
    const spin = t * (1.1 + speed * 0.95);
    for (let b = 0; b < 3; b++) {
      const a = spin + (b * Math.PI * 2) / 3;
      const c = Math.cos(a), s = Math.sin(a);
      // blade: two segments tapered with pixel lines
      const midX = hx + c * 6, midY = hy + s * 6, tipX = hx + c * 11.5, tipY = hy + s * 11.5;
      linePx(ctx, hx, hy, midX, midY, O_D(), 4);
      linePx(ctx, midX, midY, tipX, tipY, O_D(), 3);
      linePx(ctx, hx, hy, midX, midY, '#f6ecd6', 2);
      linePx(ctx, midX, midY, tipX, tipY, '#f6ecd6', 1);
      px(ctx, tipX - 1, tipY - 1, 2, 2, '#ff9a3e');
    }
    circlePx(ctx, hx, hy, 4, O_D());
    circlePx(ctx, hx, hy, 3, '#c3ccd8');
    circlePx(ctx, hx, hy, 1, '#ffd27a');

    // snow cap on roof / luggage / AC when cold
    if (cold > 0.5) {
      const sv = clamp01((cold - 0.5) / 0.4);
      const snow = `rgba(240,247,255,${(0.9 * sv).toFixed(2)})`;
      const snowLo = `rgba(160,196,232,${(0.85 * sv).toFixed(2)})`;
      for (let x = -198; x < 152; x += 6) {
        const bump = Math.round(Math.sin(x * 0.14) * 0.6 + Math.sin(x * 0.05 + 1) * 0.9) + 1;
        px(ctx, x, -88 - bump, 6, bump + 1, snow);
        px(ctx, x, -88, 6, 1, snowLo);
      }
      // on luggage top
      px(ctx, -170, -110, 58, 3, snow);
      px(ctx, -105, -105, 26, 2, snow);
      px(ctx, -78, -102, 26, 2, snow);
      // on AC unit
      px(ctx, 36, -106, 58, 3, snow);
      px(ctx, 40, -108, 40, 2, snow);
    }
  }

  // ------------------------------------------------------------------ interior
  private drawInterior(ctx: Ctx, world: WorldState, opts: RenderOptions, cold: number, t: number): void {
    const gw = world.grid.w, gh = world.grid.h;
    // cached cozy cabin background
    if (this.cabinBg) ctx.drawImage(this.cabinBg, 0, 0);

    // heat overlay (debug view)
    if (opts.heatView) {
      for (let c = 0; c < gw * gh; c++) {
        const n = world.thermal.nodes[world.thermal.nodeOfCell[c]];
        if (!n) continue;
        const u = clamp01((n.tempC + 15) / 120);
        const cx = cellX(c, gw) * 32, cy = (3 - cellY(c, gw)) * 32;
        ctx.fillStyle = rgb([lerp(40, 240, u), lerp(90, 70, u), lerp(230, 50, u)], 0.32);
        ctx.fillRect(cx, cy, 32, 32);
        textPx(ctx, `${Math.round(n.tempC)}°`, cx + 16, cy + 8, '#ffffff', 8);
      }
    }

    // warm dust motes floating in cabin (cheap, deterministic)
    for (let i = 0; i < 8; i++) {
      const mx = 30 + ((i * 97 + Math.sin(t * 0.3 + i) * 16 + t * 3) % 340 + 340) % 340;
      const my = 34 + ((i * 53 + Math.cos(t * 0.23 + i * 2) * 12 + Math.sin(t * 0.15 + i) * 10) % 76 + 76) % 76;
      px(ctx, mx, my, 1, 1, `rgba(255,232,190,${(0.28 + 0.22 * Math.sin(t * 1.3 + i * 2)).toFixed(2)})`);
    }

    // dynamic windows
    for (let c = 0; c < gw * gh; c++) {
      if (world.grid.struct[c] === 'window') this.drawWindow(ctx, cellX(c, gw) * 32, (3 - cellY(c, gw)) * 32, cold, t);
    }

    // machines
    for (const m of world.machines) {
      if (!m) continue;
      drawMachine(ctx, world, m, t, cold);
      if (m.kind !== 'breaker') {
        const c = this.machineCenterI(m);
        this.addHit({ kind: 'machine', id: `machine_${m.id}`, numId: m.id, label: MACHINE_LABELS[m.kind] ?? m.name, sub: this.machineSubtitle(world, m), ix: c.ix, iy: c.iy });
      }
    }

    // wires from masks (under the pipes & valves so plumbing reads clearly)
    this.drawWires(ctx, world, t);

    // heat pipes + V_cab / V_rad
    this.drawHeatPipes(ctx, world, t);

    // water pipes + V_water
    this.drawWaterPipes(ctx, world, t);

    // liquids
    this.drawLiquids(ctx, world, t);

    // items (ballast drums)
    for (const it of world.items) {
      if (!it) continue;
      const cx = cellX(it.cell, gw) * 32, cy = (3 - cellY(it.cell, gw)) * 32;
      drawDrum(ctx, cx, cy, opts.selectedItemId === it.id, world.vehicle.mode === 'parked', t);
      this.addHit({ kind: 'ballast', id: `ballast_${it.id}`, numId: it.id, label: it.name, sub: world.vehicle.mode === 'parked' ? '点击选择，再点空地板格搬移' : '驻车后可搬移（调整配重）', ix: cx + 16, iy: cy + 22 });
    }

    // crew (with chibi sprites & task bubbles)
    this.drawCrew(ctx, world, t);

    // fire
    const fires = getFires(world);
    for (const f of fires) {
      const cx = cellX(f.cell, gw) * 32 + 16, cy = (3 - cellY(f.cell, gw)) * 32 + 32;
      this.drawFire(ctx, cx, cy, f.intensity, t, f.cell);
    }

    // electric arcs (persistent faults + event arcs)
    const flick26 = Math.floor(t * 26) % 2 === 0;
    for (const f of world.power.faults) {
      const c = this.cellToI(f.cell);
      this.drawArc(ctx, c.ix, c.iy, t, f.cell * 1.7 + 0.3, 0.62, flick26);
    }
    for (const a of this.arcs) {
      const c = this.cellToI(a.cell);
      this.drawArc(ctx, c.ix, c.iy, t, a.seed, clamp(a.ttl / 0.3, 0.5, 1), true);
    }

    // particles (interior space)
    for (const p of this.particles) {
      const a = clamp01(p.life / p.max);
      if (p.kind === 'smoke' || p.kind === 'steam' || p.kind === 'mist') {
        ctx.globalAlpha = (p.kind === 'smoke' ? 0.42 : 0.34) * Math.min(1, a * 1.9);
        px(ctx, p.ix, p.iy, p.size, p.size, p.color);
        if (p.kind === 'smoke') px(ctx, p.ix + 1, p.iy - 1, Math.max(1, p.size - 2), 1, 'rgba(160,150,175,0.5)');
        ctx.globalAlpha = 1;
      } else if (p.kind === 'ember') {
        ctx.globalAlpha = Math.min(1, a * 1.8);
        px(ctx, p.ix, p.iy, p.size, p.size, p.color);
        ctx.globalAlpha = 1;
      } else if (p.kind === 'drop') {
        ctx.globalAlpha = Math.min(1, a * 2);
        px(ctx, p.ix, p.iy, p.size + 1, p.size + 1, '#2f6c98');
        px(ctx, p.ix, p.iy, p.size, p.size, p.color);
        px(ctx, p.ix, p.iy, 1, 1, '#ffffff');
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = Math.min(1, a * 1.9);
        px(ctx, p.ix, p.iy, p.size, p.size, p.color);
        ctx.globalAlpha = 1;
      }
    }

    // selected ballast placement hints
    if (opts.selectedItemId) {
      for (let x = 0; x < gw; x++) {
        const c = cellIdx(x, 0, gw);
        const occupied = world.items.some((it) => it && it.cell === c);
        if (world.grid.machineAt[c] !== 0 || occupied) continue;
        const ix = x * 32, iy = 3 * 32;
        const pulse = 0.45 + 0.35 * Math.sin(t * 6 + x);
        ctx.strokeStyle = `rgba(255,214,130,${pulse.toFixed(2)})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(ix + 3.5, iy + 3.5, 25, 25);
        ctx.setLineDash([]);
        px(ctx, ix + 14, iy + 13, 4, 6, `rgba(255,214,130,${pulse.toFixed(2)})`);
      }
    }
  }

  private drawWindow(ctx: Ctx, x: number, y: number, cold: number, t: number): void {
    const O = PAL.outline;
    // frame
    px(ctx, x + 1, y + 1, 30, 30, O);
    px(ctx, x + 2, y + 1, 28, 28, '#8a6248');
    px(ctx, x + 2, y + 1, 28, 2, '#c99868');
    px(ctx, x + 2, y + 3, 28, 24, '#f2e3c2');
    px(ctx, x + 3, y + 4, 26, 22, '#d8c49c');
    // glass
    const glassTop = mixHex('#3f5596', '#0c1638', cold);
    const glassMid = mixHex('#c26a92', '#1a2a5e', cold);
    const glassLow = mixHex('#ffb26a', '#2f4c8c', cold);
    px(ctx, x + 5, y + 6, 22, 9, glassTop);
    px(ctx, x + 5, y + 15, 22, 7, glassMid);
    px(ctx, x + 5, y + 22, 22, 4, glassLow);
    // dither transition bands
    for (let i = 0; i < 22; i += 2) {
      px(ctx, x + 5 + i, y + 14, 1, 1, i % 4 === 0 ? glassMid : glassTop);
      px(ctx, x + 5 + i, y + 21, 1, 1, i % 4 === 2 ? glassMid : glassLow);
    }
    // dusk sun / clouds or night stars & moon
    if (cold < 0.55) {
      circlePx(ctx, x + 20, y + 19, 3, 'rgba(255,236,180,0.95)');
      ellipsePx(ctx, x + 11, y + 10, 6, 2, 'rgba(255,200,160,0.65)');
      ellipsePx(ctx, x + 22, y + 12, 4, 1, 'rgba(255,200,160,0.5)');
    } else {
      const mv = clamp01((cold - 0.55) / 0.3);
      for (const [sx, sy] of [[9, 9], [16, 12], [13, 8], [23, 10], [19, 16]] as [number, number][]) {
        px(ctx, x + sx, y + sy, 1, 1, `rgba(230,238,255,${(0.85 * mv).toFixed(2)})`);
      }
      circlePx(ctx, x + 21, y + 12, 4, `rgba(232,238,255,${mv.toFixed(2)})`);
      circlePx(ctx, x + 23, y + 11, 3, rgb([14, 24, 56]));
    }
    // snow drift on sill at night
    if (cold > 0.5) {
      px(ctx, x + 5, y + 24, 22, 2, '#dceafc');
      px(ctx, x + 7, y + 25, 8, 1, '#ffffff');
    }
    // glass reflection streaks
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    polyPx(ctx, [[x + 6, y + 12], [x + 12, y + 6], [x + 15, y + 6], [x + 6, y + 15]], 'rgba(255,255,255,0.20)');
    polyPx(ctx, [[x + 20, y + 13], [x + 26, y + 7], [x + 27, y + 9], [x + 21, y + 15]], 'rgba(255,255,255,0.14)');
    // mullions
    px(ctx, x + 15, y + 6, 2, 20, '#f2e3c2');
    px(ctx, x + 16, y + 6, 1, 20, '#d8c49c');
    px(ctx, x + 5, y + 14, 22, 2, '#f2e3c2');
    px(ctx, x + 5, y + 15, 22, 1, '#d8c49c');
    // little cactus pot on sill
    px(ctx, x + 11, y + 23, 7, 3, O);
    px(ctx, x + 12, y + 24, 5, 1, '#c66a42');
    px(ctx, x + 13, y + 19, 2, 4, '#3f8a5c');
    px(ctx, x + 13, y + 19, 1, 3, '#6cc088');
    px(ctx, x + 12, y + 21, 1, 1, '#3f8a5c');
    px(ctx, x + 15, y + 21, 1, 1, '#3f8a5c');
    // outer drop shadow
    px(ctx, x + 1, y + 31, 30, 1, 'rgba(10,8,20,0.35)');
    void t;
  }

  private drawHeatPipes(ctx: Ctx, world: WorldState, t: number): void {
    const cabOn = !!getValveByLabel(world, 'V_cab')?.open;
    const radOn = !!getValveByLabel(world, 'V_rad')?.open;
    const engM = findMachineByKind(world, 'engine');
    const heaterM = findMachineByKind(world, 'cabinHeater');
    const radM = findMachineByKind(world, 'radiator');
    if (!engM) return;
    const ec = this.machineCenterI(engM);
    const engTop = (3 - (engM.y + engM.h - 1)) * 32;
    const jx = ec.ix;
    const jy = engTop + 10;
    // engine manifold junction
    circlePx(ctx, jx, jy, 5, PAL.outline);
    circlePx(ctx, jx, jy, 4, '#59657f');
    circlePx(ctx, jx, jy, 2, cabOn || radOn ? '#ffb45e' : '#6b5450');
    px(ctx, jx - 2, jy - 2, 2, 2, '#fff2d0');

    const drawRun = (pts: number[][], open: boolean, phase: number, hot: boolean) => {
      const base = open ? (hot ? '#e07a3f' : '#c9653a') : '#6b5a58';
      const hi = open ? '#ffc27a' : '#9a8580';
      for (let i = 1; i < pts.length; i++) {
        pipePx(ctx, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], base, hi, PAL.outline, 8);
      }
      // elbow joints
      for (let i = 1; i < pts.length - 1; i++) {
        circlePx(ctx, pts[i][0], pts[i][1], 4, PAL.outline);
        circlePx(ctx, pts[i][0], pts[i][1], 3, open ? '#d9733c' : '#7a6660');
        px(ctx, pts[i][0] - 1, pts[i][1] - 1, 2, 2, hi);
      }
      if (open) {
        const speed = 28;
        for (let i = 1; i < pts.length; i++) {
          const x0 = pts[i - 1][0], y0 = pts[i - 1][1], x1 = pts[i][0], y1 = pts[i][1];
          const len = Math.hypot(x1 - x0, y1 - y0);
          if (len < 1) continue;
          for (let d = 2; d < len - 2; d += 9) {
            const off = ((d - ((t * speed + phase * 9) % 9) + 9) % 9);
            if (off < 4) {
              const k = d / len;
              const px0 = Math.round(lerp(x0, x1, k)) - 1, py0 = Math.round(lerp(y0, y1, k)) - 1;
              px(ctx, px0, py0, 3, 2, '#ffe7a8');
            }
          }
        }
      }
    };

    if (heaterM) {
      const hc = this.machineCenterI(heaterM);
      const path: number[][] = [[jx, jy], [jx, hc.iy], [hc.ix, hc.iy]];
      drawRun(path, cabOn, 0, world.vehicle.engine.mechKW > 0);
      const horiz = Math.abs(jx - hc.ix) > 26;
      const vx = horiz ? hc.ix + (jx - hc.ix) * 0.4 : hc.ix;
      const vy = horiz ? hc.iy : (jy + hc.iy) / 2;
      this.drawValve(ctx, vx, vy, cabOn, '2', t, '暖风阀 V_cab', `${cabOn ? '开启（废热进驾驶室）' : '关闭'} · 快捷键 2`);
      this.addHit({ kind: 'valve', id: 'V_cab', numId: 2, label: '暖风阀 V_cab', sub: `${cabOn ? '开启（废热进驾驶室）' : '关闭'} · 快捷键 2`, ix: vx, iy: vy });
    }
    if (radM) {
      const rc = this.machineCenterI(radM);
      const path: number[][] = [[jx, jy], [rc.ix, jy], [rc.ix, rc.iy]];
      drawRun(path, radOn, 0.5, world.vehicle.engine.mechKW > 0);
      const horiz = Math.abs(rc.ix - jx) > 26;
      const vx = horiz ? jx + (rc.ix - jx) * 0.55 : rc.ix;
      const vy = horiz ? jy : (jy + rc.iy) / 2;
      this.drawValve(ctx, vx, vy, radOn, '3', t, '散热阀 V_rad', `${radOn ? '开启（废热去散热器）' : '关闭'} · 快捷键 3`);
      this.addHit({ kind: 'valve', id: 'V_rad', numId: 3, label: '散热阀 V_rad', sub: `${radOn ? '开启（废热去散热器）' : '关闭'} · 快捷键 3`, ix: vx, iy: vy });
    }
  }

  private drawValve(ctx: Ctx, x: number, y: number, open: boolean, key: string, t: number, _name: string, _sub: string): void {
    x = Math.round(x);
    y = Math.round(y);
    // soft drop shadow
    circlePx(ctx, x + 1, y + 2, 9, 'rgba(8,6,16,0.4)');
    // brass hex body
    circlePx(ctx, x, y, 9, PAL.outline);
    circlePx(ctx, x, y, 8, '#9a6a2a');
    circlePx(ctx, x, y, 7, '#d9a441');
    px(ctx, x - 5, y - 6, 5, 2, '#ffe08a');
    circlePx(ctx, x, y, 6, open ? '#3f8f5a' : '#a8443a');
    circlePx(ctx, x, y, 5, open ? '#6fcf7a' : '#e0604e');
    px(ctx, x - 4, y - 4, 3, 2, open ? '#c8f5c8' : '#ffb8a8');
    // handle (vertical bar closed = horizontal? keep earlier convention: open → vertical, closed → horizontal)
    if (open) {
      px(ctx, x - 1, y - 9, 3, 18, PAL.outline);
      px(ctx, x, y - 8, 1, 16, '#fff6e0');
      circlePx(ctx, x, y, 2, '#ffe08a');
    } else {
      px(ctx, x - 9, y - 1, 18, 3, PAL.outline);
      px(ctx, x - 8, y, 16, 1, '#fff6e0');
      circlePx(ctx, x, y, 2, '#ffd0a0');
    }
    // pulse halo when open
    if (open) {
      const ph = (t * 1.2) % 1;
      ctx.strokeStyle = `rgba(255,220,150,${(0.45 * (1 - ph)).toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, 10 + ph * 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    // key badge pill
    px(ctx, x - 13, y + 5, 10, 10, PAL.outline);
    px(ctx, x - 12, y + 6, 8, 8, '#fff3d6');
    px(ctx, x - 12, y + 12, 8, 2, '#d9c39a');
    textPx(ctx, key, x - 8, y + 10, '#2a1c2e', 7, 'center', 'rgba(0,0,0,0)');
  }

  private drawWaterPipes(ctx: Ctx, world: WorldState, t: number): void {
    for (const e of world.pipes.edges) {
      if (!e) continue;
      const ca = this.cellToI(e.a), cb = this.cellToI(e.b);
      const fill = e.contents.reduce((s, c) => s + c.kg, 0);
      const ratio = clamp01(fill / e.capacityKg);
      const burst = e.burst;
      const base = burst ? '#b0503e' : ratio > 0.15 ? '#3f78a6' : '#3c587a';
      const hi = burst ? '#ff9a7a' : ratio > 0.3 ? '#8fd0f2' : '#7d9ebe';
      pipePx(ctx, ca.ix, ca.iy, cb.ix, cb.iy, base, hi, PAL.outline, 8);
      // steel clamps at both cell ends
      for (const c of [ca, cb]) {
        px(ctx, c.ix - 3, c.iy - 4, 7, 2, '#2a3348');
        px(ctx, c.ix - 3, c.iy - 4, 7, 1, '#a9b6cb');
        px(ctx, c.ix - 1, c.iy - 5, 2, 1, '#e8eef8');
      }
      // flow glints
      if (!burst && ratio > 0.4) {
        for (let k = 0; k < 2; k++) {
          const u = ((t * 0.55 + k * 0.5 + (e.id * 0.17)) % 1);
          const gx = Math.round(lerp(ca.ix, cb.ix, u)), gy = Math.round(lerp(ca.iy, cb.iy, u));
          px(ctx, gx, gy - 1, 2, 1, 'rgba(230,250,255,0.85)');
        }
      }
      // old / weak fitting marker at midpoint
      const mx = (ca.ix + cb.ix) / 2, my = (ca.iy + cb.iy) / 2;
      if (e.label === '旧接头') {
        circlePx(ctx, mx, my, 7, PAL.outline);
        circlePx(ctx, mx, my, 6, '#9a6a2a');
        circlePx(ctx, mx, my, 5, '#d9a441');
        px(ctx, mx - 4, my - 4, 4, 2, '#ffe08a');
        circlePx(ctx, mx, my, 3, burst ? '#c9483c' : e.integrity < 0.5 ? '#c98a3c' : '#a9b6cb');
        px(ctx, mx - 1, my - 1, 2, 2, '#5c6478');
        if (burst || e.integrity < 0.6) {
          const bl = Math.floor(t * 5) % 2 === 0;
          textPx(ctx, '!', mx + 9, my - 9, bl ? '#ff8a72' : '#ffe066', 11);
        }
      }
      if (burst) {
        const fl = Math.floor(t * 16) % 2 === 0;
        circlePx(ctx, mx, my, 5, fl ? '#ffe4da' : '#8fd4f2');
        px(ctx, mx - 1, my - 1, 2, 2, '#ffffff');
      }
      if (e.valve) {
        const open = e.valve.open;
        this.drawValve(ctx, mx, my, open, '1', t, '净水阀 V_water', '');
        this.addHit({ kind: 'valve', id: 'V_water', numId: 1, label: '净水阀 V_water', sub: `${open ? '开启（供水）' : '关闭（断水）'} · 快捷键 1`, ix: mx, iy: my });
      }
    }
  }

  private drawWires(ctx: Ctx, world: WorldState, t: number): void {
    const gw = world.grid.w, gh = world.grid.h;
    // signal wires (if any)
    for (let c = 0; c < gw * gh; c++) {
      const mask = world.grid.wires.signal[c];
      if (!mask) continue;
      const cx = cellX(c, gw) * 32 + 16, cy = (3 - cellY(c, gw)) * 32 + 16;
      if (mask & BIT_E) { px(ctx, cx, cy - 2, 34, 4, PAL.outline); px(ctx, cx, cy - 1, 32, 2, '#4fb3c8'); px(ctx, cx, cy - 1, 32, 1, '#9fe6f2'); }
      if (mask & BIT_N) { px(ctx, cx - 2, cy - 32, 4, 34, PAL.outline); px(ctx, cx - 1, cy - 32, 2, 32, '#4fb3c8'); px(ctx, cx - 1, cy - 32, 1, 32, '#9fe6f2'); }
    }
    // power wires
    const wire = world.grid.wires.power;
    for (let c = 0; c < gw * gh; c++) {
      const mask = wire[c];
      if (!mask) continue;
      const cx = cellX(c, gw) * 32 + 16, cy = (3 - cellY(c, gw)) * 32 + 16;
      const comp = world.power.cellCircuit[c] ?? 0;
      const circ = world.power.circuits.find((cc) => cc.id === comp);
      const live = !!circ && (circ.genW > 1 || circ.batterySOCkWh > 0.001) && circ.faultW === 0;
      const faultHere = world.power.faults.some((f) => f.cell === c);
      const base = live ? '#e8b23c' : '#6e6a72';
      const hi = live ? '#fff0b0' : '#9a96a0';
      const drawRun = (x0: number, y0: number, x1: number, y1: number) => {
        const horiz = y0 === y1;
        void x1;
        if (horiz) {
          px(ctx, x0, y0 - 2, 34, 4, PAL.outline);
          px(ctx, x0, y0 - 1, 32, 2, base);
          px(ctx, x0, y0 - 1, 32, 1, hi);
        } else {
          px(ctx, x0 - 2, y0 - 32, 4, 34, PAL.outline);
          px(ctx, x0 - 1, y0 - 32, 2, 32, base);
          px(ctx, x0 - 1, y0 - 32, 1, 32, hi);
        }
      };
      if (mask & BIT_E) drawRun(cx, cy, cx + 32, cy);
      if (mask & BIT_N) drawRun(cx, cy, cx, cy - 32);
    }
    // junction caps on cells with >= 2 wire directions or attached devices
    for (let c = 0; c < gw * gh; c++) {
      const mask = wire[c];
      if (!mask) continue;
      const cx = cellX(c, gw) * 32 + 16, cy = (3 - cellY(c, gw)) * 32 + 16;
      let dirs = 0;
      if (mask & BIT_N) dirs++;
      if (mask & BIT_E) dirs++;
      if (mask & BIT_S) dirs++;
      if (mask & BIT_W) dirs++;
      const horiz = (mask & BIT_E) !== 0 && (mask & BIT_W) !== 0;
      const vert = (mask & BIT_N) !== 0 && (mask & BIT_S) !== 0;
      const corner = dirs === 2 && !horiz && !vert;
      if (dirs >= 3 || corner) {
        const faultHere = world.power.faults.some((f) => f.cell === c);
        circlePx(ctx, cx, cy, 3, PAL.outline);
        circlePx(ctx, cx, cy, 2, faultHere ? '#bff4ff' : '#e8b23c');
        px(ctx, cx - 2, cy - 2, 1, 1, '#fff3c8');
      }
    }
  }

  private drawLiquids(ctx: Ctx, world: WorldState, t: number): void {
    const gw = world.grid.w, gh = world.grid.h;
    const cap = world.elements.liquidCapL;
    for (let c = 0; c < gw * gh; c++) {
      const wl = world.elements.liquids.water[c] ?? 0;
      const sl = world.elements.liquids.waste[c] ?? 0;
      const total = wl + sl;
      if (total < 0.05) continue;
      const cx = cellX(c, gw) * 32, cy = (3 - cellY(c, gw)) * 32;
      const level = clamp01(total / cap);
      const hp = Math.max(3, Math.min(31, Math.round(level * 31)));
      const yTop = cy + 32 - hp;
      const wasteShare = sl / Math.max(total, 1e-6);
      const water = wasteShare < 0.5;
      const body = water ? (wasteShare > 0.15 ? '#5aa0a8' : '#3f95d2') : '#8a9a52';
      const bodyHi = water ? '#8fd6f6' : '#bccf7a';
      const bodyLo = water ? '#24699f' : '#5e6c3a';
      const wave = Math.round(Math.sin(t * 3.4 + c * 0.8) * 1);
      // layered gradient body
      ctx.globalAlpha = 0.82;
      px(ctx, cx + 1, yTop + wave, 30, hp, body);
      px(ctx, cx + 1, yTop + wave, 30, 2, bodyHi);
      px(ctx, cx + 1, cy + 32 - Math.max(1, Math.round(hp * 0.35)), 30, Math.max(1, Math.round(hp * 0.35)), bodyLo);
      // surface glint + ripples
      const gl = Math.round(Math.sin(t * 5 + c * 1.7) * 6);
      px(ctx, cx + 6 + gl, yTop + wave, 9, 1, '#eafaff');
      px(ctx, cx + 20 - gl, yTop + wave + 2, 4, 1, 'rgba(255,255,255,0.55)');
      // rising bubbles occasionally
      if (level > 0.12) {
        for (let k = 0; k < 2; k++) {
          const ph = (t * 0.6 + k * 0.5 + c * 0.21) % 1;
          px(ctx, cx + 6 + k * 12 + Math.round(Math.sin(ph * 9 + k) * 2), cy + 31 - Math.round(ph * (hp - 3)), 2, 2, 'rgba(230,250,255,0.7)');
        }
      }
      ctx.globalAlpha = 1;
      // danger electrical grid if flooded live-wire cell
      if (world.grid.wires.power[c] && total > 1.2) {
        const fl = Math.sin(t * 12 + c) > 0.55;
        if (fl) {
          px(ctx, cx + 3, yTop - 2, 3, 3, '#fff2a8');
          px(ctx, cx + 4, yTop, 1, 2, '#ffffff');
          const gx = cx + 22, gy = yTop - 4;
          for (let i = 0; i < 4; i++) px(ctx, gx + (i % 2 ? 2 : -1), gy + i * 2, 2, 2, '#bff4ff');
        }
      }
    }
  }

  private drawCrew(ctx: Ctx, world: WorldState, t: number): void {
    const gw = world.grid.w;
    for (const cr of world.crew) {
      if (!cr) continue;
      const prev = this.prevCrew[cr.id];
      let pxm = cr.pos.x;
      if (prev && this.prevVeh) pxm = lerp(prev.x, cr.pos.x, this.alpha);
      const offsetX = cr.id % 2 === 0 ? 6 : -6;
      const ix = 192 + pxm * 64 + offsetX;
      const iy = 128;
      const task = cr.taskId ? world.taskBoard.tasks[cr.taskId] : null;
      drawCrewSprite(
        ctx,
        {
          id: cr.id,
          ix,
          iy,
          facing: cr.facing || 1,
          activity: cr.activity,
          staggerS: cr.staggerS,
          workAnimS: cr.workAnimS,
          bodyTempC: cr.needs.bodyTempC,
          taskKind: task ? task.kind : null,
          progress: task ? task.progress : 0,
          hasProgressBar: !!task && task.durationS > 0.2 && task.kind !== 'idle',
        },
        t,
      );
    }
    void gw;
  }

  private drawFire(ctx: Ctx, cx: number, baseY: number, intensity: number, t: number, cell: number): void {
    const frame = Math.floor(t * 12);
    // glowing ember bed
    ellipsePx(ctx, cx, baseY - 1, 14, 4, 'rgba(255,120,50,0.45)');
    ellipsePx(ctx, cx, baseY - 1, 9, 3, 'rgba(255,200,90,0.65)');
    // 5 flame tongues with layered cores
    const tongues = [-11, -6, 0, 6, 11];
    for (let k = 0; k < tongues.length; k++) {
      const tx = cx + tongues[k];
      const n = (Math.sin(frame * 1.7 + k * 2.3 + cell) + 1) * 0.5;
      const h = Math.round((10 + intensity * 22) * (0.55 + 0.35 * (1 - Math.abs(k - 2) / 2.4) + 0.25 * n));
      const w = k === 2 ? 8 : k === 1 || k === 3 ? 6 : 5;
      const sway = Math.round(Math.sin(frame * 0.9 + k * 1.3) * 2);
      // outer silhouette
      px(ctx, tx - w / 2, baseY - h + 2, w, h, PAL.fireOuter);
      px(ctx, tx - w / 2 + 1, baseY - h - 1 + 2, 2, 4, PAL.fireOuter);
      px(ctx, tx + sway, baseY - h - 3 + 2, 2, 5, PAL.fireMid);
      // mid layer
      px(ctx, tx - w / 2 + 1, baseY - Math.round(h * 0.78), w - 2, Math.round(h * 0.78), PAL.fireMid);
      px(ctx, tx - 1 + sway, baseY - h - 1 + 2, 2, 4, PAL.fireCore);
      // core
      px(ctx, tx - 1, baseY - Math.round(h * 0.5), 3, Math.round(h * 0.5), PAL.fireCore);
      px(ctx, tx - 1, baseY - Math.round(h * 0.3), 2, Math.round(h * 0.3), PAL.fireWhite);
    }
    // dancing embers
    for (let k = 0; k < 3; k++) {
      const ph = (t * 1.9 + k * 0.37 + cell * 0.11) % 1;
      px(ctx, cx - 8 + k * 8 + Math.round(Math.sin(t * 9 + k) * 3), baseY - 8 - ph * 20, 1 + (k % 2), 1 + (k % 2), ph < 0.5 ? '#ffe08a' : '#ffb44a');
    }
    // charred base
    px(ctx, cx - 12, baseY - 1, 24, 2, 'rgba(30,20,24,0.7)');
  }

  private drawArc(ctx: Ctx, cx: number, cy: number, t: number, seed: number, strength: number, flick: boolean): void {
    if (!flick) return;
    const r = 10 * strength;
    const j = (Math.sin(t * 50 + seed) * 2) | 0;
    const pts: [number, number][] = [
      [cx - r, cy + j * 0.4], [cx - r * 0.2 + j, cy - r * 0.8], [cx + r * 0.25, cy + r * 0.3], [cx + r * 0.75, cy - r * 0.5], [cx + r, cy + r * 0.15],
    ];
    // additive halo
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glow(ctx, cx, cy, 30 * strength, 'rgba(150,220,255,0.5)');
    ctx.restore();
    // glow stroke
    for (let i = 1; i < pts.length; i++) linePx(ctx, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], 'rgba(170,232,255,0.55)', 4);
    for (let i = 1; i < pts.length; i++) linePx(ctx, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], '#ffffff', 1.4);
    // branch forks
    const s = Math.floor(seed) % 7;
    if (s < 4) {
      linePx(ctx, cx + r * 0.25, cy + r * 0.3, cx + r * 0.5 + s, cy + r * 0.75, '#d8f6ff', 1.2);
      linePx(ctx, cx - r * 0.2, cy - r * 0.8, cx - r * 0.45 - s, cy - r * 0.35, '#d8f6ff', 1.2);
    }
    if (s % 2 === 0) {
      px(ctx, cx + (s - 2) * 5, cy - r * 1.2, 2, 2, '#fff2a8');
      px(ctx, cx - r + s * 3, cy + r * 0.8, 2, 1, '#bfe9ff');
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

    // hydraulic jacks (when deploying / parked)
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
        // hydraulic cylinder + rod
        px(ctx, rw.x - 3, topY, 6, curFootY - topY, PAL.outline);
        px(ctx, rw.x - 2, topY, 4, curFootY - topY, '#59657f');
        px(ctx, rw.x - 2, topY, 1, curFootY - topY, '#c3ccd8');
        if (curFootY - topY > 14) px(ctx, rw.x - 2, topY + 8, 4, 2, '#f2a04a');
        // foot pad
        px(ctx, rw.x - 10, curFootY, 20, 5, PAL.outline);
        px(ctx, rw.x - 9, curFootY + 1, 18, 3, '#f2a04a');
        px(ctx, rw.x - 9, curFootY + 1, 18, 1, '#ffd08a');
        if (jp > 0.95) {
          circlePx(ctx, rw.x, topY - 3, 2, '#7dff9a');
        }
      }
    }

    for (const ax of axles) {
      const anchor = this.localToBuffer(c, ax.def.anchorLocal.x, ax.def.anchorLocal.y);
      const contactX = ax.st.contactX;
      const rs = sampleRoad(world, contactX);
      const wheelCx = Math.round(VIEW_OX + (contactX - c.camX) * PX_PER_M);
      const wheelCy = Math.round(VIEW_OY - (rs.y + ax.def.wheelRadiusM - c.camY) * PX_PER_M);
      const R0 = Math.round(ax.def.wheelRadiusM * PX_PER_M);

      // ---- coil-over suspension strut
      const topY = anchor.y;
      const bottomY = wheelCy - R0 * 0.62;
      const len = Math.max(6, bottomY - topY);
      const pts: [number, number][] = [];
      const coils = 5;
      for (let i = 0; i <= coils * 2; i++) {
        const yy = topY + (len * i) / (coils * 2);
        const xx = anchor.x + (i === 0 || i === coils * 2 ? 0 : i % 2 === 0 ? -6 : 6);
        pts.push([xx, yy]);
      }
      for (let i = 1; i < pts.length; i++) linePx(ctx, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], PAL.outline, 5);
      for (let i = 1; i < pts.length; i++) linePx(ctx, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], ax.st.contact ? '#d9a441' : '#8a7a66', 2.5);
      for (let i = 1; i < pts.length; i++) {
        const mx = (pts[i - 1][0] + pts[i][0]) / 2, my = (pts[i - 1][1] + pts[i][1]) / 2;
        px(ctx, mx - 1, my - 1, 2, 1, '#ffe08a');
      }
      // hub bracket
      px(ctx, anchor.x - 5, anchor.y - 4, 10, 6, PAL.outline);
      px(ctx, anchor.x - 4, anchor.y - 3, 8, 4, '#8f9bb4');
      px(ctx, anchor.x - 4, anchor.y - 3, 8, 1, '#e8eef8');

      // ---- wheel (detailed tire + rim + spokes)
      circlePx(ctx, wheelCx, wheelCy, R0 + 1, PAL.outline);
      circlePx(ctx, wheelCx, wheelCy, R0, '#1e2130');
      ringPx(ctx, wheelCx, wheelCy, R0 - 1, '#30354a', 2);
      // tread notches rotating with wheel spin
      const spin = ax.st.wheelSpinRad;
      for (let k = 0; k < 10; k++) {
        const aa = spin + (k * Math.PI * 2) / 10;
        const tx = Math.round(wheelCx + Math.cos(aa) * (R0 - 1));
        const ty = Math.round(wheelCy + Math.sin(aa) * (R0 - 1));
        px(ctx, tx - 1, ty - 1, 2, 2, '#3f4660');
      }
      // sidewall ring & highlight
      circlePx(ctx, wheelCx, wheelCy, R0 - 5, '#2a2f42');
      ringPx(ctx, wheelCx, wheelCy, R0 - 6, '#4a5270', 2);
      ringPx(ctx, wheelCx, wheelCy, R0 - 8, '#161a28', 1);
      const rimR = Math.round(R0 * 0.58);
      circlePx(ctx, wheelCx, wheelCy, rimR + 1, PAL.outline);
      circlePx(ctx, wheelCx, wheelCy, rimR, '#c3ccd8');
      circlePx(ctx, wheelCx, wheelCy, rimR - 2, '#8f9bb4');
      // rim highlight arc
      for (let a = -125; a <= -35; a += 6) {
        const aa = (a * Math.PI) / 180;
        px(ctx, wheelCx + Math.cos(aa) * (rimR - 1), wheelCy + Math.sin(aa) * (rimR - 1), 2, 1, '#f6f9ff');
      }
      // 5 spokes
      for (let s = 0; s < 5; s++) {
        const aa = spin + (s * Math.PI * 2) / 5;
        linePx(ctx, wheelCx, wheelCy, wheelCx + Math.cos(aa) * (rimR - 2), wheelCy + Math.sin(aa) * (rimR - 2), PAL.outline, 3);
        linePx(ctx, wheelCx, wheelCy, wheelCx + Math.cos(aa) * (rimR - 3), wheelCy + Math.sin(aa) * (rimR - 3), '#6f7e9b', 2);
        linePx(ctx, wheelCx, wheelCy, wheelCx + Math.cos(aa) * (rimR - 4), wheelCy + Math.sin(aa) * (rimR - 4), '#dfe6f2', 1);
      }
      // hubcap
      circlePx(ctx, wheelCx, wheelCy, 6, PAL.outline);
      circlePx(ctx, wheelCx, wheelCy, 5, '#8f9bb4');
      circlePx(ctx, wheelCx, wheelCy, 3, '#ffd166');
      circlePx(ctx, wheelCx, wheelCy, 1, '#fff6d8');
      // top-left tire shine
      for (let a = -150; a <= -100; a += 8) {
        const aa = (a * Math.PI) / 180;
        px(ctx, wheelCx + Math.cos(aa) * (R0 - 3), wheelCy + Math.sin(aa) * (R0 - 3), 2, 2, 'rgba(150,170,220,0.35)');
      }
    }
    void cold; void t;
  }

  // ------------------------------------------------------------------ atmosphere: tint, snow, glows
  private drawAtmosphere(ctx: Ctx, world: WorldState, cold: number, t: number, opts: RenderOptions): void {
    // ---- night / cold color grade (whole frame; sky already night-blended)
    if (cold > 0.02) {
      // cool deep-blue wash + slight top darkening
      const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
      g.addColorStop(0, `rgba(10,14,48,${(0.30 * cold).toFixed(3)})`);
      g.addColorStop(0.6, `rgba(16,22,64,${(0.26 * cold).toFixed(3)})`);
      g.addColorStop(1, `rgba(20,26,72,${(0.22 * cold).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    // subtle warm dusk wash
    if (cold < 0.6) {
      ctx.fillStyle = `rgba(255,150,90,${(0.045 * (1 - cold / 0.6)).toFixed(3)})`;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    // ---- snow (3 depth layers)
    if (cold > 0.58) {
      if (!this.snow) {
        this.snow = [];
        for (let i = 0; i < 96; i++) {
          const depth = i < 40 ? 1010 / 1000 : i < 76 ? 2020 / 1000 : 3030 / 1000;
          this.snow.push({ x: this.rand() * VIEW_W, y: this.rand() * VIEW_H, sp: (14 + this.rand() * 14) * depth, ph: this.rand() * 6.28, sz: depth > 2.5 ? 2 : 1, depth });
        }
      }
      if (opts.dtSim > 0) {
        for (const f of this.snow) {
          f.y += f.sp * opts.dtSim;
          f.x -= (9 + f.sp * 0.5) * opts.dtSim + Math.sin(t * 1.4 + f.ph) * 0.22;
          if (f.y > VIEW_H + 2) {
            f.y = -3;
            f.x = this.rand() * (VIEW_W + 70);
          }
          if (f.x < -4) f.x += VIEW_W + 8;
        }
      }
      for (const f of this.snow) {
        const a = f.depth > 2.5 ? 0.78 : f.depth > 1.5 ? 0.6 : 0.42;
        px(ctx, f.x, f.y, f.sz, f.sz, `rgba(236,243,255,${a})`);
      }
    }

    // ---- additive warm lights
    const c = this.cur;
    const strength = 0.3 + 0.7 * cold;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // fairy light bulbs (cabin background coordinates: interior px)
    const bulbs: [number, number][] = [[25, 20], [43, 22], [53, 20], [333, 20], [349, 22], [363, 20]];
    for (let i = 0; i < bulbs.length; i++) {
      const bp = this.interiorToBuffer(bulbs[i][0], bulbs[i][1] + 3);
      const tw = 0.75 + 0.25 * Math.sin(t * 2.2 + i * 1.7);
      glow(ctx, bp.x, bp.y, 26, `rgba(255,196,110,${(0.20 * strength * tw).toFixed(3)})`);
    }
    // interior ceiling lamp (if installed & powered)
    const lightOn = world.derived.lightsOn === true && this.flickerT <= 0;
    const lightM = findMachineByKind(world, 'light');
    if (lightOn && lightM) {
      const mc = this.machineCenterI(lightM);
      const lp = this.interiorToBuffer(mc.ix, mc.iy + 8);
      glow(ctx, lp.x, lp.y + 18, 170, `rgba(255,190,104,${(0.30 * strength).toFixed(3)})`);
      glow(ctx, lp.x, lp.y + 6, 60, `rgba(255,214,140,${(0.34 * strength).toFixed(3)})`);
    }
    // heater warm glow when V_cab open
    const cabOn = !!getValveByLabel(world, 'V_cab')?.open;
    const temps = getTemps(world);
    if (cabOn && temps.engineC > 32) {
      const hm = findMachineByKind(world, 'cabinHeater');
      if (hm) {
        const mc = this.machineCenterI(hm);
        const hp = this.interiorToBuffer(mc.ix, mc.iy + 12);
        const fl = 0.85 + 0.15 * Math.sin(t * 6.5);
        glow(ctx, hp.x, hp.y, 64, `rgba(255,150,70,${(0.26 * strength * fl).toFixed(3)})`);
      }
    }
    // engine heat haze glow
    const engM = findMachineByKind(world, 'engine');
    if (engM && temps.engineC > temps.warnC) {
      const over = clamp01((temps.engineC - temps.warnC) / 16);
      const mc = this.machineCenterI(engM);
      const ep = this.interiorToBuffer(mc.ix, mc.iy);
      glow(ctx, ep.x, ep.y, 66, `rgba(255,96,50,${((0.20 + 0.2 * over) * strength).toFixed(3)})`);
    }
    // fires: flickering glow per fire cell
    for (const f of getFires(world)) {
      const ci = this.cellToI(f.cell);
      const b = this.interiorToBuffer(ci.ix, ci.iy + 6);
      const fl = 0.82 + 24 / 100 * Math.sin(t * 17 + f.cell) + 0.08 * Math.sin(t * 41 + f.cell * 2);
      glow(ctx, b.x, b.y, 128 * (0.85 + f.intensity * 0.3), `rgba(255,120,52,${(0.42 * strength * fl).toFixed(3)})`);
      glow(ctx, b.x, b.y, 44, `rgba(255,204,110,${(0.36 * strength * fl).toFixed(3)})`);
    }
    // short-circuit electric flashes by fault cells
    for (const f of world.power.faults) {
      if (Math.floor(t * 26) % 2 !== 0) continue;
      const ci = this.cellToI(f.cell);
      const b = this.interiorToBuffer(ci.ix, ci.iy);
      glow(ctx, b.x, b.y, 92, 'rgba(150,225,255,0.46)');
    }
    // headlight beam + lens glints
    const hl = this.localToBuffer(c, 3.55, -0.18);
    ctx.save();
    const beamGrad = ctx.createLinearGradient(hl.x, hl.y, hl.x + 200, hl.y + 30);
    beamGrad.addColorStop(0, `rgba(255,226,150,${(0.28 * strength).toFixed(3)})`);
    beamGrad.addColorStop(0.55, `rgba(255,214,130,${(0.12 * strength).toFixed(3)})`);
    beamGrad.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(hl.x, hl.y - 6);
    ctx.lineTo(hl.x + 190, hl.y + 44);
    ctx.lineTo(hl.x + 190, hl.y + 118);
    ctx.lineTo(hl.x, hl.y + 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    glow(ctx, hl.x, hl.y, 16, `rgba(255,244,208,${(0.55 * strength).toFixed(3)})`);
    // tail & brake lights
    const tl = this.localToBuffer(c, -3.34, -0.66);
    const braking = world.vehicle.cruise.brake > 0.25 && world.vehicle.mode === 'driving';
    if (braking) glow(ctx, tl.x, tl.y, 30, `rgba(255,70,56,${(0.5 * strength).toFixed(3)})`);
    else if (cold > 0.25) glow(ctx, tl.x, tl.y, 14, `rgba(255,84,70,${(0.26 * cold).toFixed(3)})`);
    // roof clearance amber lamps at night
    if (cold > 0.35) {
      for (const lx of [120, 132, 144]) {
        const p = this.localToBuffer(c, lx / 64 - 0.0, 85 / 64 + 0.02);
        glow(ctx, p.x, p.y, 8, `rgba(255,180,90,${(0.35 * cold).toFixed(3)})`);
      }
    }
    ctx.restore();

    // ---- vignette frame
    const vg = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.62);
    vg.addColorStop(0, 'rgba(6,4,14,0)');
    vg.addColorStop(1, `rgba(6,4,14,${(0.30 + 0.14 * cold).toFixed(3)})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  private drawFloats(ctx: Ctx, world: WorldState, cold: number): void {
    void world;
    void cold;
    for (const f of this.floats) {
      const age = 1 - f.life / f.max;
      const p = this.interiorToBuffer(f.ix, f.iy - age * 16);
      const a = age < 0.72 ? 1 : clamp01((1 - age) / 0.28);
      ctx.globalAlpha = a;
      const size = f.size * (age < 0.12 ? 1 + (0.12 - age) * 2.2 : 1);
      textPx(ctx, f.text, p.x, p.y, f.color, Math.round(size), 'center', 'rgba(22,12,30,0.95)');
      ctx.globalAlpha = 1;
    }
  }

  /** Pulsing rings + hint labels near the object the player should click right now. */
  private drawHazardCues(ctx: Ctx, world: WorldState, t: number): void {
    const leaking = world.pipes.edges.some((e) => e && e.leakRateKgPerS > 0.001);
    const br = getBreaker(world);
    const fault = world.power.faults.length > 0;
    const fires = getFires(world).length > 0;
    const leakingOpen = leaking && !!getValveByLabel(world, 'V_water')?.open;
    const cue = (id: string, text: string, color: string, dy = -24) => {
      const r = this.hitRegions.find((h) => h.id === id);
      if (!r) return;
      const ph = (t * 1.4) % 1;
      const rad = 15 + ph * 9;
      ctx.strokeStyle = color.replace('1)', `${(0.8 * (1 - ph)).toFixed(2)})`);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = color.replace('1)', `${(0.9 * (1 - ph)).toFixed(2)})`);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad + 3, 0, Math.PI * 2);
      ctx.stroke();
      const bounce = Math.round(Math.sin(t * 5) * 1);
      const ty = r.y + dy + bounce;
      const tw = text.length * 5.2 + 12;
      px(ctx, r.x - tw / 2 - 1, ty - 7, tw + 2, 14, 'rgba(20,12,28,0.92)');
      px(ctx, r.x - tw / 2, ty - 6, tw, 12, 'rgba(60,32,40,0.95)');
      px(ctx, r.x - tw / 2, ty - 6, tw, 1, color.replace('1)', '0.7)'));
      textPx(ctx, text, r.x, ty, '#fff2d8', 8);
    };
    if (leakingOpen) {
      const lbl = fires || fault ? '① 点我关阀' : '点我关阀';
      cue('V_water', lbl, 'rgba(255,180,110,1)');
    }
    if (br && br.closed && !br.tripped && (fault || (fires && leaking))) {
      cue('breaker', fires ? '② 断闸!' : '断闸!', 'rgba(255,150,120,1)');
    }
    if ((br && (br.tripped || br.awaitReset)) && !fault && !leaking && !fires) {
      cue('breaker', '可复位', 'rgba(255,220,140,1)', 22);
    }
  }

  private machineSubtitle(world: WorldState, m: MachineInstance): string {
    switch (m.kind) {
      case 'engine': {
        const tp = getTemps(world);
        return `水温 ${tp.engineC.toFixed(0)}°C · 功率 ${world.vehicle.engine.mechKW.toFixed(1)} kW${world.vehicle.engine.derated ? ' · 已降额' : ''}`;
      }
      case 'waterTank': return `存水 ${m.tank?.kg.toFixed(0) ?? 0} / ${m.tank?.capacityKg ?? 0} kg`;
      case 'fuelTank': return `柴油 ${m.tank?.kg.toFixed(1) ?? 0} / ${m.tank?.capacityKg ?? 0} kg`;
      case 'wasteTank': return `废水 ${m.tank?.kg.toFixed(0) ?? 0} / ${m.tank?.capacityKg ?? 0} kg`;
      case 'battery': return `电量 ${m.battery?.socKWh.toFixed(2) ?? 0} / ${m.battery?.capacityKWh ?? 2.4} kWh`;
      case 'pump': return `供电 ${(m.powerRatio * 100).toFixed(0)}% · 维持管网压力`;
      case 'cabinHeater': return `风扇供电 ${(m.powerRatio * 100).toFixed(0)}% · 由 V_cab 阀引入热管废热`;
      case 'radiator': return '把热管废热散到车外';
      case 'junctionBox': return '低位裸露，浸水即短路';
      case 'light': return world.derived.lightsOn ? '亮着' : '熄灭';
      case 'faucet': return '末端用水';
      default: return '';
    }
  }

  // ------------------------------------------------------------------ build overlay (parked build mode preview)
  private drawBuildOverlay(ctx: Ctx, ov: BuildOverlayView, t: number): void {
    for (const gcell of ov.ghost) {
      const p = this.cellToBuffer(gcell.cell);
      const x = Math.round(p.x - 16), y = Math.round(p.y - 16);
      ctx.fillStyle = gcell.valid ? 'rgba(127,191,122,0.28)' : 'rgba(224,90,74,0.3)';
      ctx.fillRect(x, y, 32, 32);
      ctx.strokeStyle = gcell.valid ? (Math.floor(t * 6) % 2 === 0 ? '#b8f0aa' : '#7fbf7a') : '#ff8a72';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, 30, 30);
      px(ctx, x + 1, y + 1, 5, 2, '#fff8e0'); px(ctx, x + 1, y + 1, 2, 5, '#fff8e0');
    }
    if (ov.ghost.length > 0 && ov.label) {
      const p0 = this.cellToBuffer(ov.ghost[0].cell);
      textPx(ctx, ov.label, p0.x, p0.y - 26, '#fff3d6', 9);
    }
    if (ov.selectedCell >= 0) {
      const p = this.cellToBuffer(ov.selectedCell);
      ctx.strokeStyle = '#ffd27a';
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(p.x - 15), Math.round(p.y - 15), 30, 30);
      ctx.fillStyle = 'rgba(255,210,122,0.14)';
      ctx.fillRect(Math.round(p.x - 15), Math.round(p.y - 15), 30, 30);
      textPx(ctx, '起点', p.x, p.y - 22, '#ffd27a', 8);
    }
    if (ov.hoverCell >= 0 && ov.ghost.length === 0) {
      const p = this.cellToBuffer(ov.hoverCell);
      ctx.strokeStyle = 'rgba(244,234,208,0.6)';
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(p.x - 15) + 0.5, Math.round(p.y - 15) + 0.5, 30, 30);
    }
  }

  private drawDebug(ctx: Ctx, world: WorldState): void {
    const v = world.vehicle;
    const lines = [
      `tick ${world.tick} x=${v.x.toFixed(1)} v=${(v.vx * 3.6).toFixed(1)}km/h θ=${(v.theta * 57.3).toFixed(1)}° jolt=${v.jolt.toFixed(1)}`,
      `mass ${v.mass.totalKg.toFixed(0)}kg comX=${v.mass.comLocal.x.toFixed(3)} I=${v.mass.inertiaKgM2.toFixed(0)}`,
      `eng ${v.engine.mechKW.toFixed(1)}kW heat=${(v.engine.heatW / 1000).toFixed(1)}kW alt=${v.engine.alternatorAvailW.toFixed(0)}W derate=${v.engine.derated}`,
      `axles F=${v.axles.front.normalN.toFixed(0)} R=${v.axles.rear.normalN.toFixed(0)} comp=${(v.axles.front.compressionM * 100).toFixed(1)}/${(v.axles.rear.compressionM * 100).toFixed(1)}cm`,
      `tasks=${world.taskBoard.tasks.filter(Boolean).length} soc=${world.machines.find((m) => m?.battery)?.battery?.socKWh.toFixed(2)}kWh`,
    ];
    px(ctx, 6, 200, 262, lines.length * 10 + 6, 'rgba(10,8,20,0.78)');
    lines.forEach((l, i) => {
      ctx.font = '7px "Courier New", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#bfe9ff';
      ctx.fillText(l, 10, 204 + i * 10);
    });
    ctx.textBaseline = 'middle';
  }
}

// local palette shortcuts (avoid importing extra constants in hot helpers)
function O_C(rgbStr: string): string {
  return `rgb(${rgbStr})`;
}
function O_D(): string {
  return PAL.outlineDeep;
}

const SHELL_DX = 228;
const SHELL_DY = 120;

/** Details of the cached shell sprite offsets (exported for reference). */
export const SHELL_OFFSETS = { dx: SHELL_DX, dy: SHELL_DY };
