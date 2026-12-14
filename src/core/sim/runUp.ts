import { startState } from './drive';
import { driveWith, ordinaryDriver } from './driver';
import { brakingDistance, curveSpeedLimit } from './formulas';
import { findCurves } from './road';
import { nearestIndex, trackOf } from './track';
import { F, STRIDE, type Drive, type Road, type Setup } from './types';
import { G } from './units';

/**
 * A good place to start a drive on a long road: far enough back that the car could still slow down for the
 * curve we care about, plus a few quiet seconds, and no farther. If that spot is in a bend, it moves back
 * to where the road is straighter. Metres along the road, for `startState`.
 */
export function runUp(road: Road, setup: Setup, quietSeconds = 2.5): number {
  const { speed, grip } = setup;
  const braking = brakingDistance(speed, curveSpeedLimit(road.curve.radius, grip), Math.max(0.3 * grip, grip - steepestDown(road)));
  const wanted = Math.max(0, road.curve.start - braking - quietSeconds * speed);
  // Half the grip is plenty to spare for an ordinary driver.
  const gentle = (0.5 * grip * G) / (speed * speed);
  let best = wanted;
  let gentlest = Infinity;
  for (let s = wanted; s >= 0; s -= road.ds) {
    const bend = sharpest(road, s, s + speed);
    if (bend < gentle) return s;
    if (bend < gentlest) {
      gentlest = bend;
      best = s;
    }
  }
  return best;
}

/** Steepest way down on the stretch before the curve, as a share of the weight it takes to hold back. 0 on a flat road. */
function steepestDown(road: Road): number {
  const { hilly, grade } = trackOf(road);
  if (!hilly) return 0;
  let most = 0;
  for (let s = Math.max(0, road.curve.start - 300); s < road.curve.start; s += 10) most = Math.max(most, -grade[nearestIndex(road, s)]);
  return most;
}

/** Hardest bend between two spots on a road, as 1 / radius. */
function sharpest(road: Road, from: number, to: number): number {
  let most = 0;
  for (let i = Math.round(from / road.ds); i <= to / road.ds && i < road.n; i++) most = Math.max(most, Math.abs(road.kappa[i]));
  return most;
}

/** Most times to move the story to another curve. Two is already rare. */
const MOVES = 4;

/**
 * Set up the crash for a real road, where the curve someone picked may not be the one that gets them. At
 * this speed an ordinary driver might never reach it, because an earlier bend throws them off first. Gives
 * back the road with `curve` set to the one the car really leaves in, and where to start. The road is the
 * same object as before when its own curve is the one, or when nobody crashes.
 */
export function findCrash(road: Road, setup: Setup): { road: Road; from: number } {
  let about = road;
  let from = runUp(about, setup);
  for (let i = 0; i < MOVES; i++) {
    const drive = driveWith(about, startState(about, setup, from), setup, ordinaryDriver);
    const next = aboutCurveLost(road, about, drive);
    if (next === about) break;
    about = next;
    // The last move keeps the start, so the curve named is always one this drive was lost in.
    if (i < MOVES - 1) from = runUp(about, setup);
  }
  return { road: about, from };
}

/** The road, about whichever curve this drive left the lane in. */
function aboutCurveLost(road: Road, about: Road, drive: Drive): Road {
  if (drive.leftLaneAt === null) return about;
  const frame = Math.min(drive.frames - 1, Math.round(drive.leftLaneAt / drive.dt));
  const s = drive.data[frame * STRIDE + F.s];
  // Gentle bends count too: at 60 mph on ice, even a 900 m one is too much.
  const lost = [...findCurves(road), ...findCurves(road, 1000, 4)]
    .filter((curve) => curve.start <= s)
    .reduce<Road['curve'] | null>((last, curve) => (last && last.start >= curve.start ? last : curve), null);
  if (!lost || overlap(lost, about.curve)) return about;
  if (overlap(lost, road.curve)) return road;
  return withCurve(road, lost);
}

const overlap = (a: Road['curve'], b: Road['curve']): boolean => a.start < b.end && b.start < a.end;

/** Kept, so the same curve gives the same road object and a worker isn't sent it again on every slider move. */
const versions = new WeakMap<Road, Map<number, Road>>();

function withCurve(road: Road, { start, end, radius, left }: Road['curve']): Road {
  let known = versions.get(road);
  if (!known) versions.set(road, (known = new Map()));
  let version = known.get(start);
  if (!version) known.set(start, (version = { ...road, curve: { start, end, radius, left } }));
  return version;
}
