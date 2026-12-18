// Layered conduit network: fill-rate pressure, BFS flow toward sinks, leaks/bursts, bump shock damage.
import { T } from '../tuning';
import { MODULE_DEFS } from '../data';
import { cellIdx, clamp } from '../grid-utils';
import { drawRng } from '../rng';
import type { SimContext } from '../context';
import type { WorldState, PipeEdge, MachineInstance, FluidStack } from '../types';
import type { FluidId } from '../types-enums';
import { nearestWalkableCell } from './nav';

const INF = 1e9;

export function contentsKg(e: PipeEdge): number {
  let s = 0;
  for (const c of e.contents) s += c.kg;
  return s;
}

export function avgTemp(e: PipeEdge): number {
  const total = contentsKg(e);
  if (total <= 0) return 20;
  let s = 0;
  for (const c of e.contents) s += c.kg * c.tempC;
  return s / total;
}

export function addFluid(contents: FluidStack[], fluid: FluidId, kg: number, tempC: number): void {
  if (!(kg > 0)) return;
  const ex = contents.find((c) => c.fluid === fluid);
  if (ex) {
    ex.tempC = (ex.tempC * ex.kg + tempC * kg) / (ex.kg + kg);
    ex.kg += kg;
  } else {
    contents.push({ fluid, kg, tempC });
  }
}

/** Removes `kg` proportionally across all stacks; returns removed stacks and mutates contents. */
export function takeFluidProportional(contents: FluidStack[], kg: number): FluidStack[] {
  const total = contents.reduce((s, c) => s + c.kg, 0);
  const out: FluidStack[] = [];
  if (total <= 0 || kg <= 0) return out;
  const take = Math.min(kg, total);
  for (const c of contents) {
    const part = (c.kg / total) * take;
    c.kg -= part;
    out.push({ fluid: c.fluid, kg: part, tempC: c.tempC });
  }
  for (let i = contents.length - 1; i >= 0; i--) if (contents[i].kg <= 1e-9) contents.splice(i, 1);
  return out;
}

export function waterSourceInfo(world: WorldState): { tank: MachineInstance | null; pump: MachineInstance | null; portCell: number } {
  let tank: MachineInstance | null = null;
  let pump: MachineInstance | null = null;
  for (const m of world.machines) {
    if (!m) continue;
    if (m.kind === 'waterTank') tank = m;
    if (m.kind === 'pump') pump = m;
  }
  if (!tank) return { tank: null, pump, portCell: -1 };
  const off = MODULE_DEFS[tank.defId]?.tank?.portCell ?? [0, 0];
  const portCell = cellIdx(tank.x + off[0], tank.y + off[1], world.grid.w);
  return { tank, pump, portCell };
}

export function faucetCellOf(world: WorldState): number {
  for (const m of world.machines) if (m && m.kind === 'faucet') return cellIdx(m.x, m.y, world.grid.w);
  return -1;
}

export function patchPipeEdge(world: WorldState, edgeId: number): boolean {
  const e = world.pipes.edges[edgeId];
  if (!e) return false;
  e.integrity = T.pipePatchIntegrity;
  e.burst = false;
  e.wasBurst = false;
  e.pressureBoost = 0;
  return true;
}

function capable(e: PipeEdge): boolean {
  return !e.valve || e.valve.open;
}

