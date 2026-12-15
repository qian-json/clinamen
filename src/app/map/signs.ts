/**
 * The yellow signs. Each stands where you'd start to slow down for its curve, and the farther back that is, the bigger it
 * is. A curve that needs nothing on this road has a small white one. Real buttons, so keys and screen readers work.
 */
import type { Point } from '../../core/road/geo';
import { keepsLeft } from '../../core/road/leftHand';
import type { SurfaceId } from '../../core/sim/surfaces';
import { arrowFor, arrowPath } from '../route/shape';
import { NOWHERE, type Spot } from '../route/spots';
import { placeAt, stretch } from '../route/wholeRoad';
import { distance, speed as speedOf } from '../units';
import { el } from '../ui/dom';
import type { Eye } from './eye';
import type { Box } from './labels';
import type { Walker } from './walkers';

interface Standing {
  button: HTMLButtonElement;
  walker: Walker;
  size: number;
  /** The middle of its drawing, in pixels. */
  middle: Point;
  /** 1 on the right of the road, -1 where people drive on the left. */
  side: 1 | -1;
  up: boolean;
}

/** The road in a few words, for screen readers. */
const WHEN: Record<SurfaceId, string> = { dry: 'when dry', rain: 'in rain', gravel: 'on gravel', snow: 'on snow', ice: 'on ice' };
/** How wide the drawing is, in pixels, before it's made bigger or smaller. */
const SIDE = 44;
/** Pixels from the middle of the road to the foot of the pole. */
const BESIDE = 7;
/** Metres back at which a sign is smallest and biggest. */
const [NEAR, FAR] = [40, 340];

export interface Signs {
  readonly element: HTMLElement;
  set(walkers: readonly Walker[], surface: SurfaceId): void;
  /** `covered` is where the page lies over the map. No sign stands there, or where a mountain hides its road. */
  update(eye: Eye, heightAt: (x: number, y: number) => number, inSight: (x: number, y: number, height: number) => boolean, covered: readonly Box[]): void;
  /** Where signs stand right now, so names can keep clear. */
  readonly boxes: readonly Box[];
  hide(hidden: boolean): void;
  /** Puts the keyboard on this curve's sign. False when it isn't up. */
  focus(spot: Spot): boolean;
}

