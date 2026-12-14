import { engineForce } from './car';
import { CAR, type Machine } from './machine';
import { worstGrip } from './surfaces';
import { centreRoom, gradeAt, nearestIndex, type Track } from './track';
import { F, type EarlierBend, type Setup } from './types';
import { G, mphToMps } from './units';

/**
 * What an ordinary, sensible driver does about a curve, as plain formulas. On a dry road people are limited by what
 * feels normal, not by the tyres. On ice the tyres run out long before it feels like anything. README.md names the
 * road-design guides these numbers come from.
 */

/** Seconds between the spot and the foot being on the brake. The time road designers allow for nearly everyone. */
export const NOTICE = 2.5;
/** Seconds of road before the spot that the car must be able to take at the speed it comes with. */
export const CALM = 3.5;
/** Slowing that feels normal, m/s²: 10 ft/s², what curve warning signs in the US are placed for. */
const EASY = 3.05;
/** Share of the grip a sensible driver uses to slow down. */
const FIRM = 0.6;
/** Share of the grip a sensible driver would like to use to turn, on a day that's worse than it looks. */
const LEAN = 0.8;
/** The share of it that still works out, with perfect calm. A sign may round its speed up to here and no further. */
const MOST_GRIP = 0.88;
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
const leftToTurn = (grip: number, down: number): number => Math.sqrt(Math.max(0, grip * grip - down * down));

/** A speed for a bend, m/s: what a sensible driver would like, and what the tyres allow on a bad day. */
export interface BendSpeed {
  like: number;
  most: number;
}

/**
 * A bend's speed the way a sign says it: the nearest of its steps, or the one below when the nearest is more than the
 * tyres allow. Never less than one step. Without steps it's exactly what a sensible driver would like.
 */
export function onSign({ like, most }: BendSpeed, step?: number): number {
  if (!step) return like;
  const nearest = Math.round(like / step) * step;
  return Math.max(step, nearest <= most ? nearest : Math.floor(like / step + 1e-6) * step);
}

/** Speed for the road's curve. A sensible driver keeps some grip spare, and on a dry road far more than some. */
export function curveSpeed(track: Track, setup: Setup): BendSpeed {
  const { start, end, radius } = track.road.curve;
  if (!Number.isFinite(radius) || radius <= 0) return { like: Infinity, most: Infinity };
  const tyres = leftToTurn(worstGrip(setup.grip, setup.surface), steepestDown(track, start, end));
  let low = 0;
  let high = Math.sqrt(MOST_LEAN * G * radius);
  for (let i = 0; i < 40; i++) {
    const speed = (low + high) / 2;
    if (speed * speed < under(comfort(speed), LEAN * tyres, 4) * G * radius) low = speed;
    else high = speed;
  }
  return { like: low, most: Math.sqrt(MOST_GRIP * tyres * G * radius) };
}

function steepestDown({ road, hilly, grade }: Track, from: number, to: number): number {
  if (!hilly) return 0;
  let most = 0;
  for (let i = nearestIndex(road, from); i <= nearestIndex(road, to); i++) most = Math.max(most, -grade[i]);
  return most;
}

/**
 * The most speed squared each point before the curve allows by itself, and our curve's own speed from there on. Earlier
 * bends only count for the tyres, not for comfort, because the question is about this curve. A bend's limit begins
 * `early` seconds before it.
 */
export function limitsBefore(track: Track, setup: Setup, curve: number, care = 1, early = READY): Float64Array {
  const { road, grade } = track;
  const worst = worstGrip(setup.grip, setup.surface);
  const wanted = setup.speed * setup.speed;
  const first = nearestIndex(road, road.curve.start);
  const most = new Float64Array(road.n).fill(curve * curve);
  for (let i = first - 1; i >= 0; i--) {
    const bend = Math.abs(road.kappa[i]);
    // A short steep bit that the tyres can't hold isn't helped by crawling, so some is always left for a bend on the way.
    const tyres = Math.max(worst / 3, leftToTurn(worst, Math.max(0, -grade[i])));
    most[i] = bend > 1e-5 ? (care * care * Math.min(MOST_LEAN, LEAN * tyres) * G) / bend : Infinity;
    if (!setup.step || most[i] >= wanted) continue;
    const sign = onSign({ like: Math.sqrt(most[i]), most: care * Math.sqrt((MOST_GRIP * tyres * G) / bend) }, setup.step);
    most[i] = Math.min(wanted, sign * sign);
  }
  if (early === 0) return most;
  // Slowing is done a moment before a bend begins, not at its first metre.
  const ready = most.slice();
  for (let i = first - 1; i > 0; i--) {
    if (most[i] > FAST * FAST) continue;
    const steps = Math.round((early * Math.sqrt(most[i])) / road.ds);
    for (let k = Math.max(0, i - steps); k < i; k++) if (ready[k] > most[i]) ready[k] = most[i];
  }
  return ready;
}
/** Faster than anyone asks about, m/s. */
const FAST = 50;
/** How long before a bend to be down to its speed, seconds. */
export const READY = 0.5;

