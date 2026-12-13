/** Blowing snow that hides the map while it jumps somewhere far away. It's two sheets of flakes, the near one faster. */
import { el } from './dom';

/** The way the snow blows: down and to the left. The sheets move along it in map.css. */
const WAY = Math.atan2(1, -2);

/** One square of flakes that lines up with itself on every side. Colours are red, green and blue. */
function flakes(side: number, count: number, size: number, colours: readonly string[]): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const pen = canvas.getContext('2d')!;
  for (let i = 0; i < count; i++) {
    const [x, y, part] = [Math.random() * side, Math.random() * side, 0.35 + Math.random() ** 2];
    const [long, wide] = [size * part * 2.6, size * part * 0.55];
    for (const dx of [-side, 0, side]) for (const dy of [-side, 0, side]) {
      pen.setTransform(1, 0, 0, 1, x + dx, y + dy);
      pen.rotate(WAY);
      pen.scale(1, wide / long);
      const soft = pen.createRadialGradient(0, 0, 0, 0, 0, long);
      const colour = colours[i % colours.length];
      soft.addColorStop(0, `rgb(${colour} / 0.9)`);
      soft.addColorStop(1, `rgb(${colour} / 0)`);
      pen.fillStyle = soft;
      pen.fillRect(-long, -long, long * 2, long * 2);
    }
  }
  return `url(${canvas.toDataURL()})`;
}

export interface Gust {
  readonly element: HTMLElement;
  blow(on: boolean): void;
}

export function createGust(): Gust {
  const [far, near] = [el('i'), el('i', 'near')];
  const element = el('div', { class: 'gust', 'aria-hidden': 'true' }, far, near);
  return {
    element,
    blow(on) {
      // Painted the first time it's needed. Most visits begin without it.
      if (on && !far.style.backgroundImage) {
        far.style.backgroundImage = flakes(320, 60, 9, ['157 184 220', '180 202 230', '255 255 255']);
        near.style.backgroundImage = flakes(520, 26, 26, ['255 255 255', '190 209 234']);
      }
      element.classList.toggle('on', on);
    },
  };
}
