/**
 * The clock. Scrolling, swiping, dragging and the arrow keys all end up here as one number: the moment
 * being shown. The page is exactly as tall as the film is long, so the browser's own scrolling, with all
 * its feel and momentum, is what moves time.
 */
export interface Clock {
  /** The moment on screen, and the one it's gliding towards. Seconds from the start of the drive. */
  t: number;
  readonly goal: number;
  /** Set the length of the film and jump to a moment. */
  wind(end: number, at: number): void;
  /** Glide to a moment, as if it had been scrolled there. */
  seek(t: number): void;
  /** Be at a moment at once. */
  jump(t: number): void;
  /** Roll there by itself. Resolves true on arrival, false when something else took over. `real` keeps an even pace until just before the end. */
  roll(t: number, seconds: number, real?: boolean): Promise<boolean>;
  /** The most film that may go by per second at a moment, so one hard flick still shows everything. Null for no limit. */
  limit: ((t: number) => number) | null;
  /** Stop listening to scrolling, for when time runs by itself. */
  lock(locked: boolean): void;
  /** Move on. True while time is moving. */
  update(dt: number): boolean;
}

/** Page height per second of film. */
const PIXELS = 380;
const SHORTEST = 2400, LONGEST = 5000;

const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (2 - 2 * x) ** 2 / 2);
/** The last part of a real-time run, as a share of it, where time slows down until the picture freezes. */
const BRAKES = 0.1;
/** Takes `1 + BRAKES` times as long as it lasts, so the pace starts out true. */
const freeze = (x: number) => {
  const run = x * (1 + BRAKES), z = (run - 1 + BRAKES) / (2 * BRAKES);
  return z < 0 ? run : 1 - BRAKES + BRAKES * z * (2 - z);
};

/** `wake` asks for pictures again after the stage has gone quiet. */
export function makeClock(reel: HTMLElement, calm: boolean, wake: () => void): Clock {
  const page = document.documentElement;
  let end = 1, t = 1, goal = 1, locked = false;
  let rolling: { from: number; to: number; passed: number; seconds: number; pace(x: number): number; done(arrived: boolean): void } | null = null;
  /** Where we last put the scrollbar ourselves, so its event isn't taken for a person scrolling. */
  let placed = -1;

  const room = () => Math.max(1, page.scrollHeight - page.clientHeight);
  const clamp = (x: number) => Math.max(0, Math.min(end, x));

  function place(): void {
    const y = Math.round((1 - goal / end) * room());
    if (Math.abs(scrollY - y) < 1) return;
    placed = y;
    scrollTo(0, y);
  }

  function stopRolling(arrived: boolean): void {
    const was = rolling;
    rolling = null;
    was?.done(arrived);
  }

  addEventListener('scroll', () => {
    if (locked) return;
    if (Math.abs(scrollY - placed) < 2) return;
    placed = -1;
    stopRolling(false);
    goal = clamp((1 - scrollY / room()) * end);
    wake();
  }, { passive: true });
  // A change of height, like a phone's address bar sliding away, must not move time.
  addEventListener('resize', place);

  const clock: Clock = {
    t,
    limit: null,
    get goal() { return goal; },
    wind(length, at) {
      stopRolling(false);
      end = Math.max(0.1, length);
      reel.style.height = `calc(100lvh + ${Math.max(SHORTEST, Math.min(LONGEST, end * PIXELS))}px)`;
      clock.t = t = goal = clamp(at);
      place();
    },
    seek(next) {
      stopRolling(false);
      goal = clamp(next);
      place();
      wake();
    },
    jump(next) {
      clock.seek(next);
      clock.t = t = goal;
    },
    roll(to, seconds, real = false) {
      stopRolling(false);
      if (calm) seconds = Math.min(seconds, 0.01);
      wake();
      return new Promise((done) => {
        rolling = { from: t, to: clamp(to), passed: 0, seconds: Math.max(0.01, real ? seconds * (1 + BRAKES) : seconds), pace: real ? freeze : ease, done };
      });
    },
    lock(next) {
      locked = next;
      page.classList.toggle('held', next);
      if (!next) place();
    },
    update(dt) {
      const before = t;
      if (rolling) {
        rolling.passed += dt;
        const { from, to, passed, seconds, pace } = rolling, x = Math.min(1, passed / seconds);
        t = goal = from + (to - from) * pace(x);
        if (!locked) place();
        if (x === 1) stopRolling(true);
      } else {
        const step = (goal - t) * (calm ? 1 : 1 - Math.exp(-dt * 11)), most = calm || !clock.limit ? Infinity : clock.limit(t) * dt;
        t += Math.max(-most, Math.min(most, step));
        if (Math.abs(goal - t) < 0.0008) t = goal;
      }
      clock.t = t;
      return t !== before || !!rolling;
    },
  };
  return clock;
}
