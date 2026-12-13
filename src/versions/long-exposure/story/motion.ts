/** Moves numbers and the camera from where they are to where they should be. */
import { copyView, mixViews, type View } from '../picture/eye';

export interface Motion<T extends object> {
  /** Glides some numbers to new values. One that was already moving carries on from where it is. */
  to(goal: Partial<T>, seconds: number, wait?: number): Promise<void>;
  /** Glides the camera to a view, which may itself still change on the way. */
  eye(goal: () => View, seconds: number): Promise<void>;
  wait(seconds: number): Promise<void>;
  /** Drops everything that's under way. */
  stop(): void;
  /** Leaves these numbers where they are. */
  hold(...keys: (keyof T)[]): void;
  /** True while the camera is on its way. */
  readonly travelling: boolean;
  update(dt: number): boolean;
}

interface Move {
  from: number;
  to: number;
  passed: number;
  seconds: number;
}

const ease = (x: number): number => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

export function makeMotion<T extends object>(numbers: T, view: View, calm: () => boolean, wake: () => void): Motion<T> {
  const now = numbers as Record<keyof T, number>;
  const moves = new Map<keyof T, Move>();
  let waits: { left: number; done(): void }[] = [];
  let trip: { from: View; to: () => View; passed: number; seconds: number; done(): void } | null = null;

  const wait = (seconds: number): Promise<void> => new Promise((done) => {
    waits.push({ left: seconds, done });
    wake();
  });

  return {
    get travelling() { return trip !== null; },
    wait,
    to(goal, seconds, late = 0) {
      const time = calm() ? Math.min(0.25, seconds) : seconds, hold = calm() ? 0 : late;
      for (const key of Object.keys(goal) as (keyof T)[]) moves.set(key, { from: now[key], to: goal[key] as number, passed: -hold, seconds: Math.max(0.001, time) });
      return wait(time + hold);
    },
    eye(goal, seconds) {
      trip?.done();
      return new Promise((done) => {
        trip = { from: copyView(view), to: goal, passed: 0, seconds: calm() ? 0.001 : Math.max(0.001, seconds), done };
        wake();
      });
    },
    stop() {
      moves.clear();
      trip?.done();
      trip = null;
    },
    hold(...keys) {
      for (const key of keys) moves.delete(key);
    },
    update(dt) {
      for (const [key, move] of moves) {
        if (move.passed < 0) move.from = now[key];
        move.passed += dt;
        if (move.passed < 0) continue;
        now[key] = move.from + (move.to - move.from) * ease(Math.min(1, move.passed / move.seconds));
        if (move.passed >= move.seconds) moves.delete(key);
      }
      if (trip) {
        trip.passed += dt;
        const x = Math.min(1, trip.passed / trip.seconds);
        mixViews(trip.from, trip.to(), ease(x), view);
        if (x === 1) {
          const { done } = trip;
          trip = null;
          done();
        }
      }
      for (const one of waits) one.left -= dt;
      const over = waits.filter((one) => one.left <= 0);
      waits = waits.filter((one) => one.left > 0);
      for (const one of over) one.done();
      return moves.size > 0 || trip !== null || waits.length > 0;
    },
  };
}
