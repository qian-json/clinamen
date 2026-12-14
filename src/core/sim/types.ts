/**
 * Shared shapes for the whole project.
 *
 * World axes: x points east and y points north, in metres. Angles are radians, counter-clockwise.
 * On screen that becomes three.js (x, height, -y). The car model points along its own +x, and its
 * origin sits on the ground under the centre of mass.
 */
import type { SurfaceId } from './surfaces';

/** A road as evenly spaced points along the middle of the lane you drive in. */
export interface Road {
  /** Metres between points. */
  ds: number;
  /** Number of points. */
  n: number;
  x: Float64Array;
  y: Float64Array;
  /** Direction of travel at each point. */
  psi: Float64Array;
  /** Curvature (1 / radius). Positive bends left. */
  kappa: Float64Array;
  /** Height above the start. All zero when unknown. */
  z: Float64Array;
  /** Width of the lane, in metres. */
  lane: number;
  /** Distance along the road where the curve we care about starts and ends. */
  curve: { start: number; end: number; radius: number; left: boolean };
  name?: string;
}

/** Everything about one car at one moment. */
export interface CarState {
  t: number;
  x: number;
  y: number;
  psi: number;
  /** Forward and sideways speed in the car's own frame, m/s. */
  u: number;
  v: number;
  /** Yaw rate, rad/s. */
  r: number;
  /** Front wheel angle, radians. */
  steer: number;
  /** Pedals, 0 to 1. */
  brake: number;
  gas: number;
  /** Distance along the road and sideways offset from the lane centre (left is positive). */
  s: number;
  n: number;
}

/** A recorded drive. Frames are packed one after another, STRIDE numbers each. */
export interface Drive {
  dt: number;
  frames: number;
  data: Float32Array;
  /** When the car first left its lane, in seconds from this drive's own first frame, or null if it never did. */
  leftLaneAt: number | null;
  /** True when the car stayed in its lane to the end. */
  saved: boolean;
}

/** Order of the numbers in one frame of Drive.data. */
export const F = { x: 0, y: 1, psi: 2, u: 3, v: 4, r: 5, steer: 6, brake: 7, gas: 8, s: 9, n: 10, ax: 11, ay: 12 } as const;
export const STRIDE = 13;

/** One particular car. Metres and kilograms. */
export interface CarSpec {
  length: number;
  width: number;
  /** Ground to roof. */
  tall: number;
  wheelbase: number;
  mass: number;
  /** Share of its weight on the front wheels when it stands still, 0 to 1. */
  frontShare: number;
  /** Height of the centre of mass. */
  height: number;
}

/** The sliders. */
export interface Setup {
  /** Speed at the start, m/s. */
  speed: number;
  /** Tyre grip, about 0.08 (wet ice) to 0.9 (dry road). */
  grip: number;
  /** The car. The usual wagon when left out. */
  car?: CarSpec;
  /** What the road is made of, for the things grip alone doesn't say. Paved and firm when left out. */
  surface?: SurfaceId;
  /**
   * Speeds on a sign come in steps of this, m/s: `mphToMps(5)` or `kmhToMps(10)`. It's the nearest step that still works
   * out on a bad day, and the whole answer is worked out for that speed. Exact speeds when left out.
   */
  step?: number;
}

/**
 * What becomes of someone who never slows down on purpose: `round` the curve and in their lane all the way, round it but
 * `wide`, with a wheel over the line, or a `crash`, with half the car out of the lane or sliding sideways.
 */
export type Ending = 'round' | 'wide' | 'crash';

/** A bend on the way to the curve that has to be slowed for first. */
export interface EarlierBend {
  /** The part of it that the chosen speed is too fast for, in metres along the road. */
  start: number;
  end: number;
  left: boolean;
  /** What to be down to when it begins, m/s. */
  speed: number;
}

/**
 * Where to slow down for the road's curve, in metres along the road. `start` is where an ordinary driver should begin to
 * ease off, `speed` is what to be down to when the curve begins, m/s, and `tooLate` is the last spot from which that
 * driver still makes it. `tooLate` is the curve's own start when they'd stay in their lane without slowing at all.
 *
 * On a winding road an earlier bend can be the reason to start where they do. Then `bend` is that one, and `start` is
 * before it. `speed` is still the speed for our own curve, which can be higher than `bend.speed`, and even the speed
 * they came with, when only the bend is too tight for that.
 *
 * `fine` means this speed is already right for the curve and for the road just before it. `unsure` has a reason:
 * - `tooSlippery`: on a bad day the tyres can't slow the car enough in 1.5 km, as on a steep way down on ice. That's an
 *   answer: there's no speed or spot to suggest here.
 * - `notFound`: something should work, but the simulated car kept leaving its lane in everything we tried.
 */
export type SlowDown =
  | { kind: 'fine'; speed: number; start: null; tooLate: null }
  | {
      kind: 'slow';
      speed: number;
      start: number;
      tooLate: number;
      bend?: EarlierBend;
      /** How much of the usual speed for a bend this road allows, up to 1. `paceFor` and `sensibleDriver` need it. */
      care: number;
    }
  | { kind: 'unsure'; speed: number; start: null; tooLate: null; why: 'tooSlippery' | 'notFound' };

/**
 * One way to handle the road ahead, as a short list of numbers. plan.ts says what they mean. Everything
 * in here is plain data, so it can be sent to a worker or kept for later.
 */
export interface Plan {
  kind: 'line' | 'free';
  numbers: Float64Array;
  stretch: Stretch;
}

/** The piece of road a plan is spread over, fixed at the moment it starts. */
export interface Stretch {
  /** Distance along the road where it starts, and how long it is, in metres. */
  from: number;
  length: number;
  /** Time it covers, for plans that go by the clock. */
  seconds: number;
  /** Sideways offset at the start. */
  n: number;
  /** The hardest this driver will brake, as a share of the grip. */
  firmest: number;
}

/** From when on it's proven that nobody could have kept the car in its lane. Both null when it never left for good. */
export interface Hopeless {
  /** Seconds from the drive's first frame. */
  t: number | null;
  /** Where that was, in metres along the road. */
  s: number | null;
}

/** What the search found about one moment. */
export interface Chance {
  t: number;
  /** A way out was found. `way` is that drive. */
  savable: boolean;
  way: Drive | null;
  /** The plan behind `way`. */
  plan?: Plan;
  /** How many different ways were tried. */
  tried: number;
}

/** The answer for a whole drive. */
export interface LastChance {
  /**
   * Last moment a way out was found, in seconds. Null when there never was one. For a drive that never
   * leaves the lane, this is the end of the drive and `leavesAt` is null.
   */
  t: number | null;
  /** The way out found at that moment. */
  way: Drive | null;
  /**
   * From this moment on, even an ideal car with the same grip could not stay in the lane.
   * The true last chance is somewhere between `t` and here. Null when not worked out.
   */
  hopelessFrom: number | null;
  /** When the curve begins, and when the car leaves the lane. */
  curveAt: number;
  leavesAt: number | null;
  /** Total number of drives simulated to get this. */
  tried: number;
}
