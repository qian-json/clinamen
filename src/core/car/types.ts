import type { LAMPS } from './swatches';

/**
 * Where the car is and what it is doing. Any CarState from the simulation fits. Angles in radians,
 * speeds in m/s, x east and y north.
 */
export interface Pose {
  x: number;
  y: number;
  psi: number;
  /** Height of the ground under the car. */
  height?: number;
  steer?: number;
  /** Time and forward speed turn the wheels, backwards too when time runs backwards. */
  t?: number;
  u?: number;
  r?: number;
  brake?: number;
  gas?: number;
  /** Acceleration in the car's own frame leans the body. Estimated from the rest when missing. */
  ax?: number;
  ay?: number;
  /** The wheels have stopped turning and slide, as they do when braking hard on ice. */
  locked?: boolean;
  /** Set these to take over: wheel angle, and body lean and dive. */
  spin?: number;
  roll?: number;
  pitch?: number;
}

export type Lamp = (typeof LAMPS)[number];
/** A soft glow in front of a lamp. */
export interface Halo {
  lamp: Lamp;
  /** Forward, up, and out to the right. */
  at: [number, number, number];
  /** 1 faces forward, -1 back. */
  way: 1 | -1;
  /** Metres across. */
  size: number;
}

/** Sizes of one car, in metres, in its own frame: x forward, origin on the ground under the centre of mass. */
export interface Measures {
  /** Where the car ends, front and back. */
  nose: number;
  tail: number;
  /** Without the mirrors. */
  width: number;
  tall: number;
  axles: [front: number, rear: number];
  /** Half the distance between left and right wheels. */
  track: number;
  /** Radius of the tyres, and of the openings they sit in with the trim around them. */
  tyre: number;
  arch: number;
  halos: Halo[];
}

/** Brightness of each lamp, 0 to 1. Anything left out is off. */
export type Lights = Partial<Record<Lamp, number>>;
