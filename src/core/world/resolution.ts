/**
 * Keeps the picture smooth by drawing fewer pixels when the graphics chip can't keep up. Changing the
 * size costs a visible hitch, so it goes to the right size in one step and waits for a moment when
 * nobody will see it, such as a cut or a pause.
 */
export interface Resolution {
  /** Pixels per CSS pixel right now. */
  scale: number;
  /** Feed it the time between two pictures that followed each other directly. */
  measure(ms: number): void;
  /** Call it right after sending a picture. */
  drawn(): void;
  /** Change the scale if that's due. `unseen` is true when a hitch wouldn't show. True when it changed. */
  settle(unseen: boolean): boolean;
}

/** Calls back with how long the graphics chip took for the picture that was just sent, in ms. */
export type Timer = (done: (ms: number) => void) => void;

/** Pictures looked at together. The slowest few are left out, so one hitch never counts. */
const TOGETHER = 20, LEFT_OUT = 4;
/**
 * The screen's own pace, in ms between pictures. Screens differ: 60, 75, 120 a second. It starts at 60 and goes down to
 * the quickest pace seen, but past 90 a second sharpness counts for more than still more pictures.
 */
const SIXTY = 1000 / 60, QUICKEST = 1000 / 90;
/** Slower than this many beats between pictures is worth a look, and from here on there's no waiting for a good moment. */
const SLOW = 1.17, AWFUL = 1.68;
/** How much of a beat a picture should take the chip, and the most it may take after going sharper. */
const AIM = 0.72, FULL = 0.84;
/** Longest to put off a needed drop, in ms, when no unseen moment comes along. */
const PATIENCE = 5000;

export function makeResolution(most: number, least: number, time: Timer): Resolution {
  let gaps: number[] = [], wanted = most, late = 0, calm = 0, wait = 8000, beat = SIXTY;
  // A question to the chip: how long does a picture take? Answered after a few of them.
  let answer: ((ms: number) => void) | null = null, left = 0, best = 0, timing = false;
  const ask = (then: (ms: number) => void) => {
    answer = then;
    left = 5;
    best = Infinity;
  };

  const resolution: Resolution = {
    scale: most,
    measure(ms) {
      // A long pause is a hidden tab or a page busy with something else, not slow drawing.
      if (ms > 200) return;
      late += ms;
      if (gaps.push(ms) < TOGETHER) return;
      const kept = gaps.sort((a, b) => a - b).slice(0, TOGETHER - LEFT_OUT);
      const pace = kept.reduce((sum, g) => sum + g, 0) / kept.length;
      beat = Math.max(QUICKEST, Math.min(beat, pace));
      const slow = pace > beat * SLOW;
      calm = slow ? 0 : calm + pace * TOGETHER;
      gaps = [];
      const { scale } = resolution;
      if (slow) wanted = Math.min(wanted, scale);
      if (answer || wanted !== scale) return;
      if (slow && scale > least) {
        ask((ms) => {
          // If the chip is done well before the next picture is due, the browser is capped or the page is busy.
          // Fewer pixels wouldn't help then.
          if (ms < pace * 0.8) return;
          wanted = Math.max(least, scale * Math.min(0.9, Math.sqrt((AIM * beat) / pace)));
          wait = Math.min(wait * 2, 120_000);
          late = pace > beat * AWFUL ? PATIENCE : 0;
        });
      } else if (calm > wait && scale < most) {
        ask((ms) => {
          const up = Math.min(most, scale * 1.2);
          if (ms * (up / scale) ** 2 < FULL * beat) wanted = up;
          calm = 0;
        });
      }
    },
    drawn() {
      if (!answer || timing) return;
      timing = true;
      time((ms) => {
        timing = false;
        // The quickest one counts: being busy elsewhere can only make them look slower.
        best = Math.min(best, ms);
        if (--left > 0) return;
        answer?.(best);
        answer = null;
      });
    },
    settle(unseen) {
      const down = wanted < resolution.scale;
      if (wanted === resolution.scale || !(unseen || (down && late >= PATIENCE))) return false;
      resolution.scale = wanted;
      gaps = [];
      return true;
    },
  };
  return resolution;
}

/** Times pictures by leaving a marker behind them and checking when the chip has got that far. */
export function pictureTimer(gl: WebGL2RenderingContext): Timer {
  return (done) => {
    const marker = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!marker) return;
    gl.flush();
    const from = performance.now();
    const check = () => {
      if (gl.isContextLost()) return;
      if (gl.getSyncParameter(marker, gl.SYNC_STATUS) !== gl.SIGNALED) return void setTimeout(check, 1);
      gl.deleteSync(marker);
      done(performance.now() - from);
    };
    // Anything quicker than this is quick enough, and browsers only allow a few short timeouts in a row.
    setTimeout(check, 10);
  };
}
