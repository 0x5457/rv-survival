// Enums, Command & DomainEvent unions (kept separate so types.ts can re-export cleanly).
export type FluidId = 'water' | 'waste' | 'fuel' | 'exhaust' | 'smoke';
export type PipeKind = 'water' | 'waste' | 'exhaust' | 'heat';
export type WireKind = 'power' | 'signal';
export type StructKind = 'empty' | 'backwall' | 'floor' | 'window' | 'hullVent' | 'ladder' | 'door';
export type Gear = 'R' | 'N' | 'D' | 'L';
export type VehicleMode = 'driving' | 'parked';
export type MachineKind =
  | 'engine'
  | 'fuelTank'
  | 'waterTank'
  | 'wasteTank'
  | 'battery'
  | 'radiator'
  | 'cabinHeater'
  | 'pump'
  | 'breaker'
  | 'junctionBox'
  | 'light'
  | 'faucet';

export type TaskPriority = 0 | 1 | 2 | 3 | 4;
export type TaskKind =
  | 'extinguishFire'
  | 'shutValve'
  | 'tripBreaker'
  | 'patchPipe'
  | 'dryCell'
  | 'resetBreaker'
  | 'eat'
  | 'warmUp'
  | 'idle';

export type TaskTarget =
  | { kind: 'cell'; cell: number }
  | { kind: 'machine'; machineId: number }
  | { kind: 'pipeEdge'; edgeId: number }
  | { kind: 'heatEdge'; edgeId: number }
  | { kind: 'valve'; valveKind: 'pipe' | 'heat'; edgeId: number };

// ---------------------------------------------------------------- commands
export type Command =
  | { type: 'setCruiseSpeed'; mps: number }
  | { type: 'cruiseOn' }
  | { type: 'cruiseOff' }
  | { type: 'holdBrake'; down: boolean }
  | { type: 'setGear'; gear: Gear }
  | { type: 'cycleGear' }
  | { type: 'chooseFork'; optionEdgeId: string }
  | { type: 'toggleValve'; valveKind: 'pipe' | 'heat'; edgeId: number }
  | { type: 'toggleBreaker'; machineId: number }
  | { type: 'resetBreaker'; machineId: number }
  | { type: 'setJackTarget'; deployed: boolean }
  | { type: 'toggleJack' }
  | { type: 'relocateBallast'; itemId: number; toCell: number }
  | { type: 'buildModule'; defId: string; x: number; y: number }
  | { type: 'removeModule'; machineId: number }
  | { type: 'moveModule'; machineId: number; x: number; y: number }
  | { type: 'toggleWire'; kind: 'power' | 'signal'; a: number; b: number }
  | { type: 'togglePipe'; kind: 'water' | 'waste' | 'exhaust'; a: number; b: number }
  | { type: 'setFlag'; key: string; value: number | boolean }
  | { type: 'startPump' } // oasis pumping while parked at POI
  | { type: 'sprayFire'; cell?: number } // player hand-held extinguisher burst (cooldown in flags.fireSprayCooldownS)
  | { type: 'issueCrewOrder'; crewId?: number; order: 'hold' | 'auto' }
  | { type: 'restartScenario' };

export type CommandType = Command['type'];

// ---------------------------------------------------------------- events
export type DomainEvent =
  | { type: 'commandRejected'; command: Command; reason: string }
  | { type: 'commandAck'; command: Command }
  | { type: 'modeChanged'; from: VehicleMode; to: VehicleMode }
  | { type: 'forkPrompt'; nodeId: string; options: { edgeId: string; label: string }[] }
  | { type: 'pipeLeakStarted'; pipeEdgeId: number; cell: number; fluid: FluidId; rateKgPerS: number }
  | { type: 'pipeBurst'; pipeEdgeId: number; cell: number }
  | { type: 'pipeRepaired'; pipeEdgeId: number }
  | { type: 'shortCircuit'; cell: number; circuitId: number; powerKW: number }
  | { type: 'breakerTripped'; machineId: number; circuitId: number }
  | { type: 'breakerChanged'; machineId: number; closed: boolean; tripped: boolean }
  | { type: 'fireStarted'; cell: number; cause: 'short' | 'overheat' | 'spread' }
  | { type: 'fireSpread'; from: number; to: number }
  | { type: 'fireOut'; cell: number }
  | { type: 'fireSprayed'; cell: number; hit: boolean; cooldownS: number }
  | { type: 'machineOverheat'; machineId: number; tempC: number; stage: 'warn' | 'derate' | 'damage' }
  | { type: 'engineDerated'; on: boolean; tempC: number }
  | { type: 'crewStagger'; crewId: number }
  | { type: 'crewTaskAssigned'; crewId: number; taskId: number; kind: TaskKind; label: string }
  | { type: 'crewTaskDone'; crewId: number; taskId: number; kind: TaskKind }
  | { type: 'crewTaskAborted'; crewId: number; taskId: number; kind: TaskKind }
  | { type: 'crewHurt'; crewId: number; cause: 'fire' | 'smoke' | 'cold' | 'heat' | 'short' }
  | { type: 'crewDown'; crewId: number }
  | { type: 'arrivedAtPOI'; poiId: string }
  | { type: 'ballastMoved'; itemId: number; cell: number }
  | { type: 'buildChanged'; action: 'place' | 'remove' | 'move' | 'wire' | 'pipe'; label: string }
  | { type: 'valveChanged'; valveKind: 'pipe' | 'heat'; edgeId: number; open: boolean }
  | { type: 'objectiveUpdated'; key: string; value: number; done: boolean }
  | { type: 'alert'; level: 'info' | 'warn' | 'danger'; text: string }
  | { type: 'pumpStarted' }
  | { type: 'pumpFinished' }
  | { type: 'scenarioEnded'; result: 'success' | 'failed'; summary: import('./types').ScenarioSummary };
