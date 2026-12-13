/** The rewind: scrolling undoes the crash, and a few words go by at their true moments. */
import { film } from './camera';
import * as copy from './copy';
import { LINGER } from './copy';
import { momentAt } from './night';
import type { Words } from './page';
import type { Tale } from './tale';

export interface Rewind {
  /** `cut` puts the camera there at once, for the very first picture. */
  start(words: Words, cut?: boolean): void;
  /** Every new moment on the clock. */
  at(t: number, back: boolean): void;
  /** The quiet moments: nobody has touched anything yet, or it's all undone. */
  wonder(dt: number): boolean;
}

/** Film seconds per second: past the words, and through the quiet. A long road goes by faster, in about this many seconds. */
const SLOW = 0.95, FAST = 3.4, LONGEST = 4;

export function makeRewind(tale: Tale): Rewind {
  const { set, clock, page, line, edges, frame } = tale;
  let start: Words = { title: '' }, calmFor = 0, idle = 0, breaths = 0;
  /** The red stroke where it left its lane is on the road. */
  let marked = false;

  /** During the rewind the car is on the outside of the curve, so the words go to the inside. */
  const besides = (words: Words | null): Words | null => words && { ...words, right: !tale.night.road.curve.left };

  /** A hard flick slows down where there's something to read. */
  function pace(t: number): number {
    const { leaves, curveAt, end } = tale.night;
    const away = Math.min(...[leaves ?? Infinity, curveAt].map((at) => Math.max(t - at - 0.05, at - LINGER - t, 0)));
    return SLOW + (Math.max(FAST, end / LONGEST) - SLOW) * Math.min(1, away / 0.4);
  }

  return {
    start(words, cut = false) {
      const { night } = tale;
      tale.enter('film');
      start = besides(words)!;
      idle = breaths = calmFor = 0;
      clock.limit = pace;
      if (cut) {
        set.show(momentAt(night.drive, night.end));
        tale.cut(film(night, clock, frame));
        document.body.dataset.start = '';
      } else tale.glide(film(night, clock, frame), 0.8);
      marked = false;
      page.say(start);
      page.offer(null);
    },
    at(t, back) {
      const { night } = tale;
      page.say(besides(copy.duringFilm(night, t, start)), back);
      if (t < night.end - 0.6) delete document.body.dataset.start;
      if (!marked && night.leaves !== null && t < night.leaves + 0.35) {
        marked = true;
        edges.crossed(night.road, night.drive);
      }
    },
    wonder(dt) {
      const { night } = tale;
      if (clock.t < 0.12) {
        calmFor += dt;
        if (calmFor > 1.4) {
          calmFor = 0;
          clock.limit = null;
          tale.go.ask();
        }
        return true;
      }
      calmFor = 0;
      if (clock.goal < night.end || breaths > 2) return false;
      idle += dt;
      if (idle < 2.6) return true;
      idle = 0;
      breaths++;
      // Time takes a small breath backwards and comes back. It shows what scrolling will do.
      void clock.roll(night.end - 0.3, 0.9).then((there) => there && clock.roll(night.end, 1.1));
      line.at(clock.t);
      return true;
    },
  };
}
