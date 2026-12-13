import type { Setup } from '../../../core/sim';
import type { Place } from './place';
import type { Result } from './turn';

export type Mode = 'opening' | 'guess' | 'reveal' | 'look' | 'wheel' | 'after';
export type StripName = 'speed' | 'grip' | 'radius';

export interface Friend {
  name: string;
  /** Their guess, in metres before the curve. */
  before: number;
}

/** Where someone is in the story. The parts of the story share one of these and change it as things happen. */
export interface Visit {
  mode: Mode;
  place: Place;
  setup: Setup;
  friend: Friend | null;
  /** Your guess in metres before the curve, once you've made one. It stays on its spot when the drive changes. */
  guess: number | null;
  /** Your last drive. */
  drove: Result | null;
  /** The moment the car is being pulled to. The picture follows softly. */
  goal: number;
  /** A finger is cutting through time right now. */
  cutting: boolean;
  /** Someone has found out that time can be cut. */
  cuts: boolean;
  /** Seconds since anyone touched anything. */
  untouched: number;
  /** Goes up with every new road, so work for an old one knows it's too late. */
  count: number;
}
