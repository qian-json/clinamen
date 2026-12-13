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
/** Brightness of each lamp, 0 to 1. Anything left out is off. */
export type Lights = Partial<Record<Lamp, number>>;
