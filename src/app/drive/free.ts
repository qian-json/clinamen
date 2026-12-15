/**
 * What free drive knows about the road ahead: for every curve on it, where to start slowing down, at the speed that was
 * chosen, on today's road and tires. It asks about one curve at a time, the nearest first, and only ever about a few ahead.
 */
import type { OwnCar } from '../../core/cars';
import { paceFor, type Setup, type Sim, type SlowDown, type SurfaceId, type TyreId } from '../../core/sim';
import { plateFor } from '../table/words';
import { questionOf, settleRoad, type Course } from './course';
import type { FreeCurve, FreeRoad } from './freeRoad';
import type { Mark } from './place';

/** How many curves ahead have their sign up, and how far ahead to look for them, in metres. */
const AHEAD = 3, LOOKS = 1500;
/** A curve stays marked until the car is this far past where it begins, in metres. */
const BEHIND = 20;

interface Answer {
  slow: SlowDown;
  /** The speed it asks for, on the long road. Infinity where it asks for nothing. */
  most(s: number): number;
}

export interface Free {
  /** The way they're going now. */
  readonly road: FreeRoad;
  /** The long road with today's question, for the stage and everything on it. Nothing is asked about it as a whole. */
  readonly course: Course;
  /** Today's road and tires on it, for the car. */
  readonly setup: Setup;
  /** The signs for the car at `s`, when they've changed since the last time. Null when they haven't. Only curves before `built` metres, where there's ground to stand on. */
  marks(s: number, again?: boolean, built?: number): Mark[] | null;
  /** The most anyone should be doing here, m/s, by the curve ahead. */
  most(s: number): number;
  /** The same, and through the curve too: faster than this, leaving the road was the speed's doing. */
  fine(s: number): number;
  /** The long road with the curve nearest to `s` as its curve, for working out a crash there. */
  crashAt(s: number): Course;
  /** The same road the other way. False on a one-way road. */
  turn(): boolean;
  /** Another of the five roads. The answers are asked again. */
  surface(next: SurfaceId): void;
  dispose(): void;
}

export interface Choice {
  speed: number;
  car: OwnCar;
  tyres: TyreId;
}

export function createFree(first: FreeRoad, choice: Choice, surface: SurfaceId, sim: Sim): Free {
  let road = first;
  let day = surface, answers = new Map<FreeCurve, Answer | null>(), asking: FreeCurve | null = null, shown = '';
  let ahead: FreeCurve[] = [];
  let gone = false;
  const setupFor = (curve: FreeCurve, on: SurfaceId) => questionOf(curve.real, choice, on).setup;
  // The long road's own question: the chosen speed and today's grip. Its curve is the one they came from.
  const courseFor = (on: SurfaceId): Course => ({
    road: road.road, setup: questionOf(road.real, choice, on).setup, slow: { kind: 'fine', speed: choice.speed, start: null, tooLate: null }, from: 0, begins: 0, most: () => Infinity,
  });
  let course = courseFor(day);

  /** Asks about the nearest curve ahead that has no answer yet, then the next. */
  async function ask(): Promise<void> {
    if (asking || gone) return;
    const next = ahead.find((curve) => !answers.has(curve));
    if (!next) return;
    asking = next;
    const on = day, setup = setupFor(next, on);
    const own = await settleRoad(next.real);
    const slow = await sim.slowDown(own, setup).catch(() => null);
    asking = null;
    if (gone || on !== day) return void ask();
    if (!slow) answers.set(next, null);
    else {
      const pace = slow.kind === 'slow' ? paceFor(own, setup, slow) : null, shift = next.start - own.curve.start;
      answers.set(next, { slow, most: (s) => (pace ? pace(s - shift) : Infinity) });
    }
    shown = '';
    void ask();
  }

  const free: Free = {
    get road() {
      return road;
    },
    get course() {
      return course;
    },
    get setup() {
      return course.setup;
    },
    marks(s, again = false, built = Infinity) {
      if (again) shown = '';
      ahead = road.curves.filter((curve) => curve.start > s - BEHIND && curve.start < s + LOOKS);
      void ask();
      const list: Mark[] = [];
      for (const curve of ahead) {
        const answer = answers.get(curve);
        if (!answer || answer.slow.kind !== 'slow' || list.length >= AHEAD || curve.end > built) continue;
        const { slow } = answer, { speed, left } = plateFor(slow, curve.left);
        list.push({ start: curve.onLong(slow.start), late: curve.onLong(slow.tooLate), to: curve.start, speed, left });
      }
      const key = list.map((mark) => `${mark.start.toFixed(0)}/${mark.speed}`).join();
      if (key === shown) return null;
      shown = key;
      return list;
    },
    most(s) {
      let most = Infinity;
      for (const curve of ahead) {
        const answer = answers.get(curve);
        if (answer?.slow.kind === 'slow' && s > curve.onLong(answer.slow.start) && s < curve.start) most = Math.min(most, answer.most(s));
      }
      return most;
    },
    fine(s) {
      let most = Infinity;
      // Every curve with an answer, because the one they're in is no longer ahead.
      for (const [curve, answer] of answers) {
        if (answer?.slow.kind === 'slow' && s > curve.onLong(answer.slow.start) && s < curve.end + 10) most = Math.min(most, answer.most(Math.min(s, curve.end)));
      }
      return most;
    },
    crashAt(s) {
      const near = [...road.curves].sort((a, b) => Math.abs((a.start + a.end) / 2 - s) - Math.abs((b.start + b.end) / 2 - s))[0];
      if (!near) return course;
      const answer = answers.get(near);
      return {
        ...course,
        road: { ...road.road, curve: { start: near.start, end: near.end, radius: near.radius, left: near.left } },
        setup: setupFor(near, day),
        most: answer?.most ?? (() => Infinity),
      };
    },
    turn() {
      if (!road.back) return false;
      const { road: way, real, curves } = road;
      road = { ...road, ...road.back, back: { road: way, real, curves } };
      answers = new Map();
      ahead = [];
      course = courseFor(day);
      shown = '';
      return true;
    },
    surface(next) {
      day = next;
      answers = new Map();
      course = courseFor(day);
      shown = '';
      void ask();
    },
    dispose() {
      gone = true;
    },
  };
  return free;
}
