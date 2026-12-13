/**
 * Plates that stand on the road but are read like a page: your flag, the answer's sign, where the curve
 * starts. Each one hangs on a post from its spot. When two would cover each other, the lesser one moves
 * to another side of the road.
 */
import { el } from '../ui/dom';
import type { RoadScene } from './scene';

export type Side = 'up' | 'down' | 'left' | 'right';
/** Where a plate may hang, as a side and how long its post is, best first. */
export type Hang = readonly [side: Side, post: number];
export type Box = readonly [left: number, top: number, right: number, bottom: number];

export interface Pin {
  readonly element: HTMLElement;
  /** Where its foot stands, in metres along the road and left of the lane's middle. Null hides it. */
  at: { s: number; n: number } | null;
  hangs: readonly Hang[];
  /** Rather gone than on top of something else. */
  shy: boolean;
}

interface Placed extends Pin {
  readonly body: HTMLElement;
  readonly post: HTMLElement;
  /** The hang it has now. It stays there as long as that works, so plates don't jump about. */
  now: number;
  size: { w: number; h: number };
}

/** Space kept around every plate, in pixels. */
const AIR = 6;

export interface Pins {
  /** The first pins added get their place first. */
  add(className: string, hangs: readonly Hang[], ...inside: Parameters<typeof el>[2][]): Pin;
  /** Puts every pin where its spot on the road is in the picture just drawn, clear of these parts of the page. */
  place(covered: readonly Box[]): void;
}

export function createPins(scene: RoadScene, host: HTMLElement): Pins {
  const pins: Placed[] = [];
  const spot = { x: 0, y: 0, w: 0 };
  const sizes = new ResizeObserver((seen) => {
    for (const { target } of seen) {
      const pin = pins.find(({ body }) => body === target);
      if (pin) pin.size = { w: pin.body.offsetWidth, h: pin.body.offsetHeight };
    }
    scene.stage.redraw();
  });

  const boxOf = ({ size: { w, h } }: Placed, [side, post]: Hang): Box => {
    const [x, y] = [spot.x, spot.y];
    if (side === 'up') return [x - w / 2, y - post - h, x + w / 2, y - post];
    if (side === 'down') return [x - w / 2, y + post, x + w / 2, y + post + h];
    return side === 'right' ? [x + post, y - h / 2, x + post + w, y + h / 2] : [x - post - w, y - h / 2, x - post, y + h / 2];
  };
  /** How much of a box is taken or off the page, in square pixels. */
  const trouble = (box: Box, taken: readonly Box[]): number => {
    const edges: Box[] = [[-1e4, -1e4, 4, 1e4], [innerWidth - 4, -1e4, 1e4, 1e4], [-1e4, -1e4, 1e4, 4], [-1e4, innerHeight - 4, 1e4, 1e4]];
    return [...taken, ...edges].reduce((sum, other) =>
      sum + Math.max(0, Math.min(box[2], other[2]) - Math.max(box[0], other[0]) + AIR) * Math.max(0, Math.min(box[3], other[3]) - Math.max(box[1], other[1]) + AIR), 0);
  };

  return {
    add(className, hangs, ...inside) {
      const [post, body] = [el('i', 'post'), el('div', 'body', ...inside)];
      const pin: Placed = { element: el('div', `pin ${className}`, post, body), body, post, at: null, hangs, shy: false, now: 0, size: { w: 0, h: 0 } };
      host.append(pin.element);
      pins.push(pin);
      sizes.observe(body);
      return pin;
    },
    place(covered) {
      const taken: Box[] = [...covered];
      for (const pin of pins) {
        const shown = pin.at !== null;
        if (shown) scene.toPage(pin.at!.s, pin.at!.n, 0, spot);
        pin.element.classList.toggle('on', shown && spot.w > 0);
        if (!shown || spot.w <= 0) continue;
        const { hangs } = pin;
        const costs = hangs.map((hang) => trouble(boxOf(pin, hang), taken));
        let best = costs.findIndex((cost) => cost === 0);
        if (best < 0) best = costs.indexOf(Math.min(...costs));
        if (pin.shy && costs[best] > 0) {
          pin.element.classList.remove('on');
          continue;
        }
        if (pin.now >= hangs.length || costs[pin.now] > 0 || best < pin.now) pin.now = best;
        const [side, post] = hangs[pin.now];
        const hung = boxOf(pin, hangs[pin.now]);
        // Better a little over its own post than cut off by the edge of the page.
        const aside = Math.max(AIR - hung[0], 0) || Math.min(innerWidth - AIR - hung[2], 0);
        const down = Math.max(AIR - hung[1], 0);
        const box: Box = [hung[0] + aside, hung[1] + down, hung[2] + aside, hung[3] + down];
        taken.push(box);
        pin.element.style.transform = `translate(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px)`;
        pin.element.dataset.side = side;
        pin.body.style.translate = `${(box[0] - spot.x).toFixed(1)}px ${(box[1] - spot.y).toFixed(1)}px`;
        pin.post.style.setProperty('--post', `${post}px`);
      }
    },
  };
}
