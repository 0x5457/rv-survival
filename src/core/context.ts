import type { DomainEvent } from './types-enums';
import type { RoadSampler } from './systems/terrain';

export interface SimContext {
  tick: number;
  dt: number;
  events: DomainEvent[];
  sampler: RoadSampler;
  emit(e: DomainEvent): void;
}

export function makeContext(sampler: RoadSampler, tick = 0, dt = 1 / 60): SimContext {
  const events: DomainEvent[] = [];
  return {
    tick,
    dt,
    events,
    sampler,
    emit(e: DomainEvent) {
      events.push(e);
    },
  };
}
