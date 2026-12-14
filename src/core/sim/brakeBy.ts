import { startState } from './drive';
import { brakingDistance, curveSpeedLimit } from './formulas';
import { extendBack } from './road';
import { machineFor } from './machine';
import { searchFrom, type Budget } from './search';
import { trackOf } from './track';
import type { Road, Setup } from './types';

export interface BrakeOptions {
  /** How firmly this driver brakes, as a share of the grip there is. 1 is everything the tyres have. */
  firmness?: number;
  /** Seconds between deciding to brake and the brakes coming on. */
  reaction?: number;
  car?: Setup['car'];
  surface?: Setup['surface'];
}

/** Where braking has to start for one curve, measured back from where the curve begins. */
export interface BrakeBy {
  speed: number;
  /** Highest steady speed for the curve by hand formula, m/s. */
  limit: number;
  /** Road used up while reacting, metres. Already counted in both distances below. */
  reacting: number;
  /** One-line formula: reaction x speed + (speed² - limit²) / (2 x firmness x grip x g). */
  formula: number;
  /**
   * Same question answered by the car model and a driver with perfect steering who uses the whole lane.
   * 0 when the curve can be taken at full speed. Null when no distance we tried was enough.
   */
  searched: number | null;
}

const EFFORT: Budget = { ideas: 48, line: 150, free: 0 };

/** Latest point, in metres before the curve, to decide to brake. Both numbers are limits, not advice. */
export function brakeBy(road: Road, speed: number, grip: number, options: BrakeOptions = {}): BrakeBy {
  const { firmness = 0.6, reaction = 1, car, surface } = options;
  const limit = curveSpeedLimit(road.curve.radius, grip);
  const reacting = speed * reaction;
  const braking = brakingDistance(speed, limit, grip * firmness);
  const formula = speed > limit ? reacting + braking : 0;

  // Come at the curve from far enough back to brake to a stop, on a longer straight if the road is short.
  const farthest = 10 + 1.1 * brakingDistance(speed, 0, grip * firmness);
  const approach = extendBack(road, Math.max(0, farthest + 5 - road.curve.start));
  const track = trackOf(approach);
  const firmest = Math.min(machineFor(car, surface).abs, firmness);
  const works = (distance: number): boolean => {
    const setup = { speed, grip, car, surface };
    const start = startState(approach, setup, approach.curve.start - distance);
    return searchFrom(track, start, setup, EFFORT, undefined, firmest).way !== null;
  };

  let searched: number | null = null;
  if (speed <= limit && works(0.5)) {
    searched = 0;
  } else {
    // Start near the formula and step outward until one works and one doesn't, then halve.
    let late = 0;
    let early = Math.min(farthest, Math.max(4, braking));
    while (!works(early)) {
      late = early;
      if (early >= farthest) return { speed, limit, reacting, formula, searched: null };
      early = Math.min(farthest, early * 1.35 + 2);
    }
    while (early - late > 1) {
      const middle = (early + late) / 2;
      if (works(middle)) early = middle;
      else late = middle;
    }
    searched = reacting + early;
  }
  return { speed, limit, reacting, formula, searched };
}
