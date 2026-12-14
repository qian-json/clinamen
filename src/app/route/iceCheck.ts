/**
 * On ice, the quick answer is too often wrong about when it's too late. So the simulated car works that out in the background, for
 * the curves that matter most first, and the red on the road appears as it does.
 */
import type { Sim } from '../../core/sim';
import { iceQuestion, NOWHERE, ranked, type Driving, type Spot } from './spots';

/** More curves than this and the rest are too small to see anyway. */
const MOST = 24;

export interface IceCheck {
  /** Looks at these until they're done or something newer is asked. `learned` hears after each one, and `spot.late.ice` has been filled in. */
  look(spots: readonly Spot[], driving: Driving, learned: () => void): void;
  stop(): void;
}

export function createIceCheck(): IceCheck {
  let sim: Promise<Sim> | null = null;
  let newest = 0;
  const done = new WeakSet<Spot>();
  return {
    async look(spots, driving, learned) {
      const mine = ++newest;
      const here = await (sim ??= import('../../core/sim/client').then(({ createSim }) => createSim()));
      for (const spot of ranked(spots, 'ice').slice(0, MOST)) {
        if (mine !== newest) return;
        if (done.has(spot) || !spot.stand.ice || spot.back.ice === NOWHERE) continue;
        const { road, setup } = iceQuestion(spot, driving);
        const answer = await here.slowDown(road, setup);
        if (mine !== newest || !answer) return;
        done.add(spot);
        if (answer.kind !== 'slow') continue;
        spot.late.ice = Math.min(spot.stand.ice, Math.max(0, road.curve.start - answer.tooLate));
        learned();
      }
    },
    stop: () => void newest++,
  };
}