function deriveEdge(world: WorldState, e: PipeEdge, ctx: SimContext): void {
  const fill = contentsKg(e);
  const fillRatio = fill / e.capacityKg;
  const tf = clamp(1 + T.pipePressureTempAlpha * (avgTemp(e) - 20), 0.85, 1.5);
  e.pressureBar = T.pipePressureBase + T.pipePressureK * fillRatio * tf + e.pressureBoost;
  const pf = clamp(e.pressureBar / 2.2, 0.35, 1.6);
  const burst = e.integrity <= 1e-6;
  let leak = 0;
  // a burst fitting keeps leaking (stays a sink so upstream keeps feeding it); ejection itself is capped by contents
  if (burst) leak = T.pipeBurstLeakKgPerS * pf;
  e.leakRateKgPerS = leak;
  e.burst = burst;
  if (burst && !e.wasBurst) {
    ctx.emit({ type: 'pipeBurst', pipeEdgeId: e.id, cell: e.spillCell });
    world.scenario.stats.pipeBursts++;
  }
  if (leak > 0 && !e.wasLeaking) {
    ctx.emit({ type: 'pipeLeakStarted', pipeEdgeId: e.id, cell: e.spillCell, fluid: e.kind === 'water' ? 'water' : 'waste', rateKgPerS: leak });
  }
  e.wasBurst = burst;
  e.wasLeaking = leak > 0;
}

