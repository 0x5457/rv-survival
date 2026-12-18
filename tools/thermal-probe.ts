import { createWorld } from '../src/core/init';
import { SimHost } from '../src/core/sim';
import { getTemps, getValveByLabel, getResources } from '../src/core/selectors';
import { crewAirTemp } from '../src/core/systems/thermal';

type Policy = 'passive' | 'both' | 'cabOnly' | 'closed' | 'auto';
function run(policy: Policy, untilS = 330) {
  const host = new SimHost(createWorld());
  const w = host.world;
  let derateAt = -1, cabAt150 = 0;
  const cab = getValveByLabel(w, 'V_cab')!;
  const rad = getValveByLabel(w, 'V_rad')!;
  const cabEdge = cab.edgeId, radEdge = rad.edgeId;
  const log: string[] = [];
  let applied = false;
  for (let i = 0; i < 60 * untilS; i++) {
    const t = w.scenario.elapsedS;
    if (t >= 150 && !applied) {
      applied = true;
      if (policy === 'both') { host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: cabEdge }); }
      if (policy === 'cabOnly') { host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: cabEdge }); host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: radEdge }); }
      if (policy === 'closed') { host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: radEdge }); }
    }
    if (policy === 'auto' && t >= 150) {
      const temps = getTemps(w);
      const cabV = getValveByLabel(w, 'V_cab')!; const radV = getValveByLabel(w, 'V_rad')!;
      // rule: open cab; keep engine in band [70, 92] by toggling radiator
      if (!cabV.open) host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: cabV.edgeId });
      const wantRad = temps.engineC > (radV.open ? 72 : 90);
      if (radV.open !== wantRad) host.enqueue({ type: 'toggleValve', valveKind: 'heat', edgeId: radV.edgeId });
    }
    host.step();
    if (derateAt < 0 && w.vehicle.engine.derated) derateAt = t;
    if (Math.abs(t - 149.5) < 0.01) cabAt150 = getTemps(w).cabinC;
    if ([140, 155, 170, 185, 200, 215, 230, 245, 260, 275, 290, 305, 320].some(s => Math.abs(t - s) < 0.006)) {
      const tp = getTemps(w);
      log.push(`  t=${t.toFixed(0)} x=${w.vehicle.x.toFixed(0)} v=${(w.vehicle.vx*3.6).toFixed(0)} ENG=${tp.engineC.toFixed(0)} CAB=${tp.cabinC.toFixed(1)} amb=${tp.ambientC.toFixed(0)} der=${w.vehicle.engine.derated?1:0} cabV=${getValveByLabel(w,'V_cab')!.open?1:0} radV=${getValveByLabel(w,'V_rad')!.open?1:0}`);
    }
  }
  console.log(`[${policy}] derateAt=${derateAt < 0 ? '-' : derateAt.toFixed(1)} minCrewBody=${Math.min(...w.crew.filter(Boolean).map(c => c!.needs.bodyTempC)).toFixed(1)} state=${w.scenario.state} x=${w.vehicle.x.toFixed(0)} t=${w.scenario.elapsedS.toFixed(0)}`);
  console.log(log.join('\n'));
}
for (const p of ['passive', 'both', 'cabOnly', 'closed', 'auto'] as Policy[]) run(p);
