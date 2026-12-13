/**
 * Questions for the engine. They go to a worker, so the picture keeps moving. If the worker can't be fetched,
 * as when the connection drops, the page works them out itself: not as smooth for a moment, but the same answer.
 */
import { createSim, futures, lastChance, type CarState, type Drive, type KnownWay, type LastChance, type Road, type Setup } from '../../../core/sim';

/** A worker that hasn't said anything after this many seconds isn't coming. The longest search takes about two. */
const PATIENCE = 6;

export interface Asker {
  /** All of these give null when a newer question took their place. */
  lastChance(road: Road, drive: Drive, setup: Setup): Promise<LastChance | null>;
  /** A quicker answer while something is still moving. */
  roughChance(road: Road, drive: Drive, setup: Setup): Promise<LastChance | null>;
  futures(road: Road, state: CarState, setup: Setup, count: number, known: readonly KnownWay[]): Promise<Drive[] | null>;
}

export function makeAsker(): Asker {
  const sim = createSim();
  let alone = false;
  /** Each kind of question can have its own worker, so each has to be heard from once. */
  const heard = new Set<string>();
  async function ask<T>(kind: string, there: () => Promise<T | null>, here: () => T | null): Promise<T | null> {
    if (!alone) {
      try {
        const late = new Promise<never>((_, reject) => heard.has(kind) || setTimeout(reject, PATIENCE * 1000));
        const answer = await Promise.race([there(), late]);
        if (answer) heard.add(kind);
        return answer;
      } catch {
        alone = true;
      }
    }
    return here();
  }
  return {
    lastChance: (road, drive, setup) => ask('lastChance', () => sim.lastChance(road, drive, setup), () => lastChance(road, drive, setup)),
    roughChance: (road, drive, setup) => ask('roughChance', () => sim.roughChance(road, drive, setup), () => null),
    futures: (road, state, setup, count, known) => ask('futures', () => sim.futures(road, state, setup, count, known), () => futures(road, state, setup, count, known)),
  };
}
