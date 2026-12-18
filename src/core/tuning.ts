// Central tuning table — every gameplay magic number lives here so tests & tuning probes can verify acceptance targets.
export const T = {
  G: 9.81,
  rhoAir: 1.2,

  // ---------------- suspension & chassis
  strutRestM: 0.62, // L0: uncompressed anchor→wheel-center distance
  compStopM: 0.36, // bump stop engages beyond this compression
  compMaxM: 0.52, // hard clamp (safety)
  bumpStopMul: 8, // bump-stop stiffness multiplier
  maxTheta: 0.5,
  thetaDampRate: 0.35, // extra damping when |theta| approaches maxTheta

  // ---------------- cruise / engine
  cruiseKp: 0.22,
  cruiseKi: 0.045,
  cruiseIBase: 0.15,
  cruiseKiClamp: 1.4,
  cruiseBrakeGain: 0.25,
  cruiseBrakeDeadband: 0.25,
  cruiseMinMps: 5,
  cruiseMaxMps: 16,
  cruiseDefaultMps: 10,
  brakeForceN: 9500,
  brakeForceReverseN: 3500,
  engineIdleMechKW: 4.0,
  engineIdleHeatW: 4600,
  engineHeatPerMechKW: 450, // W per kW of mechanical power
  engineHeatPerAltW: 1.2,
  engineAltIdleW: 260,
  engineAltPerMechKW: 62,
  engineAltMaxW: 1200,
  engineRegenMaxW: 800,
  engineRegenPerBrakeW: 900,
  engineWindMaxW: 400,
  engineWindCoef: 4.0,
  engineFuelIdleKgPerS: 0.00032,
  engineFuelPerMechKW: 0.000085,
  engineDerateFactor: 0.45,
  engineOverheatWarnC: 95,
  engineOverheatDerateC: 106,
  engineOverheatMaxC: 132,
  engineDerateHysteresisC: 5,

  // ---------------- power
  powerTiers: [1, 2, 3], // pump tier 1, heater fan tier 2, light tier 3
  shortLiquidThresholdL: 2.0,
  shortMaxKW: 4000,
  shortIgniteDelayS: 0.45,
  batteryChargeEff: 0.92,
  batteryMinSOCFraction: 0.0,

  // ---------------- pipes
  pipeCapacityKg: 0.5,
  pipeFlowRateKgPerS: 3.0,
  pipePressureBase: 1.0,
  pipePressureK: 1.6,
  pipePressureTempAlpha: 0.004,
  pipeSafeBar: 2.8,
  pipeOverBoostPerS: 3.0,
  pipeOverBoostDecayPerS: 0.8,
  pipeDamagePerBarS: 0.22,
  pipeBurstLeakKgPerS: 2.6,
  pipeSmallLeakMinIntegrity: 0,
  pipeSmallLeakK: 14,
  pipePatchIntegrity: 0.85,
  waterFeedRateKgPerS: 3.0,
  faucetKgPerS: 0.0035,

  // shock damage on bumps
  shockJoltThreshold: 7.0,
  shockCooldownS: 0.32,
  shockBaseDamage: 0.05,
  shockMinIntegrity: 0.78, // only weak fittings are meaningfully degraded

  // ---------------- thermal
  cellCapJK: 150,
  cellGX_WK: 2.2,
  cellGY_WK: 3.0,
  hullTopK: 1.5,
  hullSideK: 1.8,
  hullBottomK: 1.3,
  windowExtraK: 4.0,
  ventK: 12,
  engineCapJK: 9000,
  heatPipeRadG: 280,
  heatPipeCabG: 160,
  cabPipeMaxW: 2600,
  heaterToCellG: 60,
  radiatorG: 280,
  radiatorBaseCapW: 5200,
  radiatorCapPerMps: 560, // W per m/s of speed → cap(v) = base + coef*|v|
  thermalStepHZ: 10,

  // ---------------- elements (liquids)
  liquidCapL: 20,
  liquidFlowLps: 24, // kFlow multiplier
  liquidGravityWeight: 0.35,
  liquidDeadband: 0.02,
  liquidMaxMoveFrac: 0.5,
  liquidStepHZ: 20,

  // ---------------- hazards (fire)
  fireIgniteIntensity: 0.34,
  fireSpreadBase: 0.05,
  fireFuelBackwall: 0.16,
  fireFuelMachine: 0.22,
  fireFuelWire: 0.10,
  fireBurnRate: 0.02,
  fireIntensityGrow: 0.025,
  fireHeatW: 5200,
  fireExtinguishRate: 0.24,
  // player hand-held extinguisher (click a burning cell / Q): burst cut + refill cooldown
  fireSprayCooldownS: 1.6,
  fireSprayCut: 0.55,
  fireDamageRate: 0.012,

  // ---------------- crew
  crewSpeedMps: 1.5,
  crewMassKg: 60,
  crewWalkSpeedLadder: 0.8,
  crewStaggerS: 0.55,
  crewJoltThreshold: 6.0,
  crewJoltCooldownS: 0.9,
  crewReactDelayS: 0.7,
  crewHungerPerS: 1 / 520,
  crewHungerWarn: 0.62,
  crewEatDurationS: 5.0,
  crewWarmDurationS: 7.0,
  crewWarmRateCPerS: 0.085,
  crewBodyTempTauS: 38,
  crewColdOnsetC: 12, // air temp (C) below which the body starts cooling
  crewColdSpanC: 20, // air degrees from onset to full cold stress
  crewColdDropC: 3.4, // core temp drop at full cold stress
  crewHeatOnsetC: 34,
  crewColdWarnC: 35.4,
  crewColdHurtC: 34.0,
  crewHeatHurtC: 38.2,
  crewStaminaWorkPerS: 0.012,
  crewStaminaRestPerS: 0.025,
  crewHealthColdPerS: 0.02,
  crewHealthFirePerS: 0.12,
  crewTaskDuration: {
    shutValve: 1.1,
    tripBreaker: 1.0,
    resetBreaker: 1.5,
    patchPipe: 4.0,
    extinguishFire: 0, // progress driven by fire intensity
    eat: 5.0,
    warmUp: 7.0,
    idle: 0.5,
  } as Record<string, number>,
  crewTaskUtility: {
    extinguishFire: 100,
    shutValve: 90,
    tripBreaker: 90,
    resetBreaker: 60,
    patchPipe: 55,
    eat: 35,
    warmUp: 35,
    idle: 1,
  } as Record<string, number>,
  crewWorkRange: 4, // max Manhattan distance from workCell to target cell
  // water tank capacity & ballast are in data.ts module defs
  poipumpRateKgPerS: 6.0,
} as const;
