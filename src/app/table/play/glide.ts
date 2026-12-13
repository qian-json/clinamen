/** Lets the car slide from where it was to where it should be, instead of jumping. */
export interface Spot {
  x: number;
  y: number;
  psi: number;
}

export interface Glide {
  /** How far off the car still is. */
  readonly off: Spot;
  /** It's at one spot and belongs at another. Close the gap over the next pictures. */
  from(now: Spot, goal: Spot): void;
  stop(): void;
  /** True while there's still a gap. */
  step(seconds: number): boolean;
}

/** Farther than this is another road altogether. */
const TOO_FAR = 70;

export function makeGlide(): Glide {
  const off: Spot = { x: 0, y: 0, psi: 0 };
  const stop = () => void (off.x = off.y = off.psi = 0);
  return {
    off,
    stop,
    from(now, goal) {
      const turn = now.psi - goal.psi;
      Object.assign(off, { x: now.x - goal.x, y: now.y - goal.y, psi: Math.atan2(Math.sin(turn), Math.cos(turn)) });
      if (Math.hypot(off.x, off.y) > TOO_FAR) stop();
    },
    step(seconds) {
      if (Math.abs(off.x) + Math.abs(off.y) + Math.abs(off.psi) < 0.002) {
        stop();
        return false;
      }
      const ease = Math.exp(-seconds * 16);
      off.x *= ease;
      off.y *= ease;
      off.psi *= ease;
      return true;
    },
  };
}
