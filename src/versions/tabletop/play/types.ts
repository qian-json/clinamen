/** The shapes the play and the page share. */
import type { CarState, Drive, LastChance, Road, Setup } from '../../../core/sim';
import type { Shape } from '../model/place';
import type { Course } from './course';
import type { Cause } from './why';

export type Phase =
  /** The crash is playing by itself. */
  | 'watch'
  /** Nobody is touching anything. */
  | 'rest'
  /** The car is in someone's hand. */
  | 'held'
  /** It was let go, and the best way out is playing. */
  | 'going'
  /** It's at the start of the road, waiting for a driver. */
  | 'waiting'
  /** Somebody is driving. */
  | 'driving';

/** How much of the answer is on the table. It comes out in this order. */
export type Stage =
  /** Nothing. It's waiting for a guess. */
  | 'ask'
  /** The flag is in, and the threads run out from it. */
  | 'try'
  /** The car runs back from the crash, and the red comes out from under it. */
  | 'paint'
  /** It stopped at the last chance for a perfect driver, and takes the way out from there. */
  | 'found'
  /** The whole model again, with how the guess went. */
  | 'answer'
  /** Extra road slides in, with the sign for where a person has to start. */
  | 'all';

export interface Guess {
  /** Seconds into the crash, and metres before the curve starts. */
  t: number;
  before: number;
}

/** One drive of their own. */
export interface Run {
  /** 1 for the first on this curve. It's on their flag. */
  number: number;
  drive: Drive;
  cause: Cause;
  /** Where the slowing really began, in metres before the curve, if it did. */
  braked: number | null;
}

export interface Story {
  readonly phase: Phase;
  readonly stage: Stage;
  readonly course: Course;
  readonly road: Road;
  readonly setup: Setup;
  readonly mph: number;
  readonly degrees: number;
  /** The ordinary driver's drive, and the answer for it. The answer is null while it's being worked out. */
  readonly crash: Drive;
  readonly answer: LastChance | null;
  readonly crashes: boolean;
  /** Metres before the curve where a person has to start. */
  readonly person: number;
  readonly guess: Guess | null;
  /** Whether they've seen an answer yet, on any curve. */
  readonly known: boolean;
  /** How far off each guess was, as a share of the time there was between the last chance and leaving the lane. Above zero is too late. */
  readonly misses: readonly number[];
  /** What the latest new curve changed, if they asked for one. */
  readonly dealt: string | null;
  readonly runs: readonly Run[];
  /** The latest slowing that got round, and the latest before that which was too late, in metres before the curve. */
  readonly kept: number | null;
  readonly lost: number | null;
  /** Whether those two are close enough together to say where their own last chance is. */
  readonly sure: boolean;
  /** Metres of road left out before the piece with the sign, or 0. */
  readonly cut: number;
  /** Seconds into the crash where the car is now. */
  readonly now: number;
  /** Where the car is on the model. */
  readonly where: { x: number; y: number };
  /** Where the car was last let go, and whether it got away from there. */
  readonly last: { t: number; saved: boolean } | null;
  /** Metres before the curve for a moment of the crash. Below zero is inside it. */
  before(t: number): number;
  setShape(shape: Shape): void;
  setCourse(course: Course): void;
  setSpeed(mph: number): void;
  setDegrees(degrees: number): void;
  /** Change one thing, hide the answer, and ask again. */
  deal(): void;
  /** Put the car where somebody would take over, or back where it was. */
  wait(on: boolean): void;
  /** Play the crash, or with `jump` go straight to how it ends. */
  watch(jump?: boolean): void;
  grab(x: number, y: number): void;
  pull(x: number, y: number): void;
  /** Hold the car at a moment, for the keyboard. */
  holdAt(t: number): void;
  /** `lost` when the browser took the finger away: before the first guess, the car just goes back. */
  letGo(lost?: boolean): void;
  /** Show the answer without a guess. */
  reveal(): void;
  /** Go straight to the end of the reveal. False when there was nothing to skip. */
  skip(): boolean;
  /** Hand the car over to someone, and take it back with the drives they made. */
  lend(): { road: Road; setup: Setup; state: CarState };
  addRun(run: Omit<Run, 'number'>): void;
  takeBack(): void;
  /** Seconds the car can be held at. */
  range(): [number, number];
  onChange(run: () => void): void;
}
