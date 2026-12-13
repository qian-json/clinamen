/**
 * A gust of snow right past the lens. It covers the whole picture for a moment, and while nothing can be
 * seen the road behind it is changed. It's made of the page itself, so it keeps moving while the world is built.
 */
import { wait } from './tale';

export interface Squall {
  /** Resolves when nothing behind it can be seen any more. */
  blow(): Promise<void>;
  lift(): void;
}

const TILE = 512;

export function makeSquall(root: HTMLElement): Squall {
  function open(): void {
    if (root.childElementCount) return;
    const snow = `url(${streaks().toDataURL()})`;
    for (const layer of ['far', 'near']) {
      const one = document.createElement('i');
      one.className = layer;
      one.style.backgroundImage = snow;
      root.append(one);
    }
  }
  return {
    async blow() {
      open();
      root.classList.add('blowing');
      await wait(0.75);
    },
    lift() { root.classList.remove('blowing'); },
  };
}

/** Long soft smears of snow that join up at the edges. */
function streaks(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE;
  const g = canvas.getContext('2d')!;
  for (let i = 0; i < 210; i++) {
    // Golden-ratio steps spread them evenly without a pattern.
    const x = ((i * 0.618034) % 1) * TILE, y = ((i * 0.754878) % 1) * TILE, big = ((i * 0.569840) % 1) ** 3;
    const long = 18 + 150 * big, thick = 1.2 + 15 * big;
    for (const dx of [-TILE, 0, TILE]) for (const dy of [-TILE, 0, TILE]) {
      g.save();
      g.translate(x + dx, y + dy);
      g.scale(long, thick);
      const soft = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      soft.addColorStop(0, `rgb(236 242 255 / ${0.62 - 0.34 * big})`);
      soft.addColorStop(1, 'rgb(236 242 255 / 0)');
      g.fillStyle = soft;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
  }
  return canvas;
}
