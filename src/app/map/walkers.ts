/** Where each sign stands, and how it walks along its road when the answer changes. The signs and the yellow paint both follow this. */
import type { SurfaceId } from '../../core/sim/surfaces';
import type { Spot } from '../route/spots';

export interface Walker {
  spot: Spot;
  /** Metres before the curve: where it is now, and where it's going. */
  now: number;
  goal: number;
  /** Metres a second. */
  pace: number;
}

export interface Walkers {
  readonly all: readonly Walker[];
  /** New answers. One that's already standing walks from where it is, and a new one starts at its curve. */
  set(spots: readonly Spot[], surface: SurfaceId): void;
  /** Moves on by some seconds. True while anyone is still walking. */
  step(seconds: number, jump: boolean): boolean;
}

/** Seconds the walk takes, roughly. */
const FOLLOW = 0.3;

export function createWalkers(): Walkers {
  let all: Walker[] = [];
  return {
    get all() {
      return all;
    },
    set(spots, surface) {
      const known = new Map(all.map((walker) => [walker.spot.curve, walker]));
      all = spots.map((spot) => ({ ...(known.get(spot.curve) ?? { now: 0, pace: 0 }), spot, goal: spot.back[surface] }));
    },
    step(seconds, jump) {
      let busy = false;
      // Quick off the mark and soft at the end.
      const pull = 2 / FOLLOW;
      const fade = Math.exp(-pull * seconds);
      for (const walker of all) {
        if (walker.now === walker.goal) continue;
        const off = walker.now - walker.goal;
        if (jump || (Math.abs(off) < 0.5 && Math.abs(walker.pace) < 5)) {
          [walker.now, walker.pace] = [walker.goal, 0];
        } else {
          const push = (walker.pace + pull * off) * seconds;
          [walker.now, walker.pace] = [Math.max(0, walker.goal + (off + push) * fade), (walker.pace - pull * push) * fade];
        }
        busy = true;
      }
      return busy;
    },
  };
}
