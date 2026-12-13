import {
  curveSpeedLimit, driveWith, F, feetToMetres, findCrash, metresToFeet, mphToMps, ordinaryDriver, run, startState, stateAt, STRIDE,
  type CarState, type Drive, type LastChance, type Road, type Setup, type Sim,
} from '../../../core/sim';
import { yourHands, type Controls } from './hands';

/**
 * One question: this road, at this speed, on this ice. Its numbers always come from the same drive, the one
 * where an ordinary driver keeps their speed, whatever the player did with the wheel meanwhile.
 */
export interface Case {
  setup: Setup;
  /** The road, about the curve that really throws the car off. */
  road: Road;
  /** Where the drive starts, in metres along the road. */
  from: number;
  drive: Drive;
  /** False when the car gets around without braking. */
  slides: boolean;
}

/** Spots along the road, in metres. */
export interface Answer {
  of: Case;
  /** Last way out the search found, with perfect hands, and where even an ideal car is done. */
  last: number | null;
  hopeless: number | null;
  /** The last spot where holding the brake and nothing else is enough, and that drive. */
  brakes: { s: number; drive: Drive } | null;
  /** The way out the search found, from `last` on. */
  way: Drive | null;
  tried: number;
  /** False for the quick answers that come while a dial turns. */
  exact: boolean;
}

/** Quiet seconds before the curve. */
const LEAD = 13;

export function openCase(whole: Road, setup: Setup): Case {
  const crash = findCrash(whole, setup);
  return about(crash.road, setup, Math.max(0, Math.min(crash.from, crash.road.curve.start - LEAD * setup.speed)));
}

/** The same curve and the same start at another setting. */
export function about(road: Road, setup: Setup, from: number): Case {
  const mine = { ...setup }, drive = driveWith(road, startState(road, mine, from), mine, ordinaryDriver);
  return { setup: mine, road, from, drive, slides: drive.leftLaneAt !== null };
}

export const sameSetup = (a: Setup, b: Setup): boolean => a.speed === b.speed && a.grip === b.grip;
const sAt = (drive: Drive, t: number) => stateAt(drive, t / drive.dt).s;

export async function solve(sim: Sim, it: Case, exact: boolean): Promise<Answer | null> {
  if (!it.slides) return { of: it, last: null, hopeless: null, brakes: null, way: null, tried: 0, exact };
  const found: LastChance | null = await (exact ? sim.lastChance : sim.roughChance)(it.road, it.drive, it.setup);
  if (!found) return null;
  return {
    of: it, exact, way: found.way, tried: found.tried,
    last: found.t === null ? null : sAt(it.drive, found.t),
    hopeless: found.hopelessFrom === null ? null : sAt(it.drive, found.hopelessFrom),
    brakes: exact && found.t !== null ? lastBrake(it, found.t) : null,
  };
}

/** The speed the car takes a curve at by itself, well inside what the ice allows, m/s. */
export const easySpeed = (road: Road, { speed, grip }: Setup): number => Math.min(speed, 0.8 * curveSpeedLimit(Math.min(400, road.curve.radius * 2), grip), 0.85 * curveSpeedLimit(road.curve.radius, grip));

/** Drives on from one moment with nobody steering and the help every player gets. `foot` says how hard they brake. */
function handsOff(road: Road, setup: Setup, from: CarState, foot: (time: number) => number): Drive {
  const easy = easySpeed(road, setup), controls: Controls = { steer: 0, brake: 0, gas: 0, taken: true, cruise: null }, hands = yourHands(road, setup.grip, controls);
  return run(road, from, setup, (c, chi, time, dt, ask) => {
    if (c[F.u] <= easy) controls.cruise ??= easy;
    controls.brake = controls.cruise === null ? foot(time) : 0;
    hands(c, chi, time, dt, ask);
  }, { seconds: 45, afterClear: 3 });
}

/** True once the car is slow enough to get around by itself, whatever the player does next. */
export const homeFree = (road: Road, setup: Setup, now: CarState): boolean =>
  now.u < curveSpeedLimit(road.curve.radius, setup.grip) && handsOff(road, setup, now, () => 0).saved;

/** Which frame of a drive first gets to a place on the road. */
export function frameAt({ data, frames }: Drive, s: number): number {
  for (let k = 0; k < frames; k++) if (data[k * STRIDE + F.s] >= s) return k;
  return frames - 1;
}

/** Halves the gap between a moment where holding the brake works and one where it doesn't. */
function lastBrake({ road, setup, drive }: Case, until: number): Answer['brakes'] {
  const go = (frame: number) => handsOff(road, setup, stateAt(drive, frame), (time) => Math.min(1, time * 6));
  let works = 0, fails = Math.round(until / drive.dt) + 1, best = go(0);
  if (!best.saved) return null;
  while (fails - works > 2) {
    const middle = (works + fails) >> 1, tried = go(middle);
    if (tried.saved) [works, best] = [middle, tried];
    else fails = middle;
  }
  // The sign has a round number on it, so it stands where that number is true, a few feet early.
  const feet = metresToFeet(road.curve.start - stateAt(drive, works).s), step = feet < 100 ? 5 : 10;
  const round = frameAt(drive, road.curve.start - feetToMetres(Math.ceil(feet / step) * step)), there = go(round);
  if (there.saved) [works, best] = [round, there];
  return { s: stateAt(drive, works).s, drive: best };
}

/** The setting nearest to this one where the car slides and there was still a last chance to find, or null. */
export function nearestSlide(whole: Road, setup: Setup): Setup | null {
  const slides = (next: Setup) => openCase(whole, next).slides;
  for (let grip = Math.min(setup.grip, 0.16); grip >= 0.07; grip -= 0.01) if (slides({ ...setup, grip })) return { ...setup, grip };
  for (let speed = setup.speed; speed < 26.8; speed += 0.9) if (slides({ speed, grip: 0.12 })) return { speed, grip: 0.12 };
  return null;
}

/** A road opens at least this much too fast for its curve, in m/s, so it really throws the car off. */
const CLEARLY = mphToMps(2.5);

/** A speed close to the usual one where this road slides and slowing down in time is still possible, so there's something to find. */
export function goodStart(whole: Road, usual: number, grip: number): number {
  for (let k = 0; k <= 30; k++) {
    const speed = usual + (k % 2 ? 1 : -1) * mphToMps(Math.ceil(k / 2));
    if (speed < mphToMps(20) || speed > mphToMps(55)) continue;
    const it = openCase(whole, { speed, grip });
    if (it.slides && speed > curveSpeedLimit(it.road.curve.radius, grip) + CLEARLY && handsOff(it.road, it.setup, stateAt(it.drive, 0), (time) => Math.min(1, time * 6)).saved) return speed;
  }
  return usual;
}
