/** The road being played: a bend you can shape yourself, or a real one. Also where things on it stand. */
import {
  brakingDistance, curveSpeedLimit, extendBack, findCrash, G, makeCurve, runUp, startState, type CarState, type Road, type Setup,
} from '../../../core/sim';
import { toRoad, type RealCurve } from '../../../core/road';

export type Course = { kind: 'bend'; radius: number } | { kind: 'real'; curve: RealCurve };

export const TIGHTEST = 28;
export const WIDEST = 80;
/** Straight road before the toy bend. Most of it is only for high speeds, when the answer is that far back. */
const STRAIGHT = 340;
/** Made-up road drawn before a stored road begins, so the model never has a bare end. The car never starts on it. */
const DRAWN = 60;

/**
 * A person, next to the search's perfect driver: this long to notice and move a foot, then this share of
 * the grip used for braking. Sources for both are in how.ts.
 */
export const REACTION = 1.5;
export const GENTLE = 0.6;
/** Quiet seconds before somebody driving reaches the spot where they'd have to react. */
const QUIET = 2.5;
/** Metres farther back to look for a straighter spot to start from. */
const LOOK_BACK = 120;

export function layBend(radius: number): Road {
  return makeCurve({ radius, angleDeg: 90, lead: STRAIGHT, left: true, runout: 130 });
}

export const layReal = (curve: RealCurve): Road => extendBack(toRoad(curve), DRAWN);

const firstSpot = (course: Course): number => (course.kind === 'bend' ? 0 : DRAWN);

/** Where to start the crash on a road at these settings, and which curve it's really about. Metres along the road. */
export function lineUp(road: Road, course: Course, setup: Setup): { road: Road; from: number } {
  if (course.kind === 'real') {
    const { road: about, from } = findCrash(road, setup);
    return { road: about, from: Math.max(DRAWN, Math.min(from, about.curve.start - 30)) };
  }
  return { road, from: Math.max(0, Math.min(runUp(road, setup, 1.5), road.curve.start - personNeeds(road, setup) - 12, road.curve.start - 60)) };
}

/** Metres before the curve where a person has to start reacting to be slow enough when it begins. 0 when there's no need to slow. */
export function personNeeds({ curve }: Road, { speed, grip }: Setup): number {
  const limit = curveSpeedLimit(curve.radius, grip);
  return speed > limit ? REACTION * speed + brakingDistance(speed, limit, grip * GENTLE) : 0;
}

/** Metres before the curve where the hand formula says braking has to start, with all the grip and no reaction time. */
export const byHand = ({ curve }: Road, { speed, grip }: Setup): number => Math.max(0, brakingDistance(speed, curveSpeedLimit(curve.radius, grip), grip));

/** Metres before the curve that a guess could reasonably fall in. It comes from the hand formula, so it gives nothing away. */
export const guessRoom = (road: Road, setup: Setup): number => 1.3 * byHand(road, setup) + 6;

/** The car where somebody takes over: early enough to choose, and on a part that's straight enough to settle in. */
export function takeOver(road: Road, course: Course, setup: Setup): CarState {
  const back = Math.max(personNeeds(road, setup), 2.5 * setup.speed) + QUIET * setup.speed;
  const wanted = Math.max(firstSpot(course), road.curve.start - back);
  const gentle = (0.4 * setup.grip * G) / setup.speed ** 2;
  let from = wanted;
  for (let s = wanted; s >= firstSpot(course) && s > wanted - LOOK_BACK; s -= road.ds) {
    const bend = (at: number) => Math.abs(road.kappa[Math.round(at / road.ds)]);
    if (bend(s) < bend(from)) from = s;
    if (bend(from) < gentle) break;
  }
  return startState(road, setup, from);
}
