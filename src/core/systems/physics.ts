// Vehicle physics: mass aggregation, cruise control, powertrain, suspension rigid body, jacks lock, effective gravity.
import { T } from '../tuning';
import { clamp, cellCenterLocal } from '../grid-utils';
import type { SimContext } from '../context';
import type { WorldState, MassState, MachineInstance, AxleState } from '../types';

export function machineCenterLocal(m: { x: number; y: number; w: number; h: number }): { x: number; y: number } {
  return {
    x: (m.x + m.w / 2 - 6) * 0.5,
    y: (m.y + m.h / 2 - 2) * 0.5,
  };
}

/** Recompute total mass, center of mass, inertia from every mass source. Cheap enough to run every physics tick. */
export function computeMass(world: WorldState): MassState {
  const ch = world.chassis;
  let total = ch.baseMassKg;
  let mx = ch.baseMassKg * ch.baseComLocal.x;
  let my = ch.baseMassKg * ch.baseComLocal.y;
  let Io =
    ch.baseInertiaKgM2 +
    ch.baseMassKg * (ch.baseComLocal.x * ch.baseComLocal.x + ch.baseComLocal.y * ch.baseComLocal.y);
  const add = (m: number, x: number, y: number, k: number) => {
    if (!(m > 0)) return;
    total += m;
    mx += m * x;
    my += m * y;
    Io += m * (x * x + y * y + k * k);
  };
  for (const m of world.machines) {
    if (!m) continue;
    const c = machineCenterLocal(m);
    add(m.massKg + (m.tank ? m.tank.kg : 0), c.x, c.y, 0.35);
  }
  const w = world.elements.w;
  const h = world.elements.h;
  for (let cell = 0; cell < w * h; cell++) {
    const l = (world.elements.liquids.water?.[cell] ?? 0) + (world.elements.liquids.waste?.[cell] ?? 0);
    if (l > 0) {
      const p = cellCenterLocal(cell, w, h);
      add(l, p.x, p.y, 0.15);
    }
  }
  for (const cr of world.crew) {
    if (cr) add(cr.massKg, cr.pos.x, cr.pos.y + 0.5, 0.2);
  }
  for (const it of world.items) {
    if (!it) continue;
    const p = cellCenterLocal(it.cell, world.grid.w, world.grid.h);
    add(it.massKg, p.x, p.y - 0.1, 0.1);
  }
  const comX = mx / total;
  const comY = my / total;
  const Icom = Math.max(Io - total * (comX * comX + comY * comY), total * 0.25);
  const mass = world.vehicle.mass;
  mass.totalKg = total;
  mass.comLocal.x = comX;
  mass.comLocal.y = comY;
  mass.inertiaKgM2 = Icom;
  return mass;
}

export function findFuelTank(world: WorldState): MachineInstance | null {
  for (const m of world.machines) if (m && m.kind === 'fuelTank' && m.tank) return m;
  return null;
}

function staticCompression(kSpring: number, loadN: number): number {
  return clamp(loadN / kSpring, 0, T.compStopM);
}

