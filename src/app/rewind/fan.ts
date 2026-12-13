/** The fan of futures: many drives a person could still try from the moment on screen, and where each one ends. */
import { futures, type CarState, type Drive, type Sim } from '../../core/sim';
import type { Stage } from '../../core/world';
import { makeEmbers } from './embers';
import type { Night } from './night';

export interface Fan {
  /** Show the futures from this moment. Ask as often as you like; it keeps up as well as it can. Resolves once there's nothing left to work out. */
  follow(night: Night, state: CarState, grow?: boolean): Promise<void>;
  /** Show just these drives instead, such as the crash itself. */
  trace(drives: Drive[], grow?: boolean): void;
  fade(to: number): void;
  clear(): void;
  update(dt: number): boolean;
  /** How many of the drives on screen stay in the lane, out of how many. */
  readonly count: { saved: number; of: number };
}

export function makeFan(stage: Stage, sim: Sim, calm: boolean, changed: () => void): Fan {
  const many = stage.detail === 'high' ? 64 : 40;
  const embers = makeEmbers(stage);
  const count = { saved: 0, of: 0 };
  let shown = 0, goal = 0;
  let next: { night: Night; state: CarState; grow: boolean } | null = null;
  let last: { night: Night; t: number } | null = null;
  let working: Promise<void> | null = null;

  async function work(): Promise<void> {
    while (next) {
      const { night, state, grow } = next, { road, setup, answer } = night, ways = answer?.ways ?? [];
      next = null;
      const drives = await sim.futures(road, state, setup, many, ways).catch(() => futures(road, state, setup, many, ways));
      // Another road, or the fan was put away in the meantime.
      if (!drives || last?.night !== night) continue;
      draw(drives, grow);
      count.saved = drives.filter((d) => d.saved).length;
      count.of = drives.length;
      changed();
    }
    working = null;
  }

  function draw(drives: Drive[], grow: boolean): void {
    stage.setFutures(drives, { grow });
    embers.set(drives, grow && !calm);
  }

  return {
    count,
    follow(night, state, grow = false) {
      goal = 1;
      if (!last || last.night !== night || Math.abs(last.t - state.t) > 0.004 || grow) {
        last = { night, t: state.t };
        next = { night, state: { ...state }, grow };
        working ??= work();
        stage.redraw();
      }
      return working ?? Promise.resolve();
    },
    trace(drives, grow = false) {
      last = next = null;
      draw(drives, grow);
      goal = 1;
      stage.redraw();
    },
    fade(to) {
      goal = to;
      stage.redraw();
    },
    clear() {
      last = next = null;
      goal = shown = 0;
      stage.fadeFutures(0);
      embers.fade(0);
      stage.setFutures([]);
    },
    update(dt) {
      const growing = embers.update(dt);
      if (shown === goal) return growing;
      shown += Math.sign(goal - shown) * Math.min(Math.abs(goal - shown), dt * 2.4);
      stage.fadeFutures(shown);
      embers.fade(shown);
      return true;
    },
  };
}