function solveKind(world: WorldState, ctx: SimContext, kind: Exclude<PipeEdge['kind'], 'heat'>, edges: PipeEdge[], dt: number): void {
  // 1) decay overpressure boost
  for (const e of edges) e.pressureBoost = Math.max(0, e.pressureBoost - T.pipeOverBoostDecayPerS * dt);

  // 2) derived pressure/leak + events, then overpressure damage
  for (const e of edges) deriveEdge(world, e, ctx);
  for (const e of edges) {
    if (e.pressureBar > T.pipeSafeBar) {
      e.integrity = Math.max(0, e.integrity - T.pipeDamagePerBarS * (e.pressureBar - T.pipeSafeBar) * dt);
    }
  }

  // 3) adjacency (edges sharing a cell)
  const n = edges.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = edges[i];
      const b = edges[j];
      if (a.a === b.a || a.a === b.b || a.b === b.a || a.b === b.b) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }

  // 4) sinks & BFS distance field
  const faucetCell = faucetCellOf(world);
  const faucetOn = kind === 'water' && faucetCell >= 0 && world.flags.faucetOn !== false;
  const dist = new Array<number>(n).fill(INF);
  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    const e = edges[i];
    const touchesFaucet = faucetOn && (e.a === faucetCell || e.b === faucetCell);
    const isSink = e.leakRateKgPerS > 0 || (touchesFaucet && capable(e));
    if (isSink) {
      dist[i] = 0;
      queue.push(i);
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi];
    if (!capable(edges[i])) continue;
    for (const j of adj[i]) {
      if (dist[j] === INF && capable(edges[j])) {
        dist[j] = dist[i] + 1;
        queue.push(j);
      }
    }
  }
  for (let i = 0; i < n; i++) edges[i].distToSink = dist[i];

  // map cell -> local edge indices (for faucet consume / source injection)
  const edgesAtCell = (cell: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) if (edges[i].a === cell || edges[i].b === cell) out.push(i);
    return out;
  };

  // 5) leaks eject contents into element cells
  for (let i = 0; i < n; i++) {
    const e = edges[i];
    if (e.leakRateKgPerS <= 0) continue;
    const fill = contentsKg(e);
    const amount = Math.min(fill, e.leakRateKgPerS * dt);
    if (amount <= 0) continue;
    const parts = takeFluidProportional(e.contents, amount);
    for (const p of parts) {
      if (p.fluid === 'water' || p.fluid === 'waste') {
        const arr = world.elements.liquids[p.fluid];
        if (arr) arr[e.spillCell] = (arr[e.spillCell] ?? 0) + p.kg;
      }
    }
  }

  // 6) faucet consumption
  if (faucetOn) {
    let demand = T.faucetKgPerS * dt;
    // consume only from edges that directly touch the faucet cell (dist 0)
    for (const i of edgesAtCell(faucetCell)) {
      if (demand <= 0) break;
      const e = edges[i];
      if (!capable(e)) continue;
      const waterKg = e.contents.filter((c) => c.fluid === 'water').reduce((s, c) => s + c.kg, 0);
      if (waterKg <= 0) continue;
      const take = Math.min(waterKg, demand);
      // remove water from stacks
      let left = take;
      const fresh: FluidStack[] = [];
      for (const c of e.contents) {
        if (c.fluid === 'water' && left > 0) {
          const t = Math.min(c.kg, left);
          c.kg -= t;
          left -= t;
        }
        if (c.kg > 1e-9) fresh.push(c);
      }
      e.contents = fresh;
      demand -= take;
      world.derived.faucetKg = ((world.derived.faucetKg as number) ?? 0) + take;
    }
  }

  // 7) push contents from far edges toward lower-dist neighbours (farthest first)
  let maxDist = 0;
  for (let i = 0; i < n; i++) if (dist[i] < INF && dist[i] > maxDist) maxDist = dist[i];
  for (let d = maxDist; d >= 1; d--) {
    for (let i = 0; i < n; i++) {
      if (dist[i] !== d || !capable(edges[i])) continue;
      const e = edges[i];
      if (e.contents.length === 0) continue;
      // push toward lower-dist edges; same-dist neighbours are allowed as secondary targets so slack can
      // migrate sideways across branched layers (needed once players draw/reroute pipes in build mode)
      const targets = adj[i]
        .filter((j) => dist[j] < INF && dist[j] <= d && capable(edges[j]))
        .sort((x, y) => dist[x] - dist[y] || edges[x].id - edges[y].id);
      if (targets.length === 0) continue;
      let budget = e.flowRateKgPerS * dt;
      // copy stacks so we can iterate safely while mutating
      const stacks = e.contents.map((c) => ({ ...c }));
      for (const st of stacks) {
        for (const j of targets) {
          if (budget <= 1e-12 || st.kg <= 1e-12) break;
          const te = edges[j];
          const room = te.capacityKg - contentsKg(te);
          if (room <= 1e-12) continue;
          const amt = Math.min(st.kg, budget, room);
          addFluid(te.contents, st.fluid, amt, st.tempC);
          st.kg -= amt;
          budget -= amt;
        }
      }
      // rebuild contents from stacks
      e.contents = stacks.filter((s) => s.kg > 1e-9);
    }
  }

  // 8) source injection + deadhead overpressure (water only)
  if (kind === 'water') {
    const { tank, pump, portCell } = waterSourceInfo(world);
    let sourceRate = 0;
    if (tank?.tank && pump && pump.enabled && world.flags.pumpOn !== false) {
      sourceRate = T.waterFeedRateKgPerS * clamp(pump.powerRatio, 0, 1);
    }
    if (sourceRate > 0 && tank?.tank && tank.tank.kg > 0 && portCell >= 0) {
      const localAtPort = edgesAtCell(portCell);
      let candidate = -1;
      let bestD = INF + 1;
      for (const i of localAtPort) {
        if (!capable(edges[i])) continue;
        if (dist[i] < bestD || (dist[i] === bestD && candidate >= 0 && edges[i].id < edges[candidate].id)) {
          bestD = dist[i];
          candidate = i;
        }
      }
      let injected = 0;
      if (candidate >= 0 && dist[candidate] < INF) {
        const ce = edges[candidate];
        const room = ce.capacityKg - contentsKg(ce);
        if (room > 1e-9) {
          const amt = Math.min(sourceRate * dt, tank.tank.kg, room);
          if (amt > 0) {
            tank.tank.kg -= amt;
            addFluid(ce.contents, 'water', amt, tank.tank.tempC);
            injected = amt;
          }
        }
      }
      // deadhead: nothing injected, tank has water, source edges full
      if (injected <= 1e-12) {
        // find component reachable from source-adjacent capable edges
        const start = localAtPort.filter((i) => capable(edges[i]));
        const comp = new Set<number>();
        const stack = [...start];
        for (const s of start) comp.add(s);
        while (stack.length) {
          const i = stack.pop()!;
          for (const j of adj[i]) if (capable(edges[j]) && !comp.has(j)) { comp.add(j); stack.push(j); }
        }
        // relief if component touches a closed valve edge
        let relief = false;
        for (const i of comp) {
          for (const j of adj[i]) {
            if (!capable(edges[j])) { relief = true; break; }
          }
          if (relief) break;
        }
        const full = start.length > 0 && start.every((i) => edges[i].capacityKg - contentsKg(edges[i]) <= 1e-6);
        if (!relief && full) {
          for (const i of comp) edges[i].pressureBoost += T.pipeOverBoostPerS * dt;
        }
      }
    }
  }

  // 9) final derived view (no event emission)
  for (let i = 0; i < n; i++) deriveEdge(world, edges[i], ctx);
  // ensure events are not re-emitted in the final pass
  for (const e of edges) {
    e.wasBurst = e.integrity <= 1e-6;
    e.wasLeaking = e.leakRateKgPerS > 0;
  }
}

