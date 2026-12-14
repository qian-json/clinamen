/** Where each sign stands, and how it walks along its road when the answer changes. The signs and the yellow paint both follow this. */
import type { SurfaceId } from '../../core/sim/surfaces';
import { ranked, type Spot } from '../route/spots';

/** Metres before a curve: where something is now, where it's going, and how fast, in metres a second. */
interface Walk {
  now: number;
  goal: number;
  pace: number;
}

export interface Walker {
  spot: Spot;
  /** 0 for the curve that matters most. */
  rank: number;
  /** The sign, and the spot from which slowing down is too late. */
  sign: Walk;
  late: Walk;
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
      const rank = new Map(ranked(spots, surface).map((spot, i) => [spot, i]));
      all = spots.map((spot) => {
        const { sign, late } = known.get(spot.curve) ?? { sign: { now: 0, pace: 0 }, late: { now: 0, pace: 0 } };
        return { spot, rank: rank.get(spot)!, sign: { ...sign, goal: spot.stand[surface] }, late: { ...late, goal: spot.late[surface] } };
      });
    },
    step(seconds, jump) {
      let busy = false;
      // Quick off the mark and soft at the end.
      const pull = 2 / FOLLOW;
      const fade = Math.exp(-pull * seconds);
      for (const walker of all.flatMap(({ sign, late }) => [sign, late])) {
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
