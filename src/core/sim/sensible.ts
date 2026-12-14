import { engineForce } from './car';
import { CAR, type Machine } from './machine';
import { worstGrip } from './surfaces';
import { centreRoom, gradeAt, nearestIndex, type Track } from './track';
import type { Setup } from './types';
import { G, mphToMps } from './units';

/**
 * What an ordinary, sensible driver does about a curve, as plain formulas. On a dry road people are limited by what
 * feels normal, not by the tyres. On ice the tyres run out long before it feels like anything. README.md names the
 * road-design guides these numbers come from.
 */

/** Seconds between the spot and the foot being on the brake. The time road designers allow for nearly everyone. */
export const NOTICE = 2.5;
/** Slowing that feels normal, m/s²: 10 ft/s², what curve warning signs in the US are placed for. */
const EASY = 3.05;
/** Share of the grip a sensible driver uses to slow down. */
const FIRM = 0.6;
/** Share of the grip a sensible driver uses to turn, on a day that's worse than it looks. */
const LEAN = 0.8;
/** The most sideways push drivers were seen to put up with in a curve, as a share of their weight. */
const MOST_LEAN = 0.35;

/** Sideways push that still feels normal, as a share of your weight, at some speeds in mph: US curve sign practice. */
const COMFORT = [[20, 0.26], [27.5, 0.23], [35, 0.19]] as const;

function comfort(speed: number): number {
  const mph = speed / mphToMps(1);
  for (let i = 1; i < COMFORT.length; i++) {
    const [a, high] = COMFORT[i - 1];
    const [b, low] = COMFORT[i];
    if (mph < b) return high + (low - high) * Math.max(0, (mph - a) / (b - a));
  }
  return COMFORT[COMFORT.length - 1][1];
}

/** The smaller of two limits, rounded off where they meet, so an answer never turns a sharp corner as a knob turns. */
const under = (a: number, b: number, sharpness: number): number =>
  a <= 0 || b <= 0 ? 0 : (a ** -sharpness + b ** -sharpness) ** (-1 / sharpness);

/** Share of the weight left for turning when some of the grip is busy holding the car back on a hill. */
const leftToTurn = (grip: number, hold: number): number => Math.sqrt(Math.max(0, grip * grip - hold * hold));

/** Speed to take the road's curve at, m/s. A sensible driver keeps more grip spare when there's less of it. */
export function curveSpeed(track: Track, setup: Setup): number {
  const { start, end, radius } = track.road.curve;
  if (!Number.isFinite(radius) || radius <= 0) return Infinity;
  const worst = worstGrip(setup.grip, setup.surface);
  const tyres = leftToTurn(LEAN * worst, steepestDown(track, start, end));
  let low = 0;
  let high = Math.sqrt(MOST_LEAN * G * radius);
  for (let i = 0; i < 40; i++) {
    const speed = (low + high) / 2;
    if (speed * speed < under(comfort(speed), tyres, 2) * G * radius) low = speed;
    else high = speed;
  }
  return low;
}

function steepestDown({ road, hilly, grade }: Track, from: number, to: number): number {
  if (!hilly) return 0;
  let most = 0;
  for (let i = nearestIndex(road, from); i <= nearestIndex(road, to); i++) most = Math.max(most, -grade[i]);
  return most;
}

/** What the road before a curve asks for, as speeds squared. */
export interface Approach {
  /** The most each point allows by itself: a sharper bend on the way to the curve counts too. */
  most: Float64Array;
  /** The lowest of those between each point and the curve, which is what someone slowing down aims for. */
  aim: Float64Array;
}

/**
 * Earlier bends only count for the tyres, not for comfort, because the question is about this curve. `lean` is the
 * share of the weight the car may push sideways with in them.
 */
export function approachTo(track: Track, curve: number, lean: number): Approach {
  const { road } = track;
  const push = lean * G;
  const most = new Float64Array(road.n).fill(curve * curve);
  const aim = most.slice();
  const first = nearestIndex(road, road.curve.start);
  for (let i = first - 1; i >= 0; i--) {
    const bend = Math.abs(road.kappa[i]);
    most[i] = bend > 1e-5 ? push / bend : Infinity;
    aim[i] = Math.min(aim[i + 1], most[i]);
  }
  return { most, aim };
}

