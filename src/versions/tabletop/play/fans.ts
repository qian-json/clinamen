/**
 * The threads for the run back: where every drive would end from a row of moments, from the crash to the
 * last chance. They're worked out ahead, and slide from one to the next as the car passes.
 */
import type { Drive } from '../../../core/sim';
import type { Threads } from '../model/threads';

const STEPS = 14;

export interface Fans {
  /** Work them all out. `ask` gives null when a newer question took its place. */
  lay(late: number, early: number, ask: (frame: number) => Promise<Drive[] | null>): Promise<void>;
  forget(): void;
  /** Start over from the crash. */
  rewind(): void;
  /** Put the threads where they belong for a car at this frame. */
  follow(frame: number): void;
  /** The ones at the last chance, with the way out standing out. False when they aren't there yet. */
  finish(): boolean;
}

export function makeFans(threads: Threads): Fans {
  let list: { frame: number; drives: Drive[] }[] = [];
  let shown = -1;
  let round = 0;
  return {
    async lay(late, early, ask) {
      const mine = ++round;
      list = [];
      for (let i = 0; i < STEPS; i++) {
        const frame = Math.round(late + ((early - late) * i) / (STEPS - 1));
        const drives = await ask(frame);
        if (!drives || mine !== round) return;
        list.push({ frame, drives });
      }
    },
    forget() {
      round++;
      list = [];
    },
    rewind: () => void (shown = -1),
    follow(frame) {
      let next = shown;
      while (next + 1 < list.length && (next < 0 || list[next].frame >= frame)) next++;
      if (next !== shown) threads.show(list[(shown = next)].drives, false);
      if (shown > 0) threads.slide(Math.min(1, (list[shown - 1].frame - frame) / Math.max(1, list[shown - 1].frame - list[shown].frame)));
    },
    finish() {
      const last = list[STEPS - 1];
      if (!last) return false;
      threads.show(last.drives, false);
      threads.pick(last.drives.findIndex((drive) => drive.saved));
      return true;
    },
  };
}
