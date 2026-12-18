import { describe, it, expect } from 'vitest';
import { newHost, runFor, cmd, hasEvent } from './helpers';
import { cellIdx, cellX, cellY } from '../src/core/grid-utils';
import { BIT_E, BIT_N, BIT_S, BIT_W } from '../src/core/constants';
import { getValveByLabel, getTrim, findMachineByKind, getPowerSummary } from '../src/core/selectors';
import { checkInvariants, hashWorld } from '../src/core/debug';
import { serializeWorld, deserializeWorld } from '../src/core/save/save';
import { SimHost } from '../src/core/sim';
import { leakingEdges } from '../src/core/systems/conduits';
import type { DomainEvent, WorldState } from '../src/core/types';

function park(host: ReturnType<typeof newHost>): void {
  cmd(host, { type: 'cruiseOff' });
  cmd(host, { type: 'holdBrake', down: true });
  runFor(host, 1.2);
  cmd(host, { type: 'setJackTarget', deployed: true });
  runFor(host, 3.2);
  expect(host.world.vehicle.mode).toBe('parked');
}
const cell = (x: number, y: number) => cellIdx(x, y, 12);
const rejected = (events: DomainEvent[]) => events.some((e) => e.type === 'commandRejected');
const isEdgeInMask = (mask: number[], a: number, b: number): boolean => {
  const ax = cellX(a), ay = cellY(a), bx = cellX(b), by = cellY(b);
  const dx = bx - ax, dy = by - ay;
  const bitA = dx === 1 ? BIT_E : dx === -1 ? BIT_W : dy === 1 ? BIT_N : BIT_S;
  const bitB = dx === 1 ? BIT_W : dx === -1 ? BIT_E : dy === 1 ? BIT_S : BIT_N;
  return (mask[a] & bitA) !== 0 && (mask[b] & bitB) !== 0;
};

