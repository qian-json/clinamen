/**
 * Questions for the engine. They go to workers, so the picture keeps moving. If a worker can't be fetched, as
 * when the connection drops, the page works the answer out itself: a short stall, but the same answer.
 */
import {
  createSim, driveWith, findWayOut, futures, lastChance, makeCurve, ordinaryDriver, startState, type CarState, type Chance, type Drive, type KnownWay, type LastChance, type Road, type Setup,
} from '../../../core/sim';

/** A worker that hasn't said anything after this many seconds isn't coming. */
const PATIENCE = 6;

export function makeAsker() {
  const sim = createSim();
  let alone = false;
  const heard = new Set<string>();

  async function ask<T>(kind: string, there: () => Promise<T | null>, here: () => T): Promise<T | null> {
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

  // The engine drops an older last chance when a newer one is asked. A game needs them all, so they wait in line.
  let line: Promise<unknown> = Promise.resolve();
  const queued = <T>(run: () => Promise<T>): Promise<T> => {
    const mine = line.then(run);
    line = mine.catch(() => null);
    return mine;
  };

  return {
    /** Opens the second worker ahead of time, so the first press doesn't have to wait for it. */
    warm: () => void sim.crash(makeCurve({ radius: 80, angleDeg: 40, lead: 20, left: true }), { speed: 5, grip: 0.8 }).catch(() => { /* The page can do it alone. */ }),
    crash: (road: Road, setup: Setup, from: number): Drive => driveWith(road, startState(road, setup, from), setup, ordinaryDriver),
    lastChance: (road: Road, drive: Drive, setup: Setup) => queued(() => ask<LastChance>('lastChance', () => sim.lastChance(road, drive, setup), () => lastChance(road, drive, setup))),
    /** Good enough to follow a slider. Null when a newer question took its place. */
    rough: (road: Road, drive: Drive, setup: Setup) => ask<LastChance | null>('rough', () => sim.roughChance(road, drive, setup), () => null),
    wayOut: (road: Road, state: CarState, setup: Setup) => queued(() => ask<Chance>('wayOut', () => sim.findWayOut(road, state, setup), () => findWayOut(road, state, setup))),
    futures: (road: Road, state: CarState, setup: Setup, count: number, known: readonly KnownWay[]) =>
      ask('futures', () => sim.futures(road, state, setup, count, known), () => futures(road, state, setup, count, known)),
  };
}
export type Asker = ReturnType<typeof makeAsker>;
