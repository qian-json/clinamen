import { laneAt } from '../../sim';
import type { Road } from '../../sim/types';

/** Paved road past the outer lines, in metres. */
const SHOULDER = 0.55;
/** Lanes get this many metres wider, divided by the radius, less 1. It's the simulation's rule, see "Hairpins" in its README. */
const RULE = 25;
/** The other lane can't reach farther into a bend than this share of its radius, or it would run past the point everything turns around. */
const INTO = 0.8;
/** The far edge follows the bend and not every wobble in the map: it's evened out over this many metres each way. */
const EVEN = 5;

/** The paved edges in metres left of the middle of your lane, and how wide that lane is. The other lane is on your left, or on your right where people drive on the left. */
export interface Edges { right: number; left: number; lane: number }

/** Edges of a road that isn't in a tight bend. */
export function usualEdges(lane: number, leftHand: boolean): Edges {
  const near = lane / 2 + SHOULDER, far = lane * 1.5 + SHOULDER;
  return leftHand ? { right: -far, left: near, lane } : { right: -near, left: far, lane };
}

/** Nobody measures the other lane, so it only gets what the rule gives a lane that much farther from the middle of the bend. */
function otherLane(usual: number, yours: number): number {
  const radius = RULE / (1 + yours - usual);
  return usual + (yours > usual ? Math.max(0, RULE / (radius + yours) - 1) : 0);
}

/** How far the paving reaches past the middle of your lane on the other lane's side, for every point of a road. */
const reaches = new WeakMap<Road, { right: Float64Array; left: Float64Array }>();

function reachOf(road: Road, leftHand: boolean): Float64Array {
  let both = reaches.get(road);
  if (!both) {
    const reach = Math.round(EVEN / road.ds), around = (i: number) => [Math.max(0, i - reach), Math.min(road.n, i + reach + 1)] as const;
    const into = (side: number) => {
      const usual = road.lane * 1.5 + SHOULDER;
      const most = Float64Array.from(road.kappa, (kappa, i) => {
        const yours = laneAt(road, i * road.ds), wanted = yours / 2 + otherLane(road.lane, yours) + SHOULDER;
        return kappa * side > 0 ? Math.min(wanted, Math.max(usual, INTO / (kappa * side))) : wanted;
      });
      // First the least around each point and then the average of those, so it never reaches farther in than it may.
      const least = most.map((_, i) => Math.min(...most.subarray(...around(i))));
      return least.map((_, i) => {
        const part = least.subarray(...around(i));
        return part.reduce((sum, m) => sum + m, 0) / part.length;
      });
    };
    reaches.set(road, (both = { right: into(-1), left: into(1) }));
  }
  return leftHand ? both.right : both.left;
}

/** Edges at a distance along the road. Tight bends are wider, by the same rule that says who's still in their lane. */
export function edgesAt(road: Road, leftHand: boolean, s: number): Edges {
  const at = Math.max(0, Math.min(road.n - 1.001, s / road.ds)), i = Math.floor(at), f = at - i, reach = reachOf(road, leftHand);
  const a = laneAt(road, i * road.ds), lane = a + (laneAt(road, (i + 1) * road.ds) - a) * f;
  const near = lane / 2 + SHOULDER, far = reach[i] + (reach[i + 1] - reach[i]) * f;
  return leftHand ? { right: -far, left: near, lane } : { right: -near, left: far, lane };
}
