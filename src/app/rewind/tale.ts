/** What every act shares: the night being told, what it runs on, and how one act hands over to the next. */
import type { Sim } from '../../core/sim';
import type { RealCurve } from '../../core/road';
import type { Shot } from '../../core/world';
import type { Frame } from './camera';
import type { Clock } from './clock';
import type { Friend } from './copy';
import type { Dials } from './dials';
import type { Edges } from './edges';
import type { Fan } from './fan';
import type { Gauge } from './gauge';
import type { Hands } from './hands';
import type { LaneLine } from './line';
import type { Marks } from './marks';
import type { Night } from './night';
import type { Page, Words } from './page';
import type { FilmSet } from './set';
import type { Wheel } from './wheel';

/**
 * film: scrolling undoes the crash. rise: the camera goes up and the crash runs once more. guess: the car is
 * dragged back along the road. sweep: the answer plays. free: looking around. drive: their hands are on the
 * wheel. after: a drive has ended. watch: a drive plays by itself. tune: the sliders. travel, pace: a new road.
 */
export type Act = 'film' | 'rise' | 'guess' | 'sweep' | 'free' | 'drive' | 'after' | 'watch' | 'tune' | 'travel' | 'pace';

export interface Kit {
  set: FilmSet;
  sim: Sim;
  clock: Clock;
  page: Page;
  line: LaneLine;
  fan: Fan;
  marks: Marks;
  edges: Edges;
  wheel: Wheel;
  gauge: Gauge;
  dials: Dials;
  frame: Frame;
  /** They asked for less motion. */
  calm: boolean;
  /** Filled in right after the story is made, because the hands need the story too. */
  hands: Hands;
  openRoads(): void;
  openKeep(): void;
}

/** The way into each act. */
export interface Ways {
  /** The rewind, from the last picture of the crash. */
  film(words: Words): void;
  ask(): void;
  /** Time back in their hands, with the answer on the road and these words beside it. */
  look(words: Words): void;
  wheel(t: number): Promise<void>;
  tune(): void;
  visit(place: RealCurve): Promise<void>;
}

export interface Tale extends Kit {
  readonly act: Act;
  night: Night;
  friend: Friend | null;
  /** Where they planted their sign. */
  guess: { t: number; s: number } | null;
  losses: number;
  readonly go: Ways;
  /** Start an act. What it gives back says whether another one has begun since, for anything slow to check before it goes on. */
  enter(act: Act): () => boolean;
  /** Moves the camera, or just puts it there for people who asked for less motion. */
  glide(shot: Shot, seconds: number): void;
  cut(shot: Shot): void;
  /** Looks for a night's last chance in the background. */
  lookFor(night: Night): void;
  /** The answer is in. */
  answered(): Promise<unknown>;
  /** Show this very moment, even if the clock hasn't moved. */
  refresh(): void;
}

export const wait = (seconds: number) => new Promise<void>((done) => setTimeout(done, seconds * 1000));