/** How hard someone slows the car, m/s², on a slope of `grade`, at a speed squared, where the road bends by `bend` (1 / radius). */
export type Slowing = (grade: number, speed2: number, bend: number) => number;

/** Braking the way people usually brake: what feels normal, or less when the tyres, a hill or a bend don't allow it. */
export const easily = (setup: Setup, machine: Machine): Slowing => (grade, speed2, bend) =>
  under(EASY, FIRM * (machine.abs * setup.grip * G * spare(setup.grip, speed2, bend) + G * grade), 4);

/** Stamping on the brake: everything the anti-lock brakes get from the tyres and a bend doesn't need, plus the air and the hill. */
export const hard = (grip: number, machine: Machine, share = 1): Slowing => (grade, speed2, bend) =>
  share * machine.abs * grip * G * spare(grip, speed2, bend) + G * grade + machine.air * speed2;

/**
 * Share of the grip someone dares to brake with in a bend. Turning uses up some of it, and braking lifts weight off the
 * rear tyres just when they're needed, so a car that turns hard can hardly be braked at all.
 */
export function spare(grip: number, speed2: number, bend: number): number {
  const turning = Math.min(1, (1.1 * speed2 * bend) / (grip * G));
  return Math.max(0.1, Math.sqrt(1 - turning * turning) * (1 - CAUTION * Math.min(1, turning / 0.5)));
}
const CAUTION = 0.8;

/**
 * Pedals for someone who means to slow down or speed up by `change`, m/s², on a slope of `grade`. While braking they
 * keep just enough gas on to take the engine's drag off the front wheels. On ice that drag alone can use up what the
 * wheels need to steer, and many newer cars do this by themselves.
 */
export function pedalsFor(change: number, speed: number, grade: number, machine: Machine): { gas: number; brake: number } {
  const u = Math.max(speed, 1);
  const push = change + G * grade + CAR.rolling * G + machine.air * u * u;
  const engine = engineForce(u) / CAR.mass + CAR.coast;
  return push >= 0
    ? { gas: Math.min(1, (push + CAR.coast) / engine), brake: 0 }
    : { gas: CAR.coast / engine, brake: Math.min(1, -push / CAR.fullBrake) };
}

/** How sharply the car is turning or about to turn, as 1 / radius: the road under it and just ahead, or its own swing. */
export function bendAhead({ road }: Track, c: Float64Array, seconds: number): number {
  const here = Math.abs(road.kappa[nearestIndex(road, c[F.s])]);
  const soon = Math.abs(road.kappa[nearestIndex(road, c[F.s] + seconds * c[F.u])]);
  return Math.max(here, soon, Math.abs(c[F.r]) / Math.max(c[F.u], 3));
}

/**
 * Most gas a sensible driver gives where the road bends by `bend`. Only the front wheels push, and more would leave
 * them too little to steer with. So on a slippery climb they let the car slow down instead.
 */
export function gentleGas(grip: number, speed: number, bend: number): number {
  const u = Math.max(speed, 1);
  const turning = (1.1 * u * u * bend) / (grip * G);
  const push = 0.3 * grip * G * Math.sqrt(Math.max(0.04, 1 - turning * turning));
  return (push + CAR.coast) / (engineForce(u) / CAR.mass + CAR.coast);
}

/** Metres travelled while a stamped pedal goes down. */
export const pedalRoom = (speed: number): number => (speed * CAR.pedalTime) / 2;

/**
 * How far into a bend a car still braking hard gets before it runs out of lane, metres. With the brakes full on it
 * turns very little, so it goes nearly straight until the body reaches the line.
 */
export const straightOn = (track: Track, machine: Machine): number =>
  Math.sqrt(2 * track.road.curve.radius * Math.max(0, centreRoom(track.road.lane, machine)));

/** The last spot to act from, and the point of the bend that decided it, or null when it was our own curve. */
export interface Spot {
  at: number;
  because: number | null;
}

