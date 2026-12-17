/**
 * Rain and snow in front of the map: two sheets of it, the near one faster. The browser slides them along by itself, so the
 * map underneath draws nothing. After a while it clears up, because a page at rest should rest.
 */
import type { SurfaceId } from '../../core/sim/surfaces';
import { el } from './dom';
import { quiet } from './quiet';

const LASTS = 9000;

/** One square that lines up with itself on every side. */
function sheet(side: number, draw: (pen: CanvasRenderingContext2D) => void): string {
  const canvas = el('canvas', { width: `${side}`, height: `${side}` });
  const pen = canvas.getContext('2d')!;
  for (const dx of [-side, 0, side]) for (const dy of [-side, 0, side]) {
    pen.setTransform(1, 0, 0, 1, dx, dy);
    draw(pen);
  }
  return `url(${canvas.toDataURL()})`;
}
const spread = (count: number) => Array.from({ length: count }, () => [Math.random(), Math.random(), Math.random()] as const);

/** Streaks that thin out at both ends. The style sheet leans the whole sheet, so they fall the way they point. */
function streaks(side: number, count: number, long: number, wide: number, strength: number): string {
  const drops = spread(count);
  return sheet(side, (pen) => {
    for (const [x, y, part] of drops) {
      const [l, at] = [long * (0.6 + part * 0.6), { x: x * side, y: y * side }];
      const fade = pen.createLinearGradient(at.x, at.y, at.x, at.y + l);
      fade.addColorStop(0, 'rgb(228 238 244 / 0)');
      fade.addColorStop(0.7, `rgb(228 238 244 / ${strength * (0.5 + part / 2)})`);
      fade.addColorStop(1, 'rgb(228 238 244 / 0)');
      pen.strokeStyle = fade;
      pen.lineWidth = wide;
      pen.beginPath();
      pen.moveTo(at.x, at.y);
      pen.lineTo(at.x, at.y + l);
      pen.stroke();
    }
  });
}

function flakes(side: number, count: number, size: number, strength: number): string {
  const list = spread(count);
  return sheet(side, (pen) => {
    for (const [x, y, part] of list) {
      const r = size * (0.5 + part);
      const soft = pen.createRadialGradient(x * side, y * side, 0, x * side, y * side, r);
      soft.addColorStop(0, `rgb(255 255 255 / ${strength})`);
      soft.addColorStop(0.5, `rgb(255 255 255 / ${strength * 0.8})`);
      soft.addColorStop(1, 'rgb(255 255 255 / 0)');
      pen.fillStyle = soft;
      pen.fillRect(x * side - r, y * side - r, r * 2, r * 2);
    }
  });
}

/** The far sheet and the near one. */
const KINDS: Partial<Record<SurfaceId, readonly [() => string, () => string]>> = {
  rain: [() => streaks(420, 130, 30, 1, 0.4), () => streaks(560, 46, 74, 1.5, 0.5)],
  snow: [() => flakes(380, 70, 1.9, 0.85), () => flakes(560, 34, 3.6, 0.9)],
};
/** Each sheet is painted once. */
const painted = new Map<() => string, string>();
const paintOnce = (paint: () => string): string => painted.get(paint) ?? painted.set(paint, paint()).get(paint)!;

export interface Air {
  readonly element: HTMLElement;
  /** Rain or snow for a while, when the season has any. */
  blow(id: SurfaceId): void;
  still(): void;
  /** Paints it all ahead of time, when nobody's busy. */
  getReady(): Promise<void>;
}

export function createAir(): Air {
  const element = el('div', { class: 'air', 'aria-hidden': 'true' });
  const made = new Map<SurfaceId, HTMLElement>();
  let timer = 0;
  let showing: SurfaceId | null = null;
  const still = () => {
    clearTimeout(timer);
    showing = null;
    for (const one of made.values()) one.classList.remove('on');
  };
  function make(id: SurfaceId, sheets: readonly [() => string, () => string]): HTMLElement {
    const [away, near] = sheets.map(paintOnce);
    const weather = el('div', id, el('i', { class: 'far', style: `background-image:${away}` }), el('i', { class: 'near', style: `background-image:${near}` }));
    made.set(id, weather);
    element.append(weather);
    return weather;
  }
  return {
    element, still,
    async getReady() {
      for (const [id, sheets] of Object.entries(KINDS) as [SurfaceId, readonly [() => string, () => string]][]) {
        // One sheet at a time: each takes a moment.
        for (const sheet of sheets) {
          await quiet();
          if (!made.has(id)) paintOnce(sheet);
        }
        await quiet();
        if (made.has(id)) continue;
        // Shown so faintly that nobody sees it, or the browser would put off painting it until it's needed.
        const weather = make(id, sheets);
        weather.classList.add('faint');
        setTimeout(() => weather.classList.remove('faint'), 400);
      }
    },
    blow(id) {
      still();
      showing = id;
      const paint = KINDS[id];
      if (!paint || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const weather = made.get(id) ?? make(id, paint);
      // A picture later, so the first one has something to fade in from and the map's own change is under way.
      requestAnimationFrame(() => requestAnimationFrame(() => showing === id && weather.classList.add('on')));
      timer = window.setTimeout(still, LASTS);
    },
  };
}