/** Sideways push to allow for in earlier bends: what a sensible driver uses, and all a late one can hope for. */
export const sensibleLean = (setup: Setup): number => Math.min(MOST_LEAN, LEAN * worstGrip(setup.grip, setup.surface));
export const lateLean = (setup: Setup): number => 0.9 * setup.grip;

/** How hard someone slows the car, m/s², on a slope of `grade`, at a speed squared, where the road bends by `bend` (1 / radius). */
export type Slowing = (grade: number, speed2: number, bend: number) => number;

/** Braking the way people usually brake: what feels normal, or less when the tyres or a hill don't allow it. */
export const easily = (setup: Setup, machine: Machine): Slowing => (grade) =>
  under(EASY, FIRM * (machine.abs * setup.grip * G + G * grade), 4);

/** Stamping on the brake: everything the anti-lock brakes get from the tyres and a bend doesn't need, plus the air and the hill. */
export const hard = (grip: number, machine: Machine): Slowing => (grade, speed2, bend) =>
  machine.abs * grip * G * spare(grip, speed2, bend) + G * grade + machine.air * speed2;

/**
 * Share of the grip someone dares to brake with in a bend. Turning uses up some of it, braking lifts weight off the
 * rear tyres, and nobody balances the two perfectly, so up to half of what's left is kept back.
 */
export function spare(grip: number, speed2: number, bend: number): number {
  const turning = (1.1 * speed2 * bend) / (grip * G);
  return Math.sqrt(Math.max(0.04, 1 - turning * turning)) * (1 - CAUTION * Math.min(1, turning / 0.4));
}
const CAUTION = 0.5;

/**
 * Most gas a sensible driver gives on a road with this grip. More would spin the front wheels or leave them too little
 * to steer with, so on a slippery climb they let the car slow down instead.
 */
export const gentleGas = (grip: number, speed: number): number =>
  (0.45 * grip * G + CAR.coast) / (engineForce(Math.max(speed, 1)) / CAR.mass + CAR.coast);

/** Metres travelled while a stamped pedal goes down. */
export const pedalRoom = (speed: number): number => (speed * CAR.pedalTime) / 2;

/**
 * How far into a bend a car still braking hard gets before it runs out of lane, metres. With the brakes full on it
 * turns very little, so it goes nearly straight until the body reaches the line.
 */
export const straightOn = (track: Track, machine: Machine): number =>
  Math.sqrt(2 * track.road.curve.radius * Math.max(0, centreRoom(track.road.lane, machine)));

/**
 * The last spot, in metres along the road, from which a car at `speed` can slow for everything up to the curve.
 * Below 0 when the road would have to start earlier. Null when it can't, as when a hill pulls harder than the tyres
 * can hold.
 */
export function slowFrom(track: Track, { most }: Approach, speed: number, slow: Slowing): number | null {
  const { road } = track;
  const { ds } = road;
  const wanted = speed * speed;
  const farthest = road.curve.start - TOO_FAR;
  let s = road.curve.start;
  let speed2 = most[nearestIndex(road, s)];
  if (speed2 >= wanted) return s;
  while (s > Math.max(0, farthest)) {
    speed2 = Math.min(speed2, most[nearestIndex(road, s)]);
    const gain = 2 * slow(gradeAt(track, s), speed2, s < road.curve.start - 1 ? Math.abs(road.kappa[nearestIndex(road, s)]) : 0);
    const step = Math.min(ds, s);
    if (speed2 + gain * step >= wanted) return s - (wanted - speed2) / gain;
    speed2 = Math.max(0, speed2 + gain * step);
    s -= step;
  }
  // Then on up a longer straight that isn't on the map.
  const grade = gradeAt(track, 0);
  while (s > farthest) {
    const gain = 2 * slow(grade, speed2, 0);
    if (gain <= 0) return null;
    if (speed2 + gain * ds >= wanted) return s - (wanted - speed2) / gain;
    speed2 += gain * ds;
    s -= ds;
  }
  return null;
}

/** Nobody can judge a spot this far ahead, metres. */
const TOO_FAR = 1500;
