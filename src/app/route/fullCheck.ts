/**
 * The map's signs come from the quick answer. In the background the simulated car drives the curves that matter most, so the
 * biggest sign never stands at a curve the table has no answer for. On ice the quick answer is also too often wrong about
 * when it's too late, so there it looks at many more, and the red on the road appears as it does.
 */
import { slowDown, type Sim, type SlowDown, type SurfaceId } from '../../core/sim';
import { parked } from '../ui/parked';
import { fullQuestion, NOWHERE, ranked, type Driving, type Spot } from './spots';

/** Time between two times the map hears about it, in ms, because it lays all its paint again each time. */
const APART = 300;
/** How many to look at. More curves than this and the rest are too small to see anyway, or too far down the list to come up. */
const [MOST, ON_ICE] = [8, 24];

export interface FullCheck {
  /** Looks at these until they're done or something newer is asked. `learned` hears about the first one at once and then every now and then. */
  look(spots: readonly Spot[], surface: SurfaceId, driving: Driving, learned: () => void): void;
}

function learn(spot: Spot, surface: SurfaceId, curve: number, answer: SlowDown): void {
  spot.sure[surface] = answer.kind !== 'unsure';
  if (surface === 'ice' && answer.kind === 'slow') spot.late.ice = Math.min(spot.stand.ice, Math.max(0, curve - answer.tooLate));
}

/** Is there a full answer for this one? It looks right away when nobody has yet. */
export function isSure(spot: Spot, surface: SurfaceId, driving: Driving): boolean {
  if (spot.sure[surface] === undefined) {
    const { road, setup } = fullQuestion(spot, surface, driving);
    learn(spot, surface, road.curve.start, slowDown(road, setup));
  }
  return spot.sure[surface]!;
}

export function createFullCheck(): FullCheck {
  let sim: Promise<Sim> | null = null;
  let newest = 0;
  return {
    async look(spots, surface, driving, learned) {
      const mine = ++newest;
      let told = 0;
      let more = false;
      const here = await (sim ??= import('../../core/sim/client').then(({ createSim }) => createSim()));
      for (let i = 0; i < (surface === 'ice' ? ON_ICE : MOST); i++) {
        await parked();
        if (mine !== newest) return;
        // In the order as it is now, because one without an answer has stepped down and another one has come up.
        const spot = ranked(spots, surface).find(({ stand, back, sure }) => stand[surface] && back[surface] !== NOWHERE && sure[surface] === undefined);
        if (!spot) break;
        const { road, setup } = fullQuestion(spot, surface, driving);
        const answer = await here.slowDown(road, setup);
        if (mine !== newest || !answer) return;
        learn(spot, surface, road.curve.start, answer);
        more = performance.now() - told < APART;
        if (more) continue;
        learned();
        told = performance.now();
      }
      if (more) learned();
    },
  };
}
