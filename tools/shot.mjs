// QA screenshot driver (puppeteer-core + local chromium). Usage: node tools/shot.mjs <mode> [url]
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
page.on('console', (msg) => { if (msg.type() === 'error') console.log('[console]', msg.type(), msg.text()); });
page.on('pageerror', (err) => { errors.push(err.message); console.log('[pageerror]', err.message); });
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__rv, { timeout: 15000 });
await new Promise((r) => setTimeout(r, 500));

const settle = (ms = 120) => new Promise((r) => setTimeout(r, ms));
async function advance(sec) {
  await page.evaluate((s) => window.__rv.advance(s), sec);
  await settle(160);
}
async function shot(name) {
  const path = `shots/${name}.png`;
  await page.screenshot({ path });
  console.log('shot', path);
}
async function key(code) {
  await page.keyboard.press(code);
  await settle(120);
}
async function pauseSim() {
  await page.evaluate(() => window.__rv.setPaused(true));
}
const mode = process.argv[2] ?? 'start';

if (mode === 'start') {
  await settle(900);
  await shot('01-start');
} else if (mode === 'cold') {
  await pauseSim();
  await advance(150);
  await key('Digit2'); // open V_cab
  await advance(55);
  await shot('02-coldnight');
  await advance(31);
  await shot('03-before-bump');
  await advance(2.2);
  await shot('04-burst');
  await advance(1.5);
  await shot('05-leak-short');
  await advance(0.9);
  await shot('06-fire');
  await advance(2.2);
  await shot('07-crew-action');
  await advance(3.6);
  await shot('08-fire-out');
  await advance(15);
  await shot('09-recovered');
} else if (mode === 'play') {
  await settle(700);
  await page.keyboard.press('ArrowUp');
  await settle(2600);
  await shot('10-playing');
  await page.keyboard.down('Space');
  await settle(1700);
  await shot('11-braking');
  await page.keyboard.up('Space');
  await settle(600);
}
const state = await page.evaluate(() => {
  const rv = window.__rv; const w = rv.host.world;
  return {
    tick: w.tick, t: +w.scenario.elapsedS.toFixed(1), x: +w.vehicle.x.toFixed(1), kmh: +(Math.abs(w.vehicle.vx) * 3.6).toFixed(0),
    mode: w.vehicle.mode, state: w.scenario.state, fires: Object.keys(w.hazards.fires).length, derated: w.vehicle.engine.derated,
    engC: +w.thermal.nodes.find((n) => n.label === 'engine').tempC.toFixed(1), leak: +w.pipes.edges[6].leakRateKgPerS.toFixed(2),
    breaker: w.machines.find((m) => m && m.breaker).breaker, ui: rv.getState(),
  };
});
console.log('STATE', JSON.stringify(state));
console.log('ERRORS', errors.length ? errors : 'none');
await browser.close();