/**
 * The last spot, in metres along the road, from which a car at `speed` can slow for everything up to the curve, with
 * `calm` metres before it that it can take at that speed. Walks back from the curve, speeding up as fast as `slow`
 * would slow down, and never past what a bend allows. Below 0 when the road would have to start earlier. Null when it
 * can't be done within 1.5 km, as when a hill pulls harder than the tyres can hold.
 */
export function slowFrom(track: Track, most: Float64Array, speed: number, slow: Slowing, calm = 0): Spot | null {
  const { road } = track;
  const { ds } = road;
  const wanted = speed * speed;
  const first = nearestIndex(road, road.curve.start);
  const farthest = road.curve.start - TOO_FAR;
  const own = ourBend(track);
  let because: number | null = null;
  let speed2 = most[first];
  let at = road.curve.start;

  for (let i = first; i >= 0 && i * ds > farthest; i--) {
    if (most[i] < speed2) {
      speed2 = most[i];
      because = i < own ? i : null;
    }
    if (speed2 >= wanted) {
      // Fast enough. Is the road before here calm, or does another bend come first?
      const bend = bendWithin(most, i, Math.ceil(calm / ds), wanted);
      if (bend === null) return { at: Math.min(at, road.curve.start), because };
      i = bend + 1;
      speed2 = wanted;
      continue;
    }
    const gain = 2 * slow(gradeAt(track, i * ds), speed2, i < first - 1 ? Math.abs(road.kappa[i]) : 0);
    // Steps are whole, but the spot isn't, so it moves smoothly as a knob turns.
    at = speed2 + gain * ds >= wanted ? i * ds - (wanted - speed2) / gain : (i - 1) * ds;
    speed2 += gain * ds;
    // Even from a standstill at the top, the car would come off this hill too fast.
    if (speed2 <= 0) return null;
  }

  // Then on up a longer straight that isn't on the map. Its hill soon levels out, as in `extendBack`.
  if (speed2 >= wanted) return { at, because };
  for (let s = -ds; s > farthest; s -= ds) {
    const gain = 2 * slow(gradeAt(track, 0) * Math.max(0, Math.min(1, 2 + s / 100)), speed2, 0);
    if (gain <= 0) return null;
    if (speed2 + gain * ds >= wanted) return { at: s - (wanted - speed2) / gain, because };
    speed2 += gain * ds;
  }
  return null;
}

/** Nobody can judge a spot this far ahead, metres. */
const TOO_FAR = 1500;

/** The point where the road starts to bend into our own curve, and the moment before it that belongs to the curve too. */
function ourBend({ road }: Track): number {
  const first = nearestIndex(road, road.curve.start);
  const way = road.curve.left ? 1 : -1;
  let i = first;
  while (i > 0 && road.kappa[i - 1] * way > GENTLE) i--;
  return i - Math.round(EASES_IN / road.ds);
}
/** A bend gentler than this, as 1 / radius, is as good as straight. */
const GENTLE = 1 / 1500;
const EASES_IN = 10;

/** The nearest point in the `steps` before `i` that can't be taken at the speed wanted, or null. */
function bendWithin(most: Float64Array, i: number, steps: number, wanted: number): number | null {
  for (let k = i - 1; k >= Math.max(0, i - steps); k--) if (most[k] < wanted) return k;
  return null;
}

/**
 * The bend behind a limit: the first one from `point` on that allows no more than is allowed there. `bends` are the limits
 * without the moment before. It's everything next to each other that bends the same way and can't be taken at the speed
 * the car comes with. Null when it's our own curve after all.
 */
export function bendBehind(track: Track, bends: Float64Array, point: number, limit: number, speed: number): EarlierBend | null {
  const { road } = track;
  const wanted = speed * speed;
  const first = nearestIndex(road, road.curve.start);
  let at = point;
  while (at < first && bends[at] > limit * 1.0001) at++;
  if (at >= first) return null;
  const left = road.kappa[at] > 0;
  const same = (i: number): boolean => i >= 0 && i < first && bends[i] < wanted && road.kappa[i] > 0 === left;
  let [a, b] = [at, at];
  while (same(a - 1)) a--;
  while (same(b + 1)) b++;
  let least = wanted;
  for (let i = a; i <= b; i++) least = Math.min(least, bends[i]);
  return { start: a * road.ds, end: b * road.ds, left, speed: Math.sqrt(least) };
}
