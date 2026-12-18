import { createWorld } from '../src/core/init';
import { SimHost } from '../src/core/sim';
import { getValveByLabel, getBreaker, getTemps, getPipeSummary } from '../src/core/selectors';
import { cellIdx } from '../src/core/grid-utils';

function run(mode: 'closeValve' | 'tripBreaker' | 'good') {
  const host = new SimHost(createWorld());
  const w = host.world;
  const evs: { t: number; type: string; extra?: any }[] = [];
  let acted = false, acted2 = false, arrivedT = -1, parkedT = -1, deratedT = -1;
  for (let i = 0; i < 60 * 460; i++) {
    const t = w.scenario.elapsedS;
    if (mode === 'good' && t >= 150 && !acted2) { acted2 = true; const cab = getValveByLabel(w, 'V_cab')!; host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: cab.edgeId }); }
    const rep = host.step();
    for (const e of rep.events) {
      if (['pipeLeakStarted','pipeBurst','shortCircuit','fireStarted','fireOut','breakerTripped','breakerChanged','pipeRepaired','valveChanged','crewTaskDone','arrivedAtPOI','modeChanged','scenarioEnded','pumpFinished','engineDerated'].includes(e.type)) evs.push({ t: +t.toFixed(1), type: e.type, extra: (e as any).kind ?? (e as any).result ?? '' });
      if (!acted && e.type === 'pipeBurst') {
        acted = true;
        if (mode === 'closeValve') { const v = getValveByLabel(w, 'V_water')!; host.enqueue({ type: 'toggleValve', valveKind: 'pipe', edgeId: v.edgeId }); }
        if (mode === 'tripBreaker') { const b = getBreaker(w)!; host.enqueue({ type: 'toggleBreaker', machineId: b.machineId }); }
      }
    }
    if (w.vehicle.engine.derated && deratedT < 0) deratedT = t;
    if (w.route.arrivedPoiId) arrivedT = t;
  }
  const wtr = w.elements.liquids.water[cellIdx(6,0,12)];
  console.log(`\n[${mode}] state=${w.scenario.state} endT=${w.scenario.elapsedS.toFixed(0)} x=${w.vehicle.x.toFixed(0)} arrivedT=${arrivedT.toFixed(1)} deratedT=${deratedT.toFixed(1)} Jwater=${wtr.toFixed(2)} maxTemp=${getTemps(w).engineC.toFixed(0)} pipeInt=${getPipeSummary(w).oldJointIntegrity.toFixed(2)} leak=${getPipeSummary(w).leaking} K=${JSON.stringify(getBreaker(w))} tasks=${w.scenario.stats.crewTasksDone} fires=${w.scenario.stats.firesStarted} shorts=${w.scenario.stats.shortCircuits}`);
  console.log('  ' + evs.map(e => `${e.t}:${e.type}${e.extra ? '(' + e.extra + ')' : ''}`).join(' '));
}
for (const m of ['closeValve', 'tripBreaker', 'good'] as const) run(m);
