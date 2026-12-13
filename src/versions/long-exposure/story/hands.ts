/** Hands on the picture itself: dragging the car along its own light, cutting through time, turning the sculpture. */
import { stateAt } from '../../../core/sim';
import { before } from '../exposure/facts';
import type { Page } from '../page/page';
import { listen } from '../page/touch';
import * as words from '../page/words';
import type { Studio } from '../picture/studio';
import type { Show } from './show';
import type { Visit } from './types';

/** Below this share of the picture, a finger pulls the car out of the bottom of it. */
const LOW = 0.76;
/** Seconds an arrow key moves the car, and the same for Page Up and Page Down. */
const STEP = 0.1, LEAP = 0.5;

export interface Hands {
  /** True once the car has been moved from where it crashed. */
  moved: boolean;
  /** Moves the car along while a finger holds it near the bottom of the photo. True while a finger is down. */
  update(dt: number): boolean;
}

export interface HandsDo {
  /** Someone can't wait for the opening, or for the answer. */
  hurry(): void;
  /** The car was moved for the first time, so there's a guess to lock in. */
  guessed(): void;
  /** The photo was scrolled past the halfway point between flat and standing up. */
  folded(): void;
}

export function makeHands(studio: Studio, page: Page, show: Show, visit: Visit, does: HandsDo): Hands {
  const { knobs, motion, turned } = show;
  let held: { x: number; y: number } | null = null;
  const hands: Hands = {
    moved: false,
    update(dt) {
      if (!held || visit.mode !== 'guess') return false;
      // The camera backs off with the car, so the place under the finger keeps changing.
      const low = Math.min(1, (held.y / studio.height - LOW) / 0.16);
      if (low > 0) visit.goal = Math.max(0, Math.min(visit.goal, knobs.t) - dt * 1.8 * low);
      return true;
    },
  };

  /** The moment whose place along the car's own trail is nearest to a spot on the page. */
  function momentAt(x: number, y: number): number {
    const spot = { x: 0, y: 0, w: 0 }, { drive } = show.exposure;
    let best = visit.goal, nearest = Infinity;
    for (let at = 0; at <= show.end; at += 0.06) {
      const car = stateAt(drive, at / drive.dt);
      studio.toPage(car.x, car.y, 0.5, spot);
      const far = spot.w > 0 ? Math.hypot(spot.x - x, spot.y - y) : Infinity;
      if (far < nearest) [nearest, best] = [far, at];
    }
    return best;
  }

  function guess(at: number): void {
    visit.goal = Math.max(0, Math.min(show.end, at));
    if (!hands.moved) {
      hands.moved = true;
      does.guessed();
    }
    motion.hold('t');
    studio.redraw();
  }
  function guessAt(x: number, y: number): void {
    held = { x, y };
    guess(y < studio.height * LOW ? momentAt(x, y) : visit.goal);
  }

  /** Cuts time at a moment, and says what's left there. */
  function cut(at: number): void {
    visit.goal = Math.max(0, Math.min(show.end, at));
    if (!visit.cutting) {
      visit.cutting = true;
      // From here on the car stays where it's put, also between two presses of a key.
      knobs.sliced = Math.max(knobs.sliced, 0.02);
      void motion.to({ sliced: 1, focus: 0.7, thread: 0 }, 0.25);
    }
    visit.cuts = true;
    const standing = show.nearest(visit.goal);
    page.say(words.cut(show.facts, standing, before(show.exposure, standing.t)));
    studio.redraw();
  }
  /** Pixels the car climbs on the page in one second. */
  function climb(): number {
    const car = show.carAt(visit.goal), low = { x: 0, y: 0, w: 0 }, high = { x: 0, y: 0, w: 0 };
    studio.toPage(car.x, car.y, show.height(visit.goal), low);
    studio.toPage(car.x, car.y, show.height(visit.goal + 1), high);
    return Math.max(20, low.y - high.y);
  }

  listen(studio.canvas, {
    begin(x, y) {
      visit.untouched = 0;
      if (visit.mode === 'opening' || visit.mode === 'reveal') does.hurry();
      if (visit.mode === 'guess') guessAt(x, y);
      return visit.mode !== 'wheel' && visit.mode !== 'after';
    },
    drag(x, y, dx, dy, way) {
      visit.untouched = 0;
      if (visit.mode === 'guess') guessAt(x, y);
      if (visit.mode !== 'look') return;
      if (knobs.lift < 0.5) cut(momentAt(x, y));
      else if (way === 'along') cut(visit.goal - dy / climb());
      else {
        turned.turn += dx * 0.006;
        turned.tilt = Math.max(-0.16, Math.min(1.2, turned.tilt + dy * 0.003));
        studio.redraw();
      }
    },
    end() {
      visit.cutting = false;
      held = null;
    },
    pinch(ratio) {
      visit.untouched = 0;
      if (visit.mode !== 'look') return;
      turned.near = Math.max(0.4, Math.min(1.7, turned.near * ratio));
      studio.redraw();
    },
    scroll(pixels) {
      visit.untouched = 0;
      if (visit.mode === 'guess') {
        // A peek: there's more to this photo than it shows.
        knobs.lift = Math.min(0.14, knobs.lift + Math.abs(pixels) * 0.0003);
        void motion.to({ lift: 0 }, 0.8, 0.12);
      }
      if (visit.mode !== 'look') return;
      const was = knobs.lift;
      motion.hold('lift');
      knobs.lift = Math.max(0, Math.min(1, was - pixels * 0.0011));
      if (was < 0.5 !== knobs.lift < 0.5) does.folded();
      void motion.to({ lift: knobs.lift < 0.5 ? 0 : 1 }, 0.7, 0.25);
    },
  });

  studio.canvas.addEventListener('keydown', (e) => {
    if (visit.mode === 'reveal' && (e.key === 'Enter' || e.key === ' ')) return does.hurry();
    const by = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP, PageDown: -LEAP, PageUp: LEAP }[e.key];
    if (by === undefined || (visit.mode !== 'guess' && visit.mode !== 'look')) return;
    e.preventDefault();
    visit.untouched = 0;
    if (visit.mode === 'guess') return guess(visit.goal + by);
    cut((knobs.sliced > 0 ? visit.goal : show.edge) + by);
    visit.cutting = false;
  });
  return hands;
}
