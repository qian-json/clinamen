/** One story: a car, a road, a speed, and everything the page needs to know about how it goes wrong. */
import {
  brakingDistance, CAR, curveSpeedLimit, driveWith, F, findCrash, ordinaryDriver, startState, STRIDE, VERGE, type CarState, type Drive, type LastChance, type Road, type Setup,
} from '../../core/sim';
import type { RealCurve } from '../../core/road';

export interface Night {
  road: Road;
  setup: Setup;
  drive: Drive;
  /** The real road it came from, or null for the curve the page opens on. */
  place: RealCurve | null;
  /** The last moment shown, once the car is in the snow. Seconds from the start, like the rest. */
  end: number;
  /** It went over the middle line, into the other lane, and whether it got as far as the snow. */
  crossed: boolean;
  snowed: boolean;
  /** Null when the car makes it round. */
  leaves: number | null;
  /** When the driver lifts off the gas. */
  notices: number | null;
  curveAt: number;
  /** Metres before the curve where a real person has to go for the brake. */
  brake: number;
  /** This one arrives a moment later than the rest. */
  answer: LastChance | null;
}

/** How long after leaving the lane the picture is frozen, at the least and at the most. By then it's deep enough in the snow to see there's no way back. */
const SOONEST = 0.98, LATEST = 3;
/** Quiet seconds before the place to brake. */
const CALM = 1.1;
/** A real person: this many seconds from deciding to braking, and this share of the grip on the brake. */
export const REACTS = 1, FIRM = 0.6;

/** Works out the crash. It only takes a few milliseconds, so there's no need to wait for a worker. */
export function tellNight(picked: Road, setup: Setup, place: RealCurve | null): Night {
  const { road, from } = findCrash(picked, setup), { start, end: over } = road.curve;
  const brake = brakeByHand(road, setup);
  const drive = approach(road, setup, from, start - brake - CALM * setup.speed);
  const last = (drive.frames - 1) * drive.dt, leaves = drive.leftLaneAt, curveAt = whenAt(drive, start, last);
  const told = { road, setup, drive, place, leaves, curveAt, brake, answer: null };
  if (leaves === null) return { ...told, end: whenAt(drive, over + 12, last), crossed: false, snowed: false, notices: null };

  const latest = Math.min(last, leaves + LATEST);
  let end = Math.min(latest, leaves + SOONEST);
  while (end < latest && intoSnow(road, momentAt(drive, end)) < DEEP && momentAt(drive, end).u > 0.6) end += drive.dt;
  const stopped = momentAt(drive, end);
  return { ...told, end, crossed: stopped.n > 0, snowed: intoSnow(road, stopped) > 0.15, notices: whenLifted(drive, leaves) };
}

/** The crash, with enough road before it to show the place to brake. Starting farther back can lose the car in an earlier bend, and then the shorter story stands. */
function approach(road: Road, setup: Setup, from: number, wanted: number): Drive {
  const drive = driveWith(road, startState(road, setup, from), setup, ordinaryDriver);
  const { leftLaneAt } = drive;
  if (wanted >= from || leftLaneAt === null) return drive;
  const longer = driveWith(road, startState(road, setup, Math.max(0, wanted)), setup, ordinaryDriver);
  const same = longer.leftLaneAt !== null && Math.abs(momentAt(longer, longer.leftLaneAt).s - momentAt(drive, leftLaneAt).s) < 15;
  return same ? longer : drive;
}

/** Metres of snow under whichever corner of the car is farthest past the edge of the road, and how much of it ends the picture. */
const DEEP = 0.6, NOSE = 2.2;
function intoSnow(road: Road, { psi, s, n }: CarState): number {
  const out = Math.abs(NOSE * Math.sin(psi - spotAt(road, s, 0).psi)) + CAR.width / 2;
  // The other lane is on your left, and the snow comes after it.
  return Math.max(n + out - road.lane * 1.5, -n + out - road.lane / 2) - VERGE.shoulder;
}

/** Where the last chance is, in metres along the road. */
export const chanceAt = ({ drive, answer }: Night) => momentAt(drive, answer?.t ?? 0).s;

/**
 * Where a real person has to brake, by the sum anyone can redo: the road that goes by while they react, then
 * firm braking down to what the curve can hold. The search finds a shorter one, but only with perfect steering.
 */
function brakeByHand({ curve }: Road, { speed, grip }: Setup): number {
  return speed * REACTS + brakingDistance(speed, curveSpeedLimit(curve.radius, grip), FIRM * grip);
}

/** That place in metres along the road, and when the car went by it. */
export const brakeAt = ({ road, brake }: Night) => road.curve.start - brake;
export const brakeTime = (night: Night) => whenAt(night.drive, brakeAt(night), night.end);

/** True when that place is farther back than this drive begins. */
export const brakesSooner = (night: Night) => brakeAt(night) < momentAt(night.drive, 0).s - 1;

/** The drive up to a moment, as if it had ended there. */
export function upTo(drive: Drive, t: number): Drive {
  const frames = Math.max(2, Math.min(drive.frames, Math.round(t / drive.dt) + 1));
  return { ...drive, frames, data: drive.data.subarray(0, frames * STRIDE) };
}

/** The moment the car passes a place on the road. */
export function whenAt(drive: Drive, s: number, latest: number): number {
  let low = 0, high = Math.round(latest / drive.dt);
  while (low < high) {
    const middle = (low + high) >> 1;
    if (drive.data[middle * STRIDE + F.s] < s) low = middle + 1;
    else high = middle;
  }
  return low * drive.dt;
}

function whenLifted(drive: Drive, leaves: number): number | null {
  const end = Math.min(drive.frames, Math.round((leaves + 1) / drive.dt));
  for (let i = Math.round((leaves - 3) / drive.dt); i < end; i++) {
    if (i > 0 && drive.data[i * STRIDE + F.gas] < 0.004) return i * drive.dt;
  }
  return null;
}

/** The car at any moment, between the stored frames too, so slow scrolling glides. */
export function momentAt({ data, dt, frames }: Drive, t: number): CarState {
  const at = Math.max(0, Math.min(frames - 1, t / dt));
  const i = Math.min(frames - 2, Math.floor(at)), f = at - i;
  const read = (k: number) => {
    const a = data[i * STRIDE + k];
    return a + (data[(i + 1) * STRIDE + k] - a) * f;
  };
  return {
    t: at * dt, x: read(F.x), y: read(F.y), psi: read(F.psi), u: read(F.u), v: read(F.v), r: read(F.r),
    steer: read(F.steer), brake: read(F.brake), gas: read(F.gas), s: read(F.s), n: read(F.n),
  };
}

/** Where a spot on the road is in the world, for a distance along it and a step to the left. */
export function spotAt(road: Road, s: number, n: number): { x: number; y: number; psi: number } {
  const at = Math.max(0, Math.min(road.n - 1.001, s / road.ds));
  const i = Math.floor(at), f = at - i;
  const psi = road.psi[i] + (road.psi[i + 1] - road.psi[i]) * f;
  const over = s - at * road.ds;
  return {
    x: road.x[i] + (road.x[i + 1] - road.x[i]) * f - Math.sin(psi) * n + Math.cos(psi) * over,
    y: road.y[i] + (road.y[i + 1] - road.y[i]) * f + Math.cos(psi) * n + Math.sin(psi) * over,
    psi,
  };
}
