/** The red on the lane, on its way to where it should be. All three are metres from the start of the curve. */
export interface Red {
  /** No way out was found from here on, proven from here on, and where the car leaves its lane. */
  from: number;
  proven: number;
  to: number;
}

export interface Paint {
  /** Aim for this. It eases over while something is being changed. */
  aim(red: Red): void;
  /** Run back from the crash to the answer, in this many seconds. */
  run(seconds: number): void;
  /** Wipe it all off at once. */
  clear(): void;
  step(seconds: number): boolean;
  readonly shown: Red;
  readonly running: boolean;
}

/** Off the end of any road we have. */
const NONE = 1e3;
const KEYS = ['from', 'proven', 'to'] as const;

export function makePaint(): Paint {
  const goal: Red = { from: NONE, proven: NONE, to: NONE };
  const shown = { ...goal };
  let left = 0;
  let long = 1;

  return {
    shown,
    get running() {
      return left > 0;
    },
    aim(red) {
      Object.assign(goal, red);
      // From clean, start at the crash and not from far away.
      if (shown.to === NONE) shown.from = shown.proven = shown.to = red.to;
    },
    run(seconds) {
      shown.from = shown.proven = shown.to = goal.to;
      left = long = seconds;
    },
    clear: () => void (Object.assign(goal, { from: NONE, proven: NONE, to: NONE }), Object.assign(shown, goal), (left = 0)),
    step(seconds) {
      if (left > 0) {
        left = Math.max(0, left - seconds);
        const t = 1 - left / long;
        const k = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
        const front = goal.to + (goal.from - goal.to) * k;
        shown.from = front;
        // The proof stays a little behind the stripes, and stops where it has to.
        shown.proven = Math.max(goal.proven, Math.min(goal.to, front + Math.min(4, goal.to - front)));
        return true;
      }
      let moved = false;
      for (const key of KEYS) {
        const gap = goal[key] - shown[key];
        if (gap === 0) continue;
        const move = gap * (1 - Math.exp(-seconds * 7)) + Math.sign(gap) * seconds * 3;
        shown[key] = Math.abs(move) >= Math.abs(gap) ? goal[key] : shown[key] + move;
        moved = true;
      }
      return moved;
    },
  };
}
