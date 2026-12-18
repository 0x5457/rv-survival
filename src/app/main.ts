// App shell: fixed-step loop, input → Command, event fan-out, HUD wiring, save/load, audio.
import '../ui/style.css';
import { DT, MAX_CATCHUP_STEPS } from '../core/constants';
import { createWorld } from '../core/init';
import { SimHost } from '../core/sim';
import { saveToString, worldFromString } from '../core/save/save';
import { getValveByLabel, getBreaker, findMachineByKind, getFires } from '../core/selectors';
import type { DomainEvent, WorldState, Command } from '../core/types';
import { Renderer } from '../render/renderer';
import { Hud } from '../ui/hud';
import { Sfx } from './audio';

const AUTO_KEY = 'rv.save.auto';
const MANUAL_KEY = 'rv.save.manual';
const BEST_KEY = 'rv.best.v1';

const stage = document.getElementById('stage') as HTMLElement;
const canvas = document.getElementById('screen') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud') as HTMLElement;

if (!stage || !canvas || !hudRoot) throw new Error('missing page elements');

// ------------------------------------------------------------------ state
let host = new SimHost(createWorld());
let started = false;
let paused = false;
let timeScale = 1;
let bestRecord: { stars: number; timeS: number } | null = null;
try {
  const rawBest = localStorage.getItem(BEST_KEY);
  if (rawBest) {
    const b = JSON.parse(rawBest) as { stars?: number; timeS?: number };
    if (typeof b.stars === 'number' && typeof b.timeS === 'number') bestRecord = { stars: b.stars, timeS: b.timeS };
  }
} catch {
  bestRecord = null;
}
let summaryDismissed = false;
let helpOpen = false;
let helpWasPaused = false;
let selectedItemId = 0;
let debug = false;
let heatView = false;
const mouseBuf = { x: -1, y: -1 };

const renderer = new Renderer(canvas);
const sfx = new Sfx();

function startGame(): void {
  if (started) return;
  started = true;
  paused = false;
  hud.showStart(false);
  sfx.chime();
}

function recordBest(sum: { result: string; stars?: number; timeS: number }): void {
  if (sum.result !== 'success') return;
  const stars = Math.max(0, Math.min(3, sum.stars ?? 0));
  if (stars <= 0) return;
  const cand = { stars, timeS: sum.timeS };
  const better = !bestRecord || cand.stars > bestRecord.stars || (cand.stars === bestRecord.stars && cand.timeS < bestRecord.timeS);
  if (!better) return;
  bestRecord = cand;
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(cand));
  } catch {
    /* ignore */
  }
  hud.setBest(bestRecord);
}

// ------------------------------------------------------------------ layout: integer scale 640×360, HUD scales with stage
function fitStage(): void {
  const k = Math.max(1, Math.floor(Math.min(window.innerWidth / 640, window.innerHeight / 360)));
  const w = 640 * k;
  const h = 360 * k;
  stage.style.width = `${w}px`;
  stage.style.height = `${h}px`;
  stage.style.setProperty('--u', `${w / 1280}px`);
}
window.addEventListener('resize', fitStage);
fitStage();

// ------------------------------------------------------------------ hud wiring
function tryAutoSave(label: string): void {
  try {
    localStorage.setItem(AUTO_KEY, saveToString(host.world, label));
  } catch {
    /* storage unavailable — ignore */
  }
}

