/** The yellow signs standing on the map, one for each curve that stops holding on ice. Real buttons, so keys and screen readers work. */
import { toUnits, type Point } from '../../../core/road/geo';
import { arrowFor, arrowPath } from '../route/shape';
import { stretch, type Meeting } from '../route/wholeRoad';
import type { Eye } from './eye';
import type { Box } from './labels';

interface Standing {
  button: HTMLButtonElement;
  at: Point;
  meeting: Meeting;
  up: boolean;
}

/** Sizes in pixels: the side of the sign's square box, and how high it stands. */
const SMALL = { side: 40, pole: 15 };
const BIG = { side: 98, pole: 30 };

export interface Traps {
  readonly element: HTMLElement;
  /** The curves that may have a sign. `worst` gets the big one. */
  set(list: readonly Meeting[], worst: Meeting | null): void;
  /** `covered` is where the page lies over the map. Only the big sign may stand there. */
  update(eye: Eye, heightAt: (x: number, y: number) => number, covered: readonly Box[]): void;
  /** Where signs stand right now, so names can keep clear. */
  readonly boxes: readonly Box[];
  hide(hidden: boolean): void;
  /** Makes this curve's sign the big one for a while, or the worst one's again. */
  raise(meeting: Meeting | null): void;
}

export function createTraps(choose: (meeting: Meeting) => void): Traps {
  const element = document.createElement('div');
  element.className = 'traps';
  const standing = new Map<Meeting['curve'], Standing>();
  let order: Standing[] = [];
  let big: Meeting['curve'] | null = null;
  let hardest: Meeting['curve'] | null = null;
  let boxes: Box[] = [];
  const spot = { x: 0, y: 0, w: 0 };

  /** Signs that matter most get their place first. */
  function sort(): void {
    order = [...standing.values()].sort((a, b) => Number(b.meeting.curve === big) - Number(a.meeting.curve === big) || b.meeting.extra - a.meeting.extra);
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
    raise(meeting) {
      big = meeting?.curve ?? hardest;
      for (const [curve, sign] of standing) sign.button.classList.toggle('big', curve === big);
      sort();
    },
    set(list, worst) {
      const wanted = new Set(list.map((m) => m.curve));
      for (const [curve, sign] of standing) {
        if (wanted.has(curve)) continue;
        sign.button.remove();
        standing.delete(curve);
      }
      big = hardest = worst?.curve ?? null;
      for (const meeting of list) {
        let sign = standing.get(meeting.curve);
        if (!sign && meeting.need > 0) {
          sign = plant(meeting);
          sign.button.addEventListener('click', () => choose(sign!.meeting));
          standing.set(meeting.curve, sign);
          element.append(sign.button);
        }
        if (!sign) continue;
        sign.meeting = meeting;
        sign.button.classList.toggle('big', meeting.curve === big);
        sign.button.setAttribute('aria-label', `Curve ${meeting.number} on ${meeting.road.name}${meeting.curve === big ? ', the worst one on ice at your speed' : ''}. Open it.`);
      }
      sort();
    },
    update(eye, heightAt, covered) {
      boxes = [];
      for (const sign of order) {
        const isBig = sign.meeting.curve === big;
        const { side, pole } = isBig ? BIG : SMALL;
        eye.toPage(sign.at.x, sign.at.y, heightAt(sign.at.x, sign.at.y), spot);
        const box: Box = [spot.x - side * 0.5, spot.y - pole - side, spot.x + side * 0.5, spot.y];
        const inView = spot.w > 0 && box[2] > 0 && box[0] < eye.width && box[3] > 0 && box[1] < eye.height;
        // Small signs may overlap a little. More than that and the lesser one stays down.
        const up = sign.meeting.need > 0 && inView && !boxes.some((b) => over(box, b)) && (isBig || !covered.some((b) => over(box, b)));
        if (up) boxes.push(box);
        if (up !== sign.up) {
          sign.up = up;
          sign.button.classList.toggle('up', up);
          sign.button.inert = !up;
        }
        if (!up && !inView) continue;
        sign.button.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px)`;
        sign.button.style.zIndex = `${Math.round(spot.y)}`;
      }
    },
  };
}

const over = (a: Box, b: Box) => a[0] + 7 < b[2] && a[2] - 7 > b[0] && a[1] + 7 < b[3] && a[3] - 7 > b[1];

/** The road around a curve in driving order, for the arrow on its sign. */
export function shapeOf({ road, curve: { start, end, forward } }: Meeting): Point[] {
  const lead = Math.max(22, Math.min(70, (end - start) * 0.45));
  return stretch(road, forward, start - lead, end + lead * 0.55);
}

function plant(meeting: Meeting): Standing {
  const button = document.createElement('button');
  button.className = 'trap';
  button.type = 'button';
  button.inert = true;
  button.innerHTML = trapSvg(shapeOf(meeting));
  return { button, at: toUnits(meeting.curve.at), meeting, up: false };
}

/** A yellow diamond with a curve's own shape on it. */
export function trapSvg(points: readonly Point[]): string {
  const arrow = arrowFor(points);
  const end = arrow.line[arrow.line.length - 1];
  const [x, y, turn] = [50 + end.x * 19, 50 + end.y * 19, (arrow.heading * 180) / Math.PI];
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><g class="face"><rect x="16.5" y="16.5" width="67" height="67" rx="7" transform="rotate(45 50 50)" class="back"/><rect x="20" y="20" width="60" height="60" rx="4.5" transform="rotate(45 50 50)" class="rim"/><path d="${arrowPath(arrow, 19, 50)}" class="way"/><path d="M13 0L-5 -11L-5 11Z" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)})" class="tip"/></g></svg>`;
}

