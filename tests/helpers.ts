import { createWorld } from '../src/core/init';
import { SimHost } from '../src/core/sim';
import type { Command, DomainEvent, WorldState } from '../src/core/types';

export function newHost(seed?: number): SimHost {
  return new SimHost(createWorld(seed));
}

export interface RunResult {
  events: DomainEvent[];
  seconds: number;
}

/** Step `seconds` of sim time; optional callback fires each tick with (tick index, events of that tick). */
export function runFor(host: SimHost, seconds: number, onTick?: (i: number, ev: DomainEvent[]) => void): RunResult {
  const steps = Math.round(seconds * 60);
  const events: DomainEvent[] = [];
  for (let i = 0; i < steps; i++) {
    const rep = host.step();
    for (const e of rep.events) events.push(e);
    if (onTick) onTick(i, rep.events);
  }
  return { events, seconds };
}

/** Step until predicate true or timeout (seconds). Returns elapsed seconds, or -1 on timeout. */
export function runUntil(host: SimHost, pred: (w: WorldState) => boolean, maxSeconds: number, events?: DomainEvent[]): number {
  const steps = Math.round(maxSeconds * 60);
  for (let i = 0; i < steps; i++) {
    const rep = host.step();
    if (events) for (const e of rep.events) events.push(e);
    if (pred(host.world)) return (i + 1) / 60;
  }
  return -1;
}

export function cmd(host: SimHost, c: Command): DomainEvent[] {
  const rep = host.dispatch(c);
  return rep.events;
}

export function eventTypes(events: DomainEvent[]): string[] {
  return events.map((e) => e.type);
}

export function hasEvent<T extends DomainEvent['type']>(events: DomainEvent[], type: T): boolean {
  return events.some((e) => e.type === type);
}

export function firstEventIndex(events: DomainEvent[], type: DomainEvent['type']): number {
  return events.findIndex((e) => e.type === type);
}