function loadGame(): void {
  try {
    const raw = localStorage.getItem(MANUAL_KEY) ?? localStorage.getItem(AUTO_KEY);
    if (!raw) {
      hud.showToast('没有找到本地存档');
      return;
    }
    const { world } = worldFromString(raw);
    host = new SimHost(world);
    renderer.reset();
    summaryDismissed = false;
    selectedItemId = 0;
    paused = false;
    started = true;
    hud.showStart(false);
    if (helpOpen) {
      helpOpen = false;
      hud.showHelp(false);
    }
    hud.clearRunState();
    hud.showToast('已读档：从存档时刻继续');
  } catch (err) {
    hud.showToast(`读档失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function restartGame(): void {
  host = new SimHost(createWorld());
  renderer.reset();
  summaryDismissed = false;
  selectedItemId = 0;
  paused = false;
  started = true;
  hud.showStart(false);
  if (helpOpen) {
    helpOpen = false;
    hud.showHelp(false);
  }
  hud.clearRunState();
  hud.showToast('重新开始：寒夜行车');
}

function openHelp(open: boolean): void {
  if (open === helpOpen) return;
  helpOpen = open;
  if (open) {
    helpWasPaused = paused;
    paused = true;
  } else {
    paused = helpWasPaused;
  }
  hud.showHelp(open);
}

function handleEvents(events: DomainEvent[], world: WorldState): void {
  if (events.length === 0) return;
  renderer.pushEvents(events, world);
  hud.onEvents(events, world);
  for (const e of events) {
    switch (e.type) {
      case 'valveChanged':
        sfx.valve(e.open);
        break;
      case 'breakerChanged':
        sfx.breaker(false);
        break;
      case 'breakerTripped':
        sfx.breaker(true);
        sfx.alarm();
        break;
      case 'shortCircuit':
        sfx.buzzer();
        break;
      case 'pipeBurst':
        sfx.thud();
        break;
      case 'fireStarted':
        sfx.alarm();
        break;
      case 'fireSprayed':
        sfx.spray();
        break;
      case 'engineDerated':
        if (e.on) sfx.alarm();
        break;
      case 'arrivedAtPOI':
        sfx.chime();
        tryAutoSave('自动存档（抵达营地）');
        break;
      case 'modeChanged':
        selectedItemId = 0;
        if (e.to === 'parked') tryAutoSave('自动存档（驻车）');
        break;
      case 'scenarioEnded':
        summaryDismissed = false;
        recordBest(e.summary);
        if (e.result === 'success') sfx.success();
        else sfx.fail();
        tryAutoSave('自动存档（结算）');
        break;
      case 'ballastMoved':
        sfx.thud();
        selectedItemId = 0;
        break;
      case 'pumpFinished':
        sfx.chime();
        break;
      case 'crewTaskDone':
        if (e.kind !== 'idle') sfx.chime();
        break;
      default:
        break;
    }
  }
  if (selectedItemId && world.vehicle.mode !== 'parked') selectedItemId = 0;
}

function enqueue(cmd: Command): void {
  sfx.unlock();
  host.enqueue(cmd);
}

function toggleValveByLabel(label: string): void {
  const v = getValveByLabel(host.world, label);
  if (!v) return;
  enqueue({ type: 'toggleValve', valveKind: v.kind, edgeId: v.edgeId });
}

function changeCruiseSpeed(delta: number): void {
  const w = host.world;
  if (w.vehicle.mode === 'parked') return;
  if (!w.vehicle.cruise.enabled) host.enqueue({ type: 'cruiseOn' });
  const next = Math.round((w.vehicle.cruise.targetMps + delta) * 2) / 2;
  enqueue({ type: 'setCruiseSpeed', mps: next });
}

function doAction(action: string, payload?: string): void {
  sfx.unlock();
  const w = host.world;
  if (!started && action !== 'start' && action !== 'load') return;
  switch (action) {
    case 'start':
      startGame();
      break;
    case 'spray': {
      const cd = typeof w.flags.fireSprayCooldownS === 'number' ? w.flags.fireSprayCooldownS : 0;
      if (cd > 0.001) {
        hud.showToast(`灭火器冷却中（${cd.toFixed(1)}s）`);
        sfx.deny();
        break;
      }
      const fires = getFires(w);
      if (fires.length === 0) break;
      let best = fires[0];
      for (const f of fires) if (f.intensity > best.intensity) best = f;
      enqueue({ type: 'sprayFire', cell: best.cell });
      break;
    }
    case 'valve':
      toggleValveByLabel(payload ?? '');
      break;
    case 'breaker': {
      const br = getBreaker(w);
      if (br) enqueue({ type: 'toggleBreaker', machineId: br.machineId });
      break;
    }
    case 'jack':
      enqueue({ type: 'toggleJack' });
      break;
    case 'pump':
      enqueue({ type: 'startPump' });
      break;
    case 'cruiseToggle':
      enqueue({ type: w.vehicle.cruise.enabled ? 'cruiseOff' : 'cruiseOn' });
      break;
    case 'gear':
      enqueue({ type: 'cycleGear' });
      break;
    case 'speedPlus':
      changeCruiseSpeed(+1);
      break;
    case 'speedMinus':
      changeCruiseSpeed(-1);
      break;
    case 'time1':
      timeScale = 1;
      paused = false;
      break;
    case 'time2':
      timeScale = 2;
      paused = false;
      break;
    case 'time3':
      timeScale = 3;
      paused = false;
      break;
    case 'pause':
      paused = !paused;
      break;
    case 'help':
      openHelp(!helpOpen);
      break;
    case 'helpClose':
      openHelp(false);
      break;
    case 'summary':
      if (!w.scenario.summary) hud.showToast('行程尚未结束——抵达芦湾营地并驻车后才有结算卡');
      else summaryDismissed = !summaryDismissed;
      break;
    case 'sumClose':
      summaryDismissed = true;
      break;
    case 'sumPump':
      summaryDismissed = true;
      enqueue({ type: 'startPump' });
      break;
    case 'sumRestart':
      restartGame();
      break;
    case 'save':
      try {
        localStorage.setItem(MANUAL_KEY, saveToString(w, '手动存档'));
        hud.showToast('已存档（手动档）');
        sfx.chime();
      } catch (err) {
        hud.showToast(`存档失败：${err instanceof Error ? err.message : String(err)}`);
      }
      break;
    case 'load':
      loadGame();
      break;
    case 'restart':
      restartGame();
      break;
    default:
      break;
  }
}

const hud = new Hud(hudRoot, { onAction: (action, payload) => doAction(action, payload) });
hud.setBest(bestRecord);

// ------------------------------------------------------------------ keyboard
function isTypingTarget(ev: KeyboardEvent): boolean {
  const t = ev.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || t.isContentEditable;
}

window.addEventListener('keydown', (ev) => {
  if (isTypingTarget(ev)) return;
  sfx.unlock();
  if (ev.code === 'F1' || ev.code === 'F2') {
    ev.preventDefault();
    if (ev.code === 'F1') debug = !debug;
    else heatView = !heatView;
    return;
  }
  if (!started) {
    if (ev.code === 'Enter' || ev.code === 'Space' || ev.code === 'NumpadEnter') {
      ev.preventDefault();
      startGame();
    }
    return;
  }
  if (helpOpen) {
    if (ev.code === 'Escape' || ev.code === 'KeyH') openHelp(false);
    return;
  }
  // allow brake key to fire repeatedly-safe
  switch (ev.code) {
    case 'Space':
      ev.preventDefault();
      if (!ev.repeat) enqueue({ type: 'holdBrake', down: true });
      return;
    case 'ArrowUp':
    case 'KeyW':
      ev.preventDefault();
      if (!ev.repeat) changeCruiseSpeed(+1);
      return;
    case 'ArrowDown':
    case 'KeyS':
      ev.preventDefault();
      if (!ev.repeat) changeCruiseSpeed(-1);
      return;
    case 'KeyG':
      if (!ev.repeat) doAction('gear');
      return;
    case 'KeyJ':
      if (!ev.repeat) doAction('jack');
      return;
    case 'Digit1':
      if (!ev.repeat) doAction('valve', 'V_water');
      return;
    case 'Digit2':
      if (!ev.repeat) doAction('valve', 'V_cab');
      return;
    case 'Digit3':
      if (!ev.repeat) doAction('valve', 'V_rad');
      return;
    case 'KeyK':
      if (!ev.repeat) doAction('breaker');
      return;
    case 'KeyQ':
      if (!ev.repeat) doAction('spray');
      return;
    case 'KeyF':
      if (!ev.repeat) doAction('pump');
      return;
    case 'KeyP':
      if (!ev.repeat) doAction('pause');
      return;
    case 'KeyH':
    case 'Slash':
      if (!ev.repeat) doAction('help');
      return;
    case 'Tab':
      ev.preventDefault();
      if (!ev.repeat) doAction('summary');
      return;
    case 'Escape':
      if (!ev.repeat) {
        if (summaryDismissed === false && host.world.scenario.summary) summaryDismissed = true;
        else if (selectedItemId) selectedItemId = 0;
      }
      return;
    default:
      return;
  }
});

window.addEventListener('keyup', (ev) => {
  if (ev.code === 'Space' && started) {
    ev.preventDefault();
    host.enqueue({ type: 'holdBrake', down: false });
  }
});

// unlock audio on first pointer gesture
window.addEventListener('pointerdown', () => sfx.unlock(), { passive: true });

// ------------------------------------------------------------------ canvas pointer interaction
function bufferCoords(ev: MouseEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * 640,
    y: ((ev.clientY - rect.top) / rect.height) * 360,
  };
}

canvas.addEventListener('mousemove', (ev) => {
  const p = bufferCoords(ev);
  mouseBuf.x = p.x;
  mouseBuf.y = p.y;
});
canvas.addEventListener('mouseleave', () => {
  mouseBuf.x = -1;
  mouseBuf.y = -1;
});
canvas.addEventListener('click', (ev) => {
  sfx.unlock();
  const p = bufferCoords(ev);
  const w = host.world;
  // clicking a burning cell sprays the extinguisher before any machine/valve hit
  const clickCell = renderer.bufferToCell(p.x, p.y);
  const fireHere = getFires(w).find((f) => f.cell === clickCell);
  if (fireHere) {
    const cd = typeof w.flags.fireSprayCooldownS === 'number' ? w.flags.fireSprayCooldownS : 0;
    if (cd > 0.001) {
      hud.showToast(`灭火器冷却中（${cd.toFixed(1)}s）`);
      sfx.deny();
    } else {
      enqueue({ type: 'sprayFire', cell: fireHere.cell });
    }
    return;
  }
  const hit = renderer.hitTest(p.x, p.y);
  if (hit) {
    if (hit.kind === 'valve') {
      toggleValveByLabel(hit.id);
      return;
    }
    if (hit.kind === 'breaker') {
      enqueue({ type: 'toggleBreaker', machineId: hit.numId });
      return;
    }
    if (hit.kind === 'ballast') {
      if (w.vehicle.mode !== 'parked') {
        hud.showToast('驻车后才能搬移压舱物：先刹停并放下支腿（J）');
        return;
      }
      selectedItemId = selectedItemId === hit.numId ? 0 : hit.numId;
      sfx.click();
      return;
    }
    return;
  }
  // empty click: place selected ballast on a floor cell
  if (selectedItemId) {
    const cell = renderer.bufferToCell(p.x, p.y);
    if (cell >= 0) {
      enqueue({ type: 'relocateBallast', itemId: selectedItemId, toCell: cell });
    } else {
      hud.showToast('请点击空的地板格来放置压舱物');
    }
  }
});

// ------------------------------------------------------------------ main loop
let lastT = performance.now();
let acc = 0;

function frame(now: number): void {
  const dtReal = Math.min(0.1, Math.max(0, (now - lastT) / 1000));
  lastT = now;
  const world = host.world;

  // apply queued commands immediately (works even while paused)
  const pendingEvents = host.applyPending();
  if (pendingEvents.length) handleEvents(pendingEvents, world);

  let dtSim = 0;
  if (!started) {
    acc = 0;
  } else if (!paused) {
    acc += dtReal * timeScale;
    const maxSteps = Math.ceil(MAX_CATCHUP_STEPS * Math.max(1, timeScale));
    let steps = 0;
    while (acc >= DT && steps < maxSteps) {
      renderer.capturePrev(world);
      const rep = host.step();
      handleEvents(rep.events, world);
      acc -= DT;
      steps++;
      dtSim += DT;
    }
    if (steps >= maxSteps) acc = Math.min(acc, DT);
  } else {
    acc = 0;
  }
  const alpha = !started || paused ? 1 : Math.max(0, Math.min(1, acc / DT));
  renderer.render(world, {
    alpha,
    dtReal,
    dtSim,
    selectedItemId,
    hoverBufX: mouseBuf.x,
    hoverBufY: mouseBuf.y,
    debug,
    heatView,
  });
  hud.sync(world, { paused, timeScale, summaryDismissed });
  const hit = mouseBuf.x >= 0 ? renderer.hitTest(mouseBuf.x, mouseBuf.y) : null;
  hud.setTooltip(hit ? { x: mouseBuf.x, y: mouseBuf.y, title: hit.label, sub: hit.sub } : null);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

// dev / QA handle (used by automated browser checks; harmless in production)
declare global {
  interface Window {
    __rv?: {
      host: SimHost;
      renderer: Renderer;
      enqueue: (cmd: Command) => void;
      doAction: (action: string, payload?: string) => void;
      getState: () => { paused: boolean; timeScale: number; summaryDismissed: boolean; selectedItemId: number; helpOpen: boolean; started: boolean };
      setPaused: (p: boolean) => void;
      setTimeScale: (s: number) => void;
      advance: (seconds: number) => void;
      start: () => void;
    };
  }
}
window.__rv = {
  get host() {
    return host;
  },
  renderer,
  enqueue,
  doAction,
  getState: () => ({ paused, timeScale, summaryDismissed, selectedItemId, helpOpen, started }),
  setPaused: (p: boolean) => {
    paused = p;
  },
  setTimeScale: (s: number) => {
    timeScale = s;
  },
  start: () => {
    startGame();
  },
  advance: (seconds: number) => {
    // QA / dev fast-forward: same per-step path as the frame loop (events, fx, autosaves), camera snapped afterwards
    const w0 = host.world;
    handleEvents(host.applyPending(), w0);
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) {
      renderer.capturePrev(host.world);
      const rep = host.step();
      handleEvents(rep.events, host.world);
      renderer.fastForwardFx(host.world, DT);
    }
    handleEvents(host.applyPending(), host.world);
    renderer.snapCamera(host.world);
  },
};
void findMachineByKind;