/** Runs every 60 Hz tick. Handles locked (parked) state as a kinematic hold with static loads. */
export function stepPhysics(world: WorldState, ctx: SimContext): void {
  const dt = ctx.dt;
  const veh = world.vehicle;
  const ch = world.chassis;
  const eng = veh.engine;
  const engDef = ch.engine;
  const mass = computeMass(world);
  const fuelTank = findFuelTank(world);
  const fuelKg = fuelTank?.tank?.kg ?? 0;
  eng.running = fuelKg > 0 && !eng.cutIgnition;
  if (veh.bumpCooldownS > 0) veh.bumpCooldownS = Math.max(0, veh.bumpCooldownS - dt);

  // ------------------------------------------------------------------ locked / parked branch
  if (veh.jacks.locked) {
    veh.vx = 0;
    veh.vy = 0;
    veh.omega = 0;
    veh.cruise.throttle = 0;
    veh.cruise.brake = 0;
    const fx = ch.frontAxle.anchorLocal.x;
    const rx = ch.rearAxle.anchorLocal.x;
    const L = fx - rx;
    const W = mass.totalKg * T.G;
    const frontLoad = clamp((W * (mass.comLocal.x - rx)) / L, 0, W);
    const rearLoad = W - frontLoad;
    veh.axles.front.normalN = frontLoad;
    veh.axles.front.contact = true;
    veh.axles.front.compressionM = staticCompression(ch.frontAxle.kSpringNPerM, frontLoad);
    veh.axles.front.compressionVel = 0;
    veh.axles.front.driveN = 0;
    veh.axles.front.brakeN = 0;
    veh.axles.rear.normalN = rearLoad;
    veh.axles.rear.contact = true;
    veh.axles.rear.compressionM = staticCompression(ch.rearAxle.kSpringNPerM, rearLoad);
    veh.axles.rear.compressionVel = 0;
    veh.axles.rear.driveN = 0;
    veh.axles.rear.brakeN = 0;
    mass.frontLoadN = frontLoad;
    mass.rearLoadN = rearLoad;
    mass.frontCompressionM = veh.axles.front.compressionM;
    mass.rearCompressionM = veh.axles.rear.compressionM;
    mass.trim = (rearLoad - frontLoad) / Math.max(1, W);
    veh.gLocal.x = -T.G * Math.sin(veh.theta);
    veh.gLocal.y = -T.G * Math.cos(veh.theta);
    veh.accelLocal.x = 0;
    veh.accelLocal.y = 0;
    veh.jolt = 0;
    veh.slope = ctx.sampler.sample(veh.x).slope;
    eng.throttle = 0;
    eng.mechKW = engDef.idleMechKW;
    eng.loadFactor = engDef.idleMechKW / engDef.maxKW;
    eng.fuelKgPerS = eng.running ? engDef.idleFuelKgPerS + engDef.fuelPerKWsKg * engDef.idleMechKW : 0;
    eng.heatW = eng.running
      ? engDef.idleHeatW + engDef.heatPerKW * engDef.idleMechKW + engDef.heatPerAltW * eng.alternatorLoadW
      : 0;
    eng.alternatorAvailW = eng.running
      ? Math.min(engDef.altMaxW, T.engineAltIdleW + engDef.altPerKW * engDef.idleMechKW)
      : 0;
    eng.regenAvailW = 0;
    if (eng.running && fuelTank?.tank) fuelTank.tank.kg = Math.max(0, fuelTank.tank.kg - eng.fuelKgPerS * dt);
    return;
  }

  // ------------------------------------------------------------------ cruise control
  const cruise = veh.cruise;
  const target = clamp(cruise.targetMps, T.cruiseMinMps, T.cruiseMaxMps);
  let throttle = 0;
  let brake = 0;
  const canDrive = eng.running && (veh.gear === 'D' || veh.gear === 'L');
  if (cruise.enabled && canDrive) {
    const err = target - veh.vx;
    const satHigh = throttle >= 1 && err > 0;
    const integNext = clamp(cruise.integ + err * dt, -T.cruiseKiClamp, T.cruiseKiClamp);
    cruise.integ = integNext;
    if (err < -T.cruiseBrakeDeadband) {
      brake = clamp(-err * T.cruiseBrakeGain, 0, 0.85);
      throttle = 0;
    } else {
      throttle = clamp(T.cruiseIBase + T.cruiseKp * err + T.cruiseKi * cruise.integ, 0, 1);
    }
    if (satHigh) {
      // anti-windup: bleed the integral back toward zero when saturated high
      cruise.integ = clamp(cruise.integ - err * dt * 0.5, -T.cruiseKiClamp, T.cruiseKiClamp);
    }
    cruise.prevErr = err;
  }
  brake = Math.max(brake, clamp(veh.manualBrake, 0, 1));
  if (world.flags.autoBrake) {
    throttle = 0;
    brake = Math.max(brake, 0.8);
  }
  cruise.throttle = throttle;
  cruise.brake = brake;
  eng.throttle = throttle;

  const cosT = Math.cos(veh.theta);
  const sinT = Math.sin(veh.theta);
  const M = mass.totalKg;
  const I = mass.inertiaKgM2;
  const com = mass.comLocal;
  const rCwX = cosT * com.x - sinT * com.y;
  const rCwY = sinT * com.x + cosT * com.y;

  let Fx = 0;
  let Fy = -M * T.G;
  let tauC = 0;
  const applyAt = (rX: number, rY: number, fx: number, fy: number) => {
    Fx += fx;
    Fy += fy;
    tauC += (rX - rCwX) * fy - (rY - rCwY) * fx;
  };

  // ------------------------------------------------------------------ drive force demand
  const powerW = engDef.maxKW * 1000 * 0.9 * (eng.derated ? engDef.derateFactor : 1);
  let driveDemand = 0;
  if (canDrive && throttle > 0.001) {
    const gear = veh.gear as 'D' | 'L';
    const limit = Math.min(ch.maxDriveForceN[gear], powerW / Math.max(Math.abs(veh.vx), 1.5));
    driveDemand = throttle * limit;
  }

  // ------------------------------------------------------------------ axles: suspension + traction + brakes
  let actualDriveForce = 0;
  const updateAxle = (key: 'front' | 'rear') => {
    const def = key === 'front' ? ch.frontAxle : ch.rearAxle;
    const st: AxleState = veh.axles[key];
    const a = def.anchorLocal;
    const rAx = cosT * a.x - sinT * a.y;
    const rAy = sinT * a.x + cosT * a.y;
    const anchorWorldX = veh.x + rAx;
    const anchorWorldY = veh.y + rAy;
    const road = ctx.sampler.sample(anchorWorldX);
    st.contactX = anchorWorldX;
    const wheelCenterY = road.y + def.wheelRadiusM;
    const strutLen = anchorWorldY - wheelCenterY;
    const comp = T.strutRestM - strutLen;
    const anchorVelY = veh.vy + veh.omega * rAx;
    const compVel = -anchorVelY;
    let Fs = 0;
    if (comp > 0) {
      Fs = def.kSpringNPerM * comp + def.cDampNsPerM * compVel;
      if (comp > T.compStopM) Fs += def.kSpringNPerM * T.bumpStopMul * Math.min(comp - T.compStopM, 0.15);
      if (comp > T.compMaxM) Fs += def.kSpringNPerM * 30 * (comp - T.compMaxM);
      if (Fs < 0) Fs = 0;
    }
    st.compressionM = comp;
    st.compressionVel = compVel;
    st.contact = Fs > 0;
    st.normalN = Fs;
    if (Fs > 0) {
      applyAt(rAx, rAy, -sinT * Fs, cosT * Fs);
      const mu = road.mu * def.muScale;
      const cap = mu * Fs;
      let dN = 0;
      if (def.drive && driveDemand !== 0) {
        dN = clamp(driveDemand, -cap, cap);
        applyAt(rAx, rAy, dN, 0);
        actualDriveForce += dN;
      }
      st.driveN = dN;
      let bN = 0;
      const bWant = brake * T.brakeForceN * (key === 'rear' ? 0.9 : 1.0);
      if (bWant > 0.5) {
        if (Math.abs(veh.vx) > 0.3) bN = -Math.sign(veh.vx) * Math.min(bWant, cap);
        else bN = clamp(-veh.vx * 26000 * brake, -cap, cap);
        applyAt(rAx, rAy, bN, 0);
      }
      st.brakeN = bN;
      if (Math.abs(veh.vx) > 0.02) {
        const rr = -Math.sign(veh.vx) * Math.min(road.crr * Fs, 500);
        applyAt(rAx, rAy, rr, 0);
      }
    } else {
      st.driveN = 0;
      st.brakeN = 0;
    }
    st.wheelSpinRad += (veh.vx / def.wheelRadiusM) * dt;
  };
  updateAxle('front');
  updateAxle('rear');

  // aero drag at COM
  Fx += -0.5 * ch.aeroDensity * ch.dragCdA * veh.vx * Math.abs(veh.vx);

  // ------------------------------------------------------------------ integrate (reference = COM)
  const aCx = Fx / M;
  const aCy = Fy / M;
  const alpha = tauC / I;
  const w2 = veh.omega * veh.omega;
  const aOx = aCx + alpha * rCwY + w2 * rCwX;
  const aOy = aCy - alpha * rCwX + w2 * rCwY;
  veh.vx += aOx * dt;
  veh.vy += aOy * dt;
  veh.omega += alpha * dt;
  if (Math.abs(veh.theta) > T.maxTheta * 0.8) veh.omega *= Math.max(0, 1 - T.thetaDampRate * dt);
  veh.x += veh.vx * dt;
  veh.y += veh.vy * dt;
  veh.theta += veh.omega * dt;
  if (veh.theta > T.maxTheta) {
    veh.theta = T.maxTheta;
    veh.omega = Math.min(0, veh.omega);
  }
  if (veh.theta < -T.maxTheta) {
    veh.theta = -T.maxTheta;
    veh.omega = Math.max(0, veh.omega);
  }
  if (!isFinite(veh.x + veh.y + veh.theta + veh.vx + veh.vy + veh.omega)) {
    throw new Error('Physics NaN at tick ' + ctx.tick);
  }

  // ------------------------------------------------------------------ derived fields
  const gRawX = -aOx * cosT + (-T.G - aOy) * sinT;
  const gRawY = aOx * sinT + (-T.G - aOy) * cosT;
  if (!world.derived.gInit) {
    veh.gLocal.x = gRawX;
    veh.gLocal.y = gRawY;
    world.derived.gInit = true;
  } else {
    veh.gLocal.x = veh.gLocal.x * 0.82 + gRawX * 0.18;
    veh.gLocal.y = veh.gLocal.y * 0.82 + gRawY * 0.18;
  }
  veh.accelLocal.x = aOx * cosT + aOy * sinT;
  veh.accelLocal.y = -aOx * sinT + aOy * cosT;
  veh.jolt = Math.hypot(aOx, aOy);
  veh.slope = ctx.sampler.sample(veh.x).slope;

  // ------------------------------------------------------------------ engine outputs
  const deliveredKW = Math.abs(actualDriveForce * veh.vx) / 1000;
  eng.mechKW = engDef.idleMechKW + deliveredKW;
  eng.loadFactor = clamp(eng.mechKW / engDef.maxKW, 0, 1.4);
  eng.fuelKgPerS = eng.running ? engDef.idleFuelKgPerS + engDef.fuelPerKWsKg * eng.mechKW : 0;
  eng.heatW = eng.running
    ? engDef.idleHeatW + engDef.heatPerKW * eng.mechKW + engDef.heatPerAltW * eng.alternatorLoadW
    : 0;
  eng.alternatorAvailW = eng.running
    ? Math.min(engDef.altMaxW, T.engineAltIdleW + engDef.altPerKW * eng.mechKW)
    : 0;
  const contactAny = veh.axles.front.contact || veh.axles.rear.contact;
  eng.regenAvailW =
    (veh.gear === 'D' || veh.gear === 'L') && brake > 0.05 && veh.vx > 1 && contactAny
      ? Math.min(engDef.regenMaxW, T.engineRegenPerBrakeW * brake * (veh.vx / 10))
      : 0;
  eng.rpm = 700 + throttle * 2300 + (veh.gear === 'L' ? 150 : 0);
  if (eng.running && fuelTank?.tank) {
    fuelTank.tank.kg = Math.max(0, fuelTank.tank.kg - eng.fuelKgPerS * dt);
  }

  // ------------------------------------------------------------------ mass outputs & baselines
  const frontN = veh.axles.front.normalN;
  const rearN = veh.axles.rear.normalN;
  mass.frontLoadN = frontN;
  mass.rearLoadN = rearN;
  mass.frontCompressionM = veh.axles.front.compressionM;
  mass.rearCompressionM = veh.axles.rear.compressionM;
  mass.trim = (rearN - frontN) / Math.max(1, frontN + rearN);
  if (world.derived.initialComX === undefined) world.derived.initialComX = mass.comLocal.x;
  if (world.derived.initialRearLoadN === undefined) world.derived.initialRearLoadN = rearN;
}
