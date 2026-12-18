// Save/load: versioned JSON envelope around the whole WorldState (plain JSON friendly structures only).
import { SAVE_FORMAT, SAVE_VERSION } from '../constants';
import { rebuildCaches } from '../sim';
import type { WorldState } from '../types';

export interface SaveFile {
  format: 'rv-save';
  version: number;
  savedAtTick: number;
  defsHash: string;
  state: WorldState;
  meta: { scenarioId: string; playtimeS: number; label: string };
}

export function serializeWorld(world: WorldState, label = '手动存档'): SaveFile {
  const state = JSON.parse(JSON.stringify(world)) as WorldState;
  // canonical save: strip per-tick derived caches that are recomputed after load
  state.power.circuits = [];
  state.power.faults = [];
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    savedAtTick: world.tick,
    defsHash: world.defsHash,
    state,
    meta: { scenarioId: world.scenario.id, playtimeS: world.scenario.elapsedS, label },
  };
}

/** Migrate older save versions here when SAVE_VERSION grows. */
export function migrateSave(save: SaveFile): SaveFile {
  if (!save || save.format !== 'rv-save') throw new Error('无效的存档文件');
  if (typeof save.version !== 'number' || save.version > SAVE_VERSION) {
    throw new Error(`存档版本过新（${save.version} > ${SAVE_VERSION}），无法读取`);
  }
  // version 1 is current; future migrations: if (save.version === 1) { ...; save.version = 2; }
  return save;
}

export function deserializeWorld(save: SaveFile): WorldState {
  const migrated = migrateSave(save);
  const world = JSON.parse(JSON.stringify(migrated.state)) as WorldState;
  if (world.format !== 'rv-world') throw new Error('存档内容损坏');
  rebuildCaches(world);
  return world;
}

export function saveToString(world: WorldState, label = '手动存档'): string {
  return JSON.stringify(serializeWorld(world, label));
}

export function worldFromString(text: string): { world: WorldState; save: SaveFile } {
  let raw: SaveFile;
  try {
    raw = JSON.parse(text) as SaveFile;
  } catch {
    throw new Error('存档不是有效的 JSON');
  }
  const world = deserializeWorld(raw);
  return { world, save: raw };
}
