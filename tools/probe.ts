// Dev probe: run the scenario headless and print telemetry every N seconds.
// Usage: npx vite-node tools/probe.ts [-- --auto]
import { createWorld } from '../src/core/init';
import { SimHost } from '../src/core/sim';
import { T } from '../src/core/tuning';
import { getTemps, getTrim, getResources, getPowerSummary, getBreaker, getValveByLabel, getPipeSummary, getFires, getActiveTasks } from '../src/core/selectors';
import { checkInvariants } from '../src/core/debug';

const host = new SimHost(createWorld());
const w = host.world;
const auto = process.argv.includes('--auto'); // AI-driven valve/breaker interventions (crude "good player" bot)
const verbose = process.argv.includes('--verbose');

let lastLog = -999;
const important = new Set([
  'pipeLeakStarted', 'pipeBurst', 'shortCircuit', 'breakerTripped', 'fireStarted', 'fireSpread', 'fireOut',
  'engineDerated', 'pipeRepaired', 'breakerChanged', 'valveChanged', 'crewTaskDone', 'crewDown', 'arrivedAtPOI', 'modeChanged', 'scenarioEnded', 'crewStagger',
]);
const counts: Record<string, number> = {};

for (let i = 0; i < 60 * 460; i++) {
  // crude autopilot interventions for tuning demos
  const t = w.scenario.elapsedS;
  if (auto) {
    const cab = getValveByLabel(w, 'V_cab')!;
    const rad = getValveByLabel(w, 'V_rad')!;
    const temps = getTemps(w);
    const cold = w.weather.ambientC < 6;
    // want: cabin warm at night -> cab open; if engine too hot -> rad open; on very hot -> close cab
    const wantCab = cold && temps.engineC < 96;
    const wantRad = !cold || temps.engineC > 92 || w.vehicle.x < 1900 ? true : temps.engineC > 84;
    if (cab.open !== wantCab) host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: cab.edgeId });
    const radWant = cold ? (temps.engineC > (cab.open ? 88 : 80)) : true;
    if (rad.open !== radWant) host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: rad.edgeId });
    // brake at POI end
  }
  const rep = host.step();
  for (const e of rep.events) {
    counts[e.type] = (counts[e.type] ?? 0) + 1;
    if (important.has(e.type)) {
      const brief: any = { ...e };
      if (brief.type === 'scenarioEnded') brief.summary = undefined;
      console.log(`  [t=${t.toFixed(1)}] ${JSON.stringify(brief)}`);
    }
  }
  if (w.scenario.state !== 'running' && w.vehicle.mode === 'parked' && w.scenario.elapsedS > 340) {
    // give a few more seconds after end
  }
  const sec = Math.floor(t);
  if (sec !== lastLog && sec % 15 === 0) {
    lastLog = sec;
    const temps = getTemps(w);
    const trim = getTrim(w);
    const ps = getPowerSummary(w);
    const pipe = getPipeSummary(w);
    const br = getBreaker(w);
    const v = w.vehicle;
    const fires = getFires(w);
    console.log(
      `t=${sec.toString().padStart(3)}s x=${v.x.toFixed(0).padStart(4)} v=${(v.vx * 3.6).toFixed(0).padStart(2)}km/h thr=${v.cruise.throttle.toFixed(2)} brk=${v.cruise.brake.toFixed(2)} th=${(v.theta * 57.3).toFixed(1).padStart(5)}° | ` +
      `ENG=${temps.engineC.toFixed(0).padStart(3)}° CAB=${temps.cabinC.toFixed(1).padStart(5)}° AMB=${temps.ambientC.toFixed(0).padStart(3)}° der=${v.engine.derated ? 1 : 0} | ` +
      `soc=${ps.socKWh.toFixed(2)} gen=${(ps.genW / 1000).toFixed(2)} dem=${(ps.demandW / 1000).toFixed(2)} srv=${(ps.servedW / 1000).toFixed(2)} flt=${(ps.faultW / 1000).toFixed(2)} | ` +
      `trimF=${(trim.frontPct * 100).toFixed(1)}% Fk=${trim.frontLoadN.toFixed(0)}/${trim.rearLoadN.toFixed(0)} c=${(trim.frontCompM * 100).toFixed(0)}/${(trim.rearCompM * 100).toFixed(0)}cm ${trim.totalKg.toFixed(0)}kg | ` +
      `H2O=${getResources(w).waterKg.toFixed(0)} pipe=${pipe.oldJointIntegrity.toFixed(2)} p=${pipe.maxPressureBar.toFixed(2)} leak=${pipe.leakRateKgPerS.toFixed(1)} K=${br?.closed ? 'C' : br?.tripped ? 'T' : 'O'} fires=${fires.length}`
    );
    const inv = checkInvariants(w);
    if (inv.length && verbose) console.log('  INVARIANT:', inv.slice(0, 5));
  }
  if (w.scenario.state !== 'running' && w.scenario.summary && w.tick % 60 === 0) {
    console.log('SUMMARY', JSON.stringify({ ...w.scenario.summary, comShiftM: +w.scenario.summary.comShiftM.toFixed(3), minBodyTempC: +w.scenario.summary.minBodyTempC.toFixed(1) }));
    break;
  }
}
console.log('counts', JSON.stringify(counts));
console.log('state', w.scenario.state, 'mode', w.vehicle.mode, 'x', w.vehicle.x.toFixed(1), 't', w.scenario.elapsedS.toFixed(1));
