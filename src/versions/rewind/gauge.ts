/** The one number that decides everything while you drive: your speed, beside what the curve can hold. */
import { curveSpeedLimit, type Road, type Setup } from '../../core/sim';
import { speedText, toShown } from './units';

export interface Gauge {
  show(road: Road, setup: Setup): void;
  read(speed: number): void;
  hide(): void;
}

export function makeGauge(root: HTMLElement): Gauge {
  const [number, unit, says] = ['b', 'span', 'p'].map((tag) => root.appendChild(document.createElement(tag)));
  let limit = 0, shown = '', fine: boolean | null = null;
  return {
    show(road, setup) {
      limit = curveSpeedLimit(road.curve.radius, setup.grip);
      shown = '';
      fine = null;
      root.hidden = false;
    },
    read(speed) {
      const text = speedText(speed);
      if (text !== shown) {
        shown = text;
        [number.textContent, unit.textContent] = text.split(' ');
      }
      // Compared as they read, so it never says 22 is too fast for 22.
      const now = Math.round(toShown(speed)) <= Math.round(toShown(limit));
      if (now === fine) return;
      fine = now;
      root.classList.toggle('fine', now);
      says.textContent = now ? `Slow enough. The curve holds ${speedText(limit)}.` : `Too fast. The curve holds ${speedText(limit)}.`;
    },
    hide() { root.hidden = true; },
  };
}
