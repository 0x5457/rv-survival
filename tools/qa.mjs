// End-to-end browser QA: real keys, DOM buttons, canvas click, fast-forward, save/load, summary card, pump, restart.
import puppeteer from 'puppeteer-core';

const url = process.env.RV_URL ?? 'http://127.0.0.1:4321/';
const browser = await puppeteer.launch({
  executablePath: '/usr/sbin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1280,720', '--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error') { errors.push(msg.text()); console.log('[console.error]', msg.text()); } });
page.on('pageerror', (err) => { errors.push(err.message); console.log('[pageerror]', err.message); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__rv, { timeout: 15000 });

const results = [];
const ok = (name, cond, extra = '') => {
  results.push({ name, pass: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const ev = (fn, ...args) => page.evaluate(fn, ...args);
const snap = () => ev(() => {
  const w = window.__rv.host.world;
  const tank = w.machines.find((m) => m && m.kind === 'waterTank').tank;
  const br = w.machines.find((m) => m && m.breaker).breaker;
  const cab = window.__rv.host.world.thermal.edges.find((e) => e.label === 'V_cab');
  const rad = window.__rv.host.world.thermal.edges.find((e) => e.label === 'V_rad');
  const wv = w.pipes.edges.find((e) => e && e.valve).valve;
  return {
    tick: w.tick, t: +w.scenario.elapsedS.toFixed(1), x: +w.vehicle.x.toFixed(1), vx: +w.vehicle.vx.toFixed(2),
    kmh: Math.round(Math.abs(w.vehicle.vx) * 3.6), mode: w.vehicle.mode, gear: w.vehicle.gear,
    target: w.vehicle.cruise.targetMps, cruise: w.vehicle.cruise.enabled, paused: window.__rv.getState().paused,
    scenario: w.scenario.state, summaryShown: !document.getElementById('summary').classList.contains('hidden'),
    helpShown: !document.getElementById('help').classList.contains('hidden'),
    tankKg: +tank.kg.toFixed(1), frontN: Math.round(w.vehicle.mass.frontLoadN), rearN: Math.round(w.vehicle.mass.rearLoadN),
    comX: +w.vehicle.mass.comLocal.x.toFixed(3),
    cabOpen: cab.valve.open, radOpen: rad.valve.open, waterOpen: wv.open,
    breaker: { closed: br.closed, tripped: br.tripped }, arrived: !!w.route.arrivedPoiId,
    fires: Object.keys(w.hazards.fires).length, derated: w.vehicle.engine.derated, leaks: w.pipes.edges.some((e) => e && e.leakRateKgPerS > 0),
    sprayCd: typeof w.flags.fireSprayCooldownS === 'number' ? +w.flags.fireSprayCooldownS.toFixed(2) : 0,
    jointInt: +w.pipes.edges[6].integrity.toFixed(2), items: w.items.filter(Boolean).map((it) => it.cell),
    stats: w.scenario.stats, alerts: [...document.querySelectorAll('#hud-alerts .alert')].map((a) => a.textContent),
    toast: document.getElementById('toast').textContent, selected: window.__rv.getState().selectedItemId,
    pausedState: window.__rv.getState(),
  };
});
async function shot(name) {
  await page.screenshot({ path: `shots/${name}.png` });
  console.log('shot', name);
}
const advance = async (sec) => {
  await ev((s) => window.__rv.advance(s), sec);
  await settle(170);
};
const clickSel = async (sel) => {
  await page.click(sel);
  await settle(160);
};

// ---------------- 1) start overlay → real-time boot
await settle(600);
let s = await snap();
const startShown = await ev(() => !document.getElementById('start-screen').classList.contains('hidden'));
ok('start overlay is shown and sim is paused on boot', startShown && s.tick === 0 && s.t === 0 && s.pausedState.started === false, `tick=${s.tick} start=${startShown}`);
await clickSel('#btn-start');
ok('start button hides overlay & marks run started', await ev(() => document.getElementById('start-screen').classList.contains('hidden') && window.__rv.getState().started === true));
await settle(1400);
s = await snap();
ok('real-time loop advances ticks', s.tick > 40 && s.t > 0.6, `tick=${s.tick} t=${s.t}`);
ok('cruise accelerates from rest', s.kmh > 8, `kmh=${s.kmh}`);
ok('page has no console/page errors', errors.length === 0, errors.join('; '));

// ---------------- 2) real keyboard input
await page.keyboard.press('ArrowUp'); await settle(120);
await page.keyboard.press('ArrowUp'); await settle(120);
await page.keyboard.press('ArrowDown'); await settle(120);
s = await snap();
ok('ArrowUp/ArrowDown adjust cruise target', Math.abs(s.target - 11) < 1e-6, `target=${s.target}`);
await page.keyboard.press('KeyG'); await settle(120);
s = await snap();
ok('G toggles to L gear', s.gear === 'L');
await page.keyboard.press('KeyG'); await settle(120);
s = await snap();
ok('G toggles back to D gear', s.gear === 'D');
await page.keyboard.press('KeyP'); await settle(150);
s = await snap();
ok('P pauses the simulation', s.paused === true);
const tickPaused = s.tick;
await settle(350);
s = await snap();
ok('paused loop does not advance ticks', s.tick === tickPaused);
await page.keyboard.press('KeyP'); await settle(150);
s = await snap();
ok('P resumes', s.paused === false);

// brake test
const kmhBefore = (await snap()).kmh;
await page.keyboard.down('Space'); await settle(1300); await page.keyboard.up('Space'); await settle(100);
s = await snap();
ok('Space brake slows vehicle', s.kmh < kmhBefore - 4, `before=${kmhBefore} after=${s.kmh}`);

// valves via keys
await page.keyboard.press('Digit2'); await settle(160);
s = await snap();
ok('Key 2 opens V_cab', s.cabOpen === true);
ok('alert shows valve opened', s.alerts.some((a) => a.includes('V_cab') && a.includes('开启')), s.alerts[0] ?? '');
await page.keyboard.press('Digit3'); await settle(160);
s = await snap();
ok('Key 3 closes V_rad', s.radOpen === false);
await page.keyboard.press('Digit3'); await settle(160);
s = await snap();
ok('Key 3 reopens V_rad', s.radOpen === true);
await page.keyboard.press('KeyK'); await settle(160);
s = await snap();
ok('Key K opens breaker', s.breaker.closed === false);
await page.keyboard.press('KeyK'); await settle(160);
s = await snap();
ok('Key K closes breaker again', s.breaker.closed === true);
await page.keyboard.press('KeyJ'); await settle(160);
s = await snap();
ok('Key J while moving is rejected with toast/toast reason', (await ev(() => document.getElementById('toast').textContent)).includes('刹停') || s.mode === 'driving');

// help overlay via button + Esc
await clickSel('[data-action="help"]');
s = await snap();
ok('help button opens help overlay', s.helpShown === true);
await page.keyboard.press('Escape'); await settle(160);
s = await snap();
ok('Esc closes help overlay', s.helpShown === false);

// ---------------- 3) fast-forward through the night with V_cab open (already opened via key)
await ev(() => window.__rv.setPaused(true));
await settle(180);
let tFF = (await snap()).t;
await advance(Math.max(0, 100 - tFF)); // compressed timeline: gravel bumps ~103–108 s
s = await snap();
ok('fast-forward approaching the bumpy gravel section', s.x > 760 && s.x < 990, `x=${s.x} t=${s.t}`);
let burstGuard = 0;
do { await advance(0.5); s = await snap(); burstGuard++; } while (s.stats.pipeBursts < 1 && burstGuard < 30);
ok('old joint burst recorded during bumps', s.stats.pipeBursts >= 1, `bursts=${s.stats.pipeBursts} t=${s.t} x=${s.x}`);
await advance(3.6); // short → fire → breaker trip → AI extinguishing
s = await snap();
ok('chain occurred: short/fire/trip recorded', s.stats.shortCircuits >= 1 && s.stats.firesStarted >= 1 && s.stats.breakerTrips >= 1, JSON.stringify(s.stats));
await shot('qa-1-crisis');
await page.keyboard.press('KeyQ'); await settle(200);
s = await snap();
ok('Q sprays the extinguisher (cooldown starts, alert shown)', s.sprayCd > 0 && s.alerts.some((a) => a.includes('灭火器')), `cd=${s.sprayCd} alerts=${s.alerts.slice(-1)}`);
await advance(17); // crew extinguishes, shuts valve, patches, dries, resets breaker
s = await snap();
ok('crew AI recovered: breaker reset & joint patched', s.breaker.closed === true && s.breaker.tripped === false && s.jointInt >= 0.8 && s.fires === 0, `int=${s.jointInt} breaker=${JSON.stringify(s.breaker)} fires=${s.fires}`);
ok('engine never derated with V_cab open + radiator', s.derated === false, `derated=${s.derated}`);
await shot('qa-2-recovered');

// ---------------- 4) canvas hover + click on valve V_rad
await page.mouse.move(924, 337); // buffer ≈ (462, 168) → V_rad icon
await settle(260);
const tooltipText = await ev(() => document.getElementById('tooltip').textContent);
ok('canvas hover shows tooltip for a hit region', tooltipText.length > 0, tooltipText.slice(0, 40));
const hitRad = await ev(() => {
  for (let dy = -14; dy <= 14; dy += 2) for (let dx = -16; dx <= 16; dx += 2) {
    const h = window.__rv.renderer.hitTest(462 + dx, 168 + dy);
    if (h && h.id === 'V_rad') return { x: 462 + dx, y: 168 + dy };
  }
  return null;
});
ok('V_rad hit region found near expected canvas position', !!hitRad, JSON.stringify(hitRad));
if (hitRad) {
  await page.mouse.click(hitRad.x * 2, hitRad.y * 2); await settle(200);
  s = await snap();
  ok('canvas click toggles V_rad closed', s.radOpen === false);
  await page.mouse.click(hitRad.x * 2, hitRad.y * 2); await settle(200);
  s = await snap();
  ok('canvas click toggles V_rad open again', s.radOpen === true);
}

// ---------------- 5) drive to POI: auto-brake → park → summary card
let arriveGuard = 0;
do { await advance(3); s = await snap(); arriveGuard++; } while (!(s.arrived && Math.abs(s.vx) < 0.35) && arriveGuard < 40);
ok('arrived at POI & auto-braked to a stop', s.arrived === true && Math.abs(s.vx) < 0.35, `x=${s.x} vx=${s.vx} t=${s.t}`);
await page.keyboard.press('KeyJ'); await settle(200);
await advance(3.2);
s = await snap();
ok('J deploys jacks & parks the RV', s.mode === 'parked', `mode=${s.mode}`);
ok('parking at POI ends scenario with success', s.scenario === 'success');
ok('summary card is shown automatically', s.summaryShown === true);
const summaryText = await ev(() => document.getElementById('sum-card').innerText.replace(/\s+/g, ' ').slice(0, 300));
console.log('  summary:', summaryText);
const sumInfo = await ev(() => ({
  starsOn: document.querySelectorAll('#sum-stars .st.on').length,
  rank: document.getElementById('sum-rank').textContent,
  best: (() => { try { return JSON.parse(localStorage.getItem('rv.best.v1') ?? 'null'); } catch { return null; } })(),
}));
ok('summary shows 2★ 老司机 (fire occurred, engine never derated)', sumInfo.starsOn === 2 && sumInfo.rank === '老司机', JSON.stringify(sumInfo));
ok('best record saved to localStorage', !!sumInfo.best && sumInfo.best.stars === 2, JSON.stringify(sumInfo.best));
await shot('qa-3-summary');

// ---------------- 6) pump from summary card (weight shift demo)
const beforePump = await snap();
await clickSel('#sum-pump');
await settle(400);
s = await snap();
ok('summary card closes & pumping starts (pumpFinished eventually)', s.summaryShown === false);
await advance(38);
s = await snap();
ok('water tank filled to 240 kg', Math.abs(s.tankKg - 240) < 0.6, `tank=${s.tankKg}`);
ok('rear axle load increases after filling (+180 kg at rear)', s.rearN - beforePump.rearN > 800, `before=${beforePump.rearN} after=${s.rearN}`);
ok('COM shifts rearward after filling', s.comX < beforePump.comX - 0.1, `before=${beforePump.comX} after=${s.comX}`);
ok('pumpFinished alert shown', s.alerts.some((a) => a.includes('净水箱已加满')), s.alerts.join(' | ').slice(0, 80));
await shot('qa-4-pumped');

// ---------------- 7) ballast relocation via canvas click while parked
const ballastHit = await ev(() => {
  for (let dy = -16; dy <= 16; dy += 2) for (let dx = -20; dx <= 20; dx += 2) {
    const h = window.__rv.renderer.hitTest(176 + dx, 218 + dy);
    if (h && h.kind === 'ballast' && h.numId === 1) return { x: 176 + dx, y: 218 + dy };
  }
  return null;
});
ok('ballast hit region found near cell (1,0)', !!ballastHit, JSON.stringify(ballastHit));
if (ballastHit) {
  await page.mouse.click(ballastHit.x * 2, ballastHit.y * 2); await settle(220);
  s = await snap();
  ok('clicking ballast selects it (parked)', s.selected === 1, `selected=${s.selected}`);
  const before = s;
  const target = await ev(() => window.__rv.renderer.bufferToCell(304, 218)); // cell (5,0)
  console.log('  target cell for click:', target);
  await page.mouse.click(304 * 2, 218 * 2); await settle(240);
  await advance(0.25); // let mass aggregation recompute on the next physics ticks (sim is paused otherwise)
  s = await snap();
  ok('clicking empty floor cell relocates ballast', s.items[0] !== before.items[0], `items ${JSON.stringify(before.items)} → ${JSON.stringify(s.items)}`);
  ok('relocating ballast forward increases front axle share / shifts COM forward', s.comX > before.comX + 0.05 && s.frontN > before.frontN + 200, `comX ${before.comX}→${s.comX}, frontN ${before.frontN}→${s.frontN}`);
  ok('selection cleared after move', s.selected === 0);
}

// ---------------- 8) summary card re-open + close
await clickSel('[data-action="summary"]'); await settle(200);
s = await snap();
ok('summary button reopens summary card', s.summaryShown === true);
await clickSel('[data-action="sumClose"]'); await settle(200);
s = await snap();
ok('sumClose hides summary', s.summaryShown === false);

// ---------------- 9) save / load / restart
await clickSel('[data-action="save"]');
const manualLen = await ev(() => (localStorage.getItem('rv.save.manual') ?? '').length);
ok('manual save written to localStorage', manualLen > 1000, `bytes=${manualLen}`);
const savedSnap = await snap();
// mutate: close V_rad via button, then load restores
await clickSel('[data-valve="V_rad"]'); await settle(180);
s = await snap();
ok('DOM valve button toggles V_rad', s.radOpen === false);
await clickSel('[data-action="load"]'); await settle(400);
s = await snap();
ok('load restores saved state (V_rad open, parked, tank 240)', s.radOpen === true && s.mode === 'parked' && Math.abs(s.tankKg - 240) < 0.6, `rad=${s.radOpen} mode=${s.mode} tank=${s.tankKg}`);
ok('restored tick resumes from saved tick', s.tick >= savedSnap.tick && s.tick - savedSnap.tick < 120, `saved=${savedSnap.tick} loaded=${s.tick}`);
// load resumes real-time & shows the summary card again (parked + success) → close it before touching bottom buttons
s = await snap();
ok('summary card visible after load of finished run', s.summaryShown === true);
await clickSel('[data-action="sumClose"]'); await settle(180);
await clickSel('[data-action="restart"]'); await settle(350);
s = await snap();
ok('restart resets to fresh run (driving, tick small, tank 60)', s.mode === 'driving' && s.tick < 80 && Math.abs(s.tankKg - 60) < 2, `tick=${s.tick} tank=${s.tankKg}`);
ok('alerts cleared on restart', s.alerts.length === 0, `alerts=${s.alerts.length}`);
await ev(() => { window.__rv.setPaused(true); });
await clickSel('[data-action="load"]'); await settle(250);
await ev(() => { window.__rv.setPaused(true); });
s = await snap();
ok('load after restart restores parked save', s.mode === 'parked' && Math.abs(s.tankKg - 240) < 0.6 && s.scenario === 'success');
await clickSel('[data-action="sumClose"]'); await settle(180);

// ---------------- 10) real-time FPS sanity (1× while paused? resume)
await ev(() => { window.__rv.setPaused(false); window.__rv.setTimeScale(1); });
const fps = await ev(() => new Promise((resolve) => {
  let n = 0; const t0 = performance.now(); const w0 = window.__rv.host.world.tick;
  function f() { n++; if (performance.now() - t0 < 1500) requestAnimationFrame(f); else resolve({ frames: n, ms: performance.now() - t0, ticks: window.__rv.host.world.tick - w0 }); }
  requestAnimationFrame(f);
}));
ok('real-time rAF loop runs smoothly (fps > 40, ticks advanced)', fps.frames / (fps.ms / 1000) > 40 && fps.ticks >= 40, JSON.stringify({ fps: +(fps.frames / (fps.ms / 1000)).toFixed(1), ticks: fps.ticks }));

// ---------------- 11) 1920×1080 integer scaling check
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 1 });
await settle(400);
const layout = await ev(() => { const st = document.getElementById('stage').getBoundingClientRect(); const hud = getComputedStyle(document.getElementById('hud')); return { w: Math.round(st.width), h: Math.round(st.height), font: hud.fontSize }; });
ok('1920×1080 viewport uses ×3 integer stage scale', layout.w === 1920 && layout.h === 1080, JSON.stringify(layout));
await page.screenshot({ path: 'shots/qa-5-1080p.png' });
console.log('final errors:', errors.length ? errors : 'none');
const failed = results.filter((r) => !r.pass);
console.log(`\nQA RESULT: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) { console.log('FAILED:', failed.map((f) => f.name + ' ' + f.extra).join(' | ')); }
await browser.close();
process.exit(failed.length ? 1 : 0);