/** `near` hears when a mouse rests on a sign, a finger lands on it, or the keyboard reaches it. */
export function createSigns(choose: (spot: Spot) => void, near: (spot: Spot) => void): Signs {
  const element = el('div', { class: 'signs' });
  const standing = new Map<Spot['curve'], Standing>();
  let order: Standing[] = [];
  let boxes: Box[] = [];
  const [foot, ahead] = [{ x: 0, y: 0, w: 0 }, { x: 0, y: 0, w: 0 }];

  /** Moves a sign without losing the keyboard's place on it. */
  function put(button: HTMLButtonElement, before: Element | null): void {
    try {
      element.moveBefore(button, before);
    } catch {
      const had = document.activeElement === button;
      element.insertBefore(button, before);
      if (had) button.focus({ preventScroll: true });
    }
  }

  /** Small signs are easier to hit than they look, so two can lie over each other. The one whose picture is nearer gets the tap. */
  function meant(made: Standing, { clientX, clientY, detail }: MouseEvent): Spot {
    if (!detail) return made.walker.spot;
    const { left, top } = element.getBoundingClientRect();
    const off = ({ middle }: Standing) => Math.hypot(clientX - left - middle.x, clientY - top - middle.y);
    return order.filter(({ up }) => up).reduce((best, one) => (off(one) < off(best) ? one : best), made).walker.spot;
  }

  return {
    element,
    get boxes() {
      return boxes;
    },
    hide(hidden) {
      element.classList.toggle('gone', hidden);
      element.inert = hidden;
    },
    focus(spot) {
      const sign = standing.get(spot.curve);
      if (!sign?.up) return false;
      sign.button.focus({ preventScroll: true });
      return true;
    },
    set(walkers, surface) {
      const wanted = new Set(walkers.map(({ spot }) => spot.curve));
      for (const [curve, sign] of standing) {
        if (wanted.has(curve)) continue;
        sign.button.remove();
        standing.delete(curve);
      }
      for (const walker of walkers) {
        const { spot, rank, sign: { goal } } = walker;
        let sign = standing.get(spot.curve);
        if (!sign) {
          const button = el('button', { class: 'sign', type: 'button' });
          button.inert = true;
          button.innerHTML = signSvg(spot);
          const made: Standing = { button, walker, size: 1, middle: { x: 0, y: 0 }, side: keepsLeft(spot.curve.at) ? -1 : 1, up: false };
          button.addEventListener('click', (event) => choose(meant(made, event)));
          // While the press is still down nothing moves, so nobody sees the work it starts.
          button.addEventListener('pointerdown', () => near(made.walker.spot));
          let resting = 0;
          const rest = () => (resting = window.setTimeout(() => near(made.walker.spot), 90));
          for (const type of ['pointerenter', 'focus']) button.addEventListener(type, rest);
          for (const type of ['pointerleave', 'blur']) button.addEventListener(type, () => clearTimeout(resting));
          standing.set(spot.curve, (sign = made));
          // New ones come up one after another, in the order you'd pass them.
          button.style.setProperty('--late', `${Math.min(700, standing.size * 22)}ms`);
          setTimeout(() => button.style.removeProperty('--late'), 1400);
          element.append(button);
        }
        const share = Math.max(0, Math.min(1, (goal - NEAR) / (FAR - NEAR)));
        sign.walker = walker;
        sign.size = goal ? (0.8 + 0.6 * share) * (rank ? 1 : 1.45) : 0.58;
        sign.button.style.setProperty('--size', sign.size.toFixed(3));
        sign.button.classList.toggle('fine', !goal);
        sign.button.classList.toggle('first', rank === 0 && goal > 0);
        // The same two ways of saying it as on the table: it matters where holding on would throw you off, and it's only nicer where it wouldn't.
        const verb = surface === 'ice' || spot.late[surface] > 0 ? 'Start slowing' : 'Ease off';
        const what = !goal ? 'No need to slow down' : spot.back[surface] === NOWHERE ? 'Nobody could slow down here in time' : goal < spot.back[surface] - 1 ? `${verb} before an earlier bend` : `${verb} ${distance(goal)} before`;
        sign.button.setAttribute('aria-label', `${spot.road.name}, ${spot.curve.left ? 'left' : 'right'} curve. ${what}, at ${speedOf(spot.speed)} ${WHEN[surface]}.`);
        sign.button.dataset.at = speedOf(spot.speed);
      }
      // Signs that matter most get their place first.
      order = [...standing.values()].sort((a, b) => a.walker.rank - b.walker.rank);
      // The keyboard meets them in the same order. Which one is in front is set by z-index, not by this.
      order.forEach(({ button }, i) => {
        const there = element.children[i] ?? null;
        if (there !== button) put(button, there);
      });
    },
    update(eye, heightAt, inSight, covered) {
      boxes = [];
      const spot = (s: number, out: typeof foot, { road, curve }: Spot) => {
        const { x, y } = placeAt(road, curve.forward, s);
        const height = heightAt(x, y);
        eye.toPage(x, y, height, out);
        return { x, y, height };
      };
      for (const sign of order) {
        const { walker: { spot: one, sign: { now } }, size, side } = sign;
        const at = spot(one.curve.start - now, foot, one);
        spot(one.curve.start - now + 12, ahead, one);
        const long = Math.hypot(ahead.x - foot.x, ahead.y - foot.y) || 1;
        // Beside the road, on the side you drive on.
        const [x, y] = [foot.x - ((ahead.y - foot.y) / long) * BESIDE * side, foot.y + ((ahead.x - foot.x) / long) * BESIDE * 0.6 * side];
        const [half, high] = [(SIDE * size) / 2, SIDE * size * 1.3];
        const box: Box = [x - half, y - high, x + half, y];
        const inView = foot.w > 0 && box[2] > 0 && box[0] < eye.width && box[3] > 0 && box[1] < eye.height;
        // They may overlap a little. More than that and the lesser one stays down.
        const up = inView && !boxes.some((b) => over(box, b)) && !covered.some((b) => over(box, b)) && inSight(at.x, at.y, at.height);
        if (up) boxes.push(box);
        if (up !== sign.up) {
          sign.up = up;
          sign.button.classList.toggle('up', up);
          sign.button.inert = !up;
        }
        if (!inView) continue;
        sign.middle = { x, y: y - high * 0.62 };
        sign.button.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        sign.button.style.zIndex = `${Math.round(y)}`;
      }
    },
  };
}

const over = (a: Box, b: Box) => a[0] + 5 < b[2] && a[2] - 5 > b[0] && a[1] + 5 < b[3] && a[3] - 5 > b[1];

/** A diamond with the curve's own shape on it, on a pole that ends at the bottom of the drawing. */
function signSvg({ road, curve: { start, end, forward } }: Spot): string {
  const lead = Math.max(22, Math.min(70, (end - start) * 0.45));
  const arrow = arrowFor(stretch(road, forward, start - lead, end + lead * 0.55));
  const tip = arrow.line[arrow.line.length - 1];
  const turn = (arrow.heading * 180) / Math.PI;
  return `<svg viewBox="0 0 100 130" aria-hidden="true"><path d="M50 84V130" class="pole"/><rect x="17" y="17" width="66" height="66" rx="7" transform="rotate(45 50 50)" class="back"/><rect x="21.500" y="21.500" width="57" height="57" rx="4" transform="rotate(45 50 50)" class="rim"/><path d="${arrowPath(arrow, 18, 50)}" class="way"/><path d="M13 0L-5 -11L-5 11Z" transform="translate(${(50 + tip.x * 18).toFixed(1)} ${(50 + tip.y * 18).toFixed(1)}) rotate(${turn.toFixed(1)})" class="tip"/></svg>`;
}