export function stepConduits(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const edgesAll = world.pipes.edges;
  const hz = world.hazards;
  hz.shockCooldownS = Math.max(0, hz.shockCooldownS - dt);

  // bump shock damage to weak fittings (uses jolt from physics)
  if (world.vehicle.jolt > T.shockJoltThreshold && hz.shockCooldownS <= 0 && !world.vehicle.jacks.locked) {
    hz.shockCooldownS = T.shockCooldownS;
    for (const e of edgesAll) {
      if (!e || e.integrity <= 0) continue;
      if (e.integrity < T.shockMinIntegrity) {
        const r = drawRng(world.rng, 'wear');
        const dmg = T.shockBaseDamage * (1.25 - e.integrity * 0.5) * (0.7 + 0.6 * r);
        e.integrity = Math.max(0, e.integrity - dmg);
      }
    }
  }

  const kinds: Exclude<PipeEdge['kind'], 'heat'>[] = ['water', 'waste', 'exhaust'];
  for (const kind of kinds) {
    const edges: PipeEdge[] = [];
    for (const e of edgesAll) if (e && e.kind === kind) edges.push(e);
    if (edges.length === 0) continue;
    solveKind(world, ctx, kind, edges, dt);
  }
}

/** Edges that are currently leaking (leakRate > 0). */
export function leakingEdges(world: WorldState): PipeEdge[] {
  const out: PipeEdge[] = [];
  for (const e of world.pipes.edges) if (e && e.leakRateKgPerS > 0) out.push(e);
  return out;
}

/**
 * Finds the nearest open manual valve upstream of a leaking edge (walking toward the water source port).
 * Returns the valve edge id and the walkable cell a crew should stand on to operate it.
 */
export function findUpstreamValve(world: WorldState, leakEdgeId: number): { edgeId: number; workCell: number } | null {
  const { portCell } = waterSourceInfo(world);
  if (portCell < 0) return null;
  const edges: PipeEdge[] = [];
  for (const e of world.pipes.edges) if (e && e.kind === 'water') edges.push(e);
  const start = edges.findIndex((e) => e.id === leakEdgeId);
  if (start < 0) return null;
  const n = edges.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = edges[i];
      const b = edges[j];
      if (a.a === b.a || a.a === b.b || a.b === b.a || a.b === b.b) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }
  const came = new Array<number>(n).fill(-2);
  const q: number[] = [start];
  came[start] = -1;
  let goal = -1;
  for (let qi = 0; qi < q.length && goal < 0; qi++) {
    const i = q[qi];
    if (edges[i].a === portCell || edges[i].b === portCell) {
      goal = i;
      break;
    }
    for (const j of adj[i]) {
      const ej = edges[j];
      if (came[j] !== -2) continue;
      if (ej.valve && !ej.valve.open) continue; // closed valves block the upstream path
      came[j] = i;
      q.push(j);
    }
  }
  if (goal < 0) return null;
  // walk from leak toward source, pick first open manual valve
  let cur = goal;
  for (let guard = 0; guard < n + 2 && cur !== -1; guard++) {
    const e = edges[cur];
    if (e.valve && e.valve.open && e.valve.control === 'manual') {
      return { edgeId: e.id, workCell: nearestWalkableCell(world, [e.a, e.b]) };
    }
    cur = came[cur];
  }
  return null;
}
