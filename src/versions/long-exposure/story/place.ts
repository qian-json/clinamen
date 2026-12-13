/** Which road, where the drive on it starts, and how fast and slippery it is. */
import {
  curveSpeedLimit, driveWith, findCrash, makeCurve, mphToMps, mpsToMph, ordinaryDriver, runUp, startState, stateAt, type Road, type Setup,
} from '../../../core/sim';
import { builtInCurve, toRoad, type Challenge, type RealCurve } from '../../../core/road';
import type { Scene } from '../exposure/types';
import { personBrakes } from '../exposure/facts';

/** The road the page opens on. It's made up, so its curve can be pulled tighter or wider. */
export const FIRST = { radius: 80, speed: mphToMps(29), grip: 0.12 };
/** Straight road before the curve. Long enough that the place where a person has to brake has somewhere to run to. */
const LEAD = 300;
/** Shifts the road so its curve stays where the trees and the house look best from it. */
const CURVE_AT = 70;

/** How a link names the made-up road. The radius comes after it. */
export const STUDIO_ROAD = 'bend-';

const bends = new Map<number, Road>();
/** A plain curve after a straight. The same radius always gives the same road object, so nothing is sent or built twice. */
function bend(radius: number): Road {
  const known = bends.get(radius);
  if (known) return known;
  const road = makeCurve({ radius, angleDeg: 90, lead: LEAD, left: true, runout: 90 });
  road.x.forEach((x, i) => (road.x[i] = x + CURVE_AT - LEAD));
  if (bends.size > 40) bends.clear();
  bends.set(radius, road);
  return road;
}

export interface Place {
  /** The road as it lies there. */
  whole: Road;
  /** The same road, about the curve that gets the car, and where the drive starts. */
  road: Road;
  from: number;
  /** Set when it's a real road. */
  real?: RealCurve;
}

/** A speed that gets people into trouble on this curve without being silly: a third more than it holds. */
export function livelySpeed(radius: number, grip: number): number {
  return mphToMps(Math.max(18, Math.min(58, Math.round(mpsToMph(curveSpeedLimit(radius, grip)) * 1.33))));
}

/** Metres along the road where the car ends up leaving its lane, or null if it never does. */
function leaves(road: Road, setup: Setup, from: number): number | null {
  const drive = driveWith(road, startState(road, setup, from), setup, ordinaryDriver);
  return drive.leftLaneAt === null ? null : stateAt(drive, drive.leftLaneAt / drive.dt).s;
}

/** Seconds of plain driving in the photo before a person would have to brake, and the least road before the curve. */
const QUIET = 1.2, LEAST = 70, AIR = 6;

/**
 * Where the photo of this drive should start, and which curve it's about: far enough back that a person could
 * still brake in time. The icier or faster, the farther back. On the made-up road there's always room for your
 * guess too, in metres before the curve.
 */
export function standAt({ whole, real }: Pick<Place, 'whole' | 'real'>, setup: Setup, guess = 0): Place {
  if (real) return { whole, real, ...onRoad(whole, setup) };
  return { whole, road: whole, from: Math.max(0, whole.curve.start - Math.max(LEAST, guess + AIR, personBrakes({ road: whole, setup }) + QUIET * setup.speed)) };
}

/** On a real road an earlier curve may get the car first. If a longer run-up would do that, it starts closer in after all. */
function onRoad(road: Road, setup: Setup): { road: Road; from: number } {
  const found = findCrash(road, setup), off = leaves(found.road, setup, found.from);
  const need = personBrakes({ road: found.road, setup }) / setup.speed + QUIET, perfect = (found.road.curve.start - found.from) / setup.speed;
  if (off === null || need <= perfect) return found;
  const from = runUp(found.road, setup, 2.5 + need - perfect), there = leaves(found.road, setup, from);
  return there !== null && Math.abs(there - off) < 6 ? { road: found.road, from } : found;
}

export const madeUp = (radius: number, setup: Setup, guess = 0): Place => standAt({ whole: bend(radius) }, setup, guess);
export const realPlace = (curve: RealCurve, setup: Setup): Place => standAt({ whole: toRoad(curve), real: curve }, setup);

/** The road a friend's link is about. Null when it's one we don't have. */
export function sentPlace({ road, speed, grip }: Challenge): Place | null {
  if (typeof road !== 'string') return realPlace(road, { speed, grip });
  if (road.startsWith(STUDIO_ROAD)) return madeUp(Math.max(40, Math.min(200, Number(road.slice(STUDIO_ROAD.length)) || FIRST.radius)), { speed, grip });
  const known = builtInCurve(road);
  return known ? realPlace(known, { speed, grip }) : null;
}

export const sceneOf = ({ road, from }: Place, setup: Setup): Scene => ({ road, from, setup });