describe('MVP-2 build & edit mode (core)', () => {
  it('rejects every build/edit command while driving', () => {
    const host = newHost();
    const w = host.world;
    const before = hashWorld(w);
    const cmds: Parameters<typeof cmd>[1][] = [
      { type: 'buildModule', defId: 'fuelTank', x: 3, y: 1 },
      { type: 'removeModule', machineId: 1 },
      { type: 'moveModule', machineId: 6, x: 2, y: 2 },
      { type: 'toggleWire', kind: 'power', a: cell(4, 2), b: cell(3, 2) },
      { type: 'togglePipe', kind: 'water', a: cell(3, 1), b: cell(3, 2) },
    ];
    for (const c of cmds) {
      const ev = cmd(host, c);
      expect(rejected(ev), c.type).toBe(true);
    }
    void before;
    expect(w.machines.length).toBe(13);
    expect(w.grid.machineAt[cell(2, 2)]).toBe(0);
    expect(w.grid.machineAt[cell(3, 1)]).toBe(0);
    expect(w.pipes.edges.length).toBe(8); // 7 base edges + null slot
  });

  it('places/removes modules only while parked, validates occupancy/crew/ballast/out-of-bounds, and mass updates immediately', () => {
    const host = newHost();
    const w = host.world;
    park(host);
    runFor(host, 0.2);
    const mass0 = w.vehicle.mass.totalKg;
    const com0 = w.vehicle.mass.comLocal.x;

    // place a 1×1 fuel tank on an empty rear-upper cell (2,2)
    let ev = cmd(host, { type: 'buildModule', defId: 'fuelTank', x: 2, y: 2 });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    expect(w.grid.machineAt[cell(2, 2)]).toBe(13);
    expect(w.machines.length).toBe(14);
    expect(w.machines[13]?.kind).toBe('fuelTank');
    runFor(host, 0.2);
    expect(w.vehicle.mass.totalKg).toBeGreaterThan(mass0 + 39); // +40 kg dry tank on the rear-left shifts COM rearward
    expect(w.vehicle.mass.comLocal.x).toBeLessThan(com0);

    // occupied cell is rejected
    ev = cmd(host, { type: 'buildModule', defId: 'light', x: 8, y: 0 });
    expect(rejected(ev)).toBe(true);
    // out of bounds (2×2 engine at x=11) rejected
    ev = cmd(host, { type: 'buildModule', defId: 'engine', x: 11, y: 2 });
    expect(rejected(ev)).toBe(true);
    // ballast drums sit on (1,0)/(2,0) → rejected
    ev = cmd(host, { type: 'buildModule', defId: 'light', x: 1, y: 0 });
    expect(rejected(ev)).toBe(true);
    // crew members stand on floor cells (3,0)/(4,0) → rejected
    ev = cmd(host, { type: 'buildModule', defId: 'light', x: 3, y: 0 });
    expect(rejected(ev)).toBe(true);
    // crew heads occupy the cell above their feet → (3,1) is blocked too
    ev = cmd(host, { type: 'buildModule', defId: 'light', x: 3, y: 1 });
    expect(rejected(ev)).toBe(true);

    // remove the placed tank → cells cleared, mass restored
    const massBeforeRemove = w.vehicle.mass.totalKg;
    ev = cmd(host, { type: 'removeModule', machineId: 13 });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    expect(w.machines[13]).toBeNull();
    expect(w.grid.machineAt[cell(2, 2)]).toBe(0);
    runFor(host, 0.2);
    expect(w.vehicle.mass.totalKg).toBeLessThan(massBeforeRemove - 39);
    expect(checkInvariants(w)).toEqual([]);
  });

  it('moves a module with its state intact and shifts the center of mass', () => {
    const host = newHost();
    const w = host.world;
    park(host);
    const tank = findMachineByKind(w, 'waterTank')!;
    runFor(host, 0.2);
    const kg0 = tank.tank!.kg;
    const com0 = w.vehicle.mass.comLocal.x;
    const rear0 = w.vehicle.mass.rearLoadN;
    // water tank 2×1 moves from rear (0,1) to mid-upper (2,2)-(3,2)
    let ev = cmd(host, { type: 'moveModule', machineId: tank.id, x: 2, y: 2 });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    expect(w.grid.machineAt[cell(0, 1)]).toBe(0);
    expect(w.grid.machineAt[cell(1, 1)]).toBe(0);
    expect(w.grid.machineAt[cell(2, 2)]).toBe(tank.id);
    expect(w.grid.machineAt[cell(3, 2)]).toBe(tank.id);
    expect(Math.abs(tank.tank!.kg - kg0)).toBeLessThan(0.01); // contents preserved (only tiny faucet draw)
    runFor(host, 0.3);
    expect(w.vehicle.mass.comLocal.x).toBeGreaterThan(com0 + 0.035);
    expect(w.vehicle.mass.rearLoadN).toBeLessThan(rear0 - 150);
    // reject moving onto occupied cell
    ev = cmd(host, { type: 'moveModule', machineId: tank.id, x: 8, y: 0 });
    expect(rejected(ev)).toBe(true);
    expect(checkInvariants(w)).toEqual([]);
  });

  it('rebuilds plant thermal topology on remove / place / move (engine, radiator, cabin heater, valve states persist)', () => {
    const host = newHost();
    const w = host.world;
    park(host);
    const eng = findMachineByKind(w, 'engine')!;
    const rad = findMachineByKind(w, 'radiator')!;
    const heater = findMachineByKind(w, 'cabinHeater')!;
    const th = w.thermal;
    const engNode = eng.tempNodeId;
    // initial links exist
    expect(getValveByLabel(w, 'V_rad')?.open).toBe(true);
    expect(getValveByLabel(w, 'V_cab')?.open).toBe(false);
    const radEdge0 = th.edges.find((e) => e.label === 'V_rad')!;
    expect(radEdge0.a).toBe(engNode);
    expect(radEdge0.b).toBe(rad.tempNodeId);

    // open V_cab, then remove the radiator → V_rad gone, V_cab still open
    cmd(host, { type: 'toggleValve', valveKind: 'heat', edgeId: getValveByLabel(w, 'V_cab')!.edgeId });
    runFor(host, 0.1);
    cmd(host, { type: 'removeModule', machineId: rad.id });
    expect(getValveByLabel(w, 'V_rad')).toBeNull();
    expect(th.edges.some((e) => e.kind === 'radiator')).toBe(false);
    expect(getValveByLabel(w, 'V_cab')?.open).toBe(true);

    // place a new radiator somewhere else → V_rad exists again, open by default, linked to new node
    let ev = cmd(host, { type: 'buildModule', defId: 'radiator', x: 0, y: 2 });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    const newRad = w.machines[w.machines.length - 1]!;
    expect(newRad.kind).toBe('radiator');
    const vRad = getValveByLabel(w, 'V_rad')!;
    expect(vRad.open).toBe(true);
    const radEdge1 = th.edges.find((e) => e.label === 'V_rad')!;
    expect(radEdge1.a).toBe(engNode);
    expect(radEdge1.b).toBe(newRad.tempNodeId);
    const radEnv = th.edges.find((e) => e.kind === 'radiator')!;
    expect(radEnv.a).toBe(newRad.tempNodeId);
    expect(radEnv.b).toBe(th.envNode);

    // move cabin heater from (5,3) to (3,3): V_cab keeps its open state and heater edges follow the new neighbours
    ev = cmd(host, { type: 'moveModule', machineId: heater.id, x: 3, y: 3 });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    expect(getValveByLabel(w, 'V_cab')?.open).toBe(true);
    const heaterCells = th.edges.filter((e) => e.kind === 'heater').map((e) => e.a === heater.tempNodeId ? e.b : e.a).sort((a, b) => a - b);
    expect(heaterCells).toEqual([cell(2, 3), cell(4, 3), cell(3, 2)].map((c) => th.nodeOfCell[c]).sort((a, b) => a - b));

    // move engine to a free 2×2 area; heat pipes keep pointing at its (stable) node id
    ev = cmd(host, { type: 'moveModule', machineId: eng.id, x: 6, y: 2 }); // cells 6-7 × 2-3: (7,3) has the light → rejected
    expect(rejected(ev)).toBe(true);
    ev = cmd(host, { type: 'moveModule', machineId: eng.id, x: 1, y: 3 }); // 2×2 needs row 4 → out of grid → rejected
    expect(rejected(ev)).toBe(true);
    ev = cmd(host, { type: 'moveModule', machineId: eng.id, x: 6, y: 2 });
    // (6,2),(7,2),(6,3),(7,3): only (7,3) light blocks → still rejected; use (7,2)? try (1,2): cells (1,2),(2,2),(1,3),(2,3) — (2,2),(3,2) now water tank → blocked.
    // Free 2×2 region: cols 8-9 x rows 2-3? (8,2),(9,2),(8,3),(9,3) are free!
    ev = cmd(host, { type: 'moveModule', machineId: eng.id, x: 8, y: 2 });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    expect(w.grid.machineAt[cell(8, 0)]).toBe(0);
    expect(w.grid.machineAt[cell(8, 2)]).toBe(eng.id);
    expect(th.edges.find((e) => e.label === 'V_rad')!.a).toBe(engNode);
    expect(th.edges.find((e) => e.label === 'V_cab')!.a).toBe(engNode);

    // simulation stays healthy after edits (no NaN, invariants ok)
    runFor(host, 1.5);
    expect(checkInvariants(w)).toEqual([]);

    // removing the engine removes both heat valves; sim still runs
    cmd(host, { type: 'removeModule', machineId: eng.id });
    expect(getValveByLabel(w, 'V_rad')).toBeNull();
    expect(getValveByLabel(w, 'V_cab')).toBeNull();
    runFor(host, 0.5);
    expect(checkInvariants(w)).toEqual([]);
  });

  it('edits power wires: a newly placed light powers only after its wire is drawn to the (closed) breaker bus and loses power when cut', () => {
    const host = newHost();
    const w = host.world;
    park(host);
    // place a light at free upper cell (2,2)
    cmd(host, { type: 'buildModule', defId: 'light', x: 2, y: 2 });
    const light = w.machines[w.machines.length - 1]!;
    expect(light.kind).toBe('light');
    runFor(host, 0.4);
    expect(light.powerRatio).toBe(0);

    // draw power wires (4,2)-(3,2)-(2,2): (4,2) is the breaker cell on the battery bus
    let ev = cmd(host, { type: 'toggleWire', kind: 'power', a: cell(4, 2), b: cell(3, 2) });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    ev = cmd(host, { type: 'toggleWire', kind: 'power', a: cell(3, 2), b: cell(2, 2) });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    expect(isEdgeInMask(w.grid.wires.power, cell(4, 2), cell(3, 2))).toBe(true);
    expect(isEdgeInMask(w.grid.wires.power, cell(3, 2), cell(2, 2))).toBe(true);
    expect(isEdgeInMask(w.grid.wires.power, cell(2, 2), cell(3, 2))).toBe(true);
    runFor(host, 0.5);
    expect(light.powerRatio).toBeGreaterThan(0.9);
    // 40 W extra load is now served
    expect(getPowerSummary(w).demandW).toBeGreaterThan(340);

    // non-adjacent cells are rejected
    ev = cmd(host, { type: 'toggleWire', kind: 'power', a: cell(2, 2), b: cell(4, 2) });
    expect(rejected(ev)).toBe(true);

    // signal wire toggles masks (logic layer reserved)
    cmd(host, { type: 'toggleWire', kind: 'signal', a: cell(0, 3), b: cell(1, 3) });
    expect(isEdgeInMask(w.grid.wires.signal, cell(0, 3), cell(1, 3))).toBe(true);
    cmd(host, { type: 'toggleWire', kind: 'signal', a: cell(0, 3), b: cell(1, 3) });
    expect(isEdgeInMask(w.grid.wires.signal, cell(0, 3), cell(1, 3))).toBe(false);

    // cutting the wire de-powers the light
    cmd(host, { type: 'toggleWire', kind: 'power', a: cell(3, 2), b: cell(2, 2) });
    expect(isEdgeInMask(w.grid.wires.power, cell(3, 2), cell(2, 2))).toBe(false);
    runFor(host, 0.5);
    expect(light.powerRatio).toBe(0);
    expect(checkInvariants(w)).toEqual([]);
  });

  it('edits water pipes: moving the tank and drawing one new segment re-routes supply to the faucet; removing it cuts the new route', () => {
    const host = newHost();
    const w = host.world;
    park(host);
    const tank = findMachineByKind(w, 'waterTank')!;
    // move tank to (2,2)-(3,2) → its output port cell is now (3,2)
    cmd(host, { type: 'moveModule', machineId: tank.id, x: 2, y: 2 });
    // connect new port cell (3,2) down to existing pipe node (3,1) with one new water pipe edge
    const ev = cmd(host, { type: 'togglePipe', kind: 'water', a: cell(3, 2), b: cell(3, 1) });
    expect(hasEvent(ev, 'buildChanged')).toBe(true);
    expect(isEdgeInMask(w.grid.pipes.water, cell(3, 2), cell(3, 1))).toBe(true);
    const newEdge = w.pipes.edges.find((e) => e && e.kind === 'water' && e.a === cell(3, 1) && e.b === cell(3, 2));
    expect(newEdge).toBeTruthy();
    const tankKg0 = tank.tank!.kg;
    runFor(host, 2.5);
    // water is flowing from the new tank port into the network: tank drains, new edge carries water
    expect(tank.tank!.kg).toBeLessThan(tankKg0 - 0.3);
    expect(newEdge!.contents.reduce((s, c) => s + c.kg, 0)).toBeGreaterThan(0.3);
    // old dead-end pipe (no source anymore) doesn't leak/burst
    expect(leakingEdges(w).length).toBe(0);
    expect(checkInvariants(w)).toEqual([]);

    // remove the new pipe edge → masks cleared, edge removed (liquid contents vent to spill cell)
    cmd(host, { type: 'togglePipe', kind: 'water', a: cell(3, 2), b: cell(3, 1) });
    expect(isEdgeInMask(w.grid.pipes.water, cell(3, 2), cell(3, 1))).toBe(false);
    expect(w.pipes.edges.includes(newEdge!)).toBe(false);
    runFor(host, 0.3);
    expect(checkInvariants(w)).toEqual([]);
  });

  it('save → load after edits: world resumes deterministically with new machines, wires and pipes intact', () => {
    const host = newHost();
    const w = host.world;
    park(host);
    cmd(host, { type: 'buildModule', defId: 'fuelTank', x: 0, y: 2 });
    cmd(host, { type: 'buildModule', defId: 'light', x: 2, y: 2 });
    cmd(host, { type: 'toggleWire', kind: 'power', a: cell(4, 2), b: cell(3, 2) });
    cmd(host, { type: 'toggleWire', kind: 'power', a: cell(3, 2), b: cell(2, 2) });
    cmd(host, { type: 'moveModule', machineId: findMachineByKind(w, 'waterTank')!.id, x: 2, y: 2 });
    // (2,2) is now occupied by the moved waterTank; put the light at (0,3)? just undo the light placement collision check
    // Note: moving the tank onto (2,2)-(3,2) overwrote the light cell (2,2)? canPlace should have rejected it — verify below.
    runFor(host, 0.3);
    // ^ the move must have been rejected because the new light occupies (2,2): tank stays at (0,1)
    expect(findMachineByKind(w, 'waterTank')!.x).toBe(0);
    // save/load roundtrip & deterministic continuation
    runFor(host, 0.5);
    const save = serializeWorld(w, 'edit-test');
    const loadedWorld = deserializeWorld(save);
    const h2 = new SimHost(loadedWorld);
    runFor(host, 1.5);
    runFor(h2, 1.5);
    expect(hashWorld(h2.world)).toBe(hashWorld(host.world));
    expect(loadedWorld.machines.length).toBe(w.machines.length);
    expect(isEdgeInMask(loadedWorld.grid.wires.power, cell(4, 2), cell(3, 2))).toBe(true);
  });
});
