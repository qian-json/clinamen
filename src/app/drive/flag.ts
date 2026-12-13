/**
 * The orange flag you plant where you'd brake. Until it's planted it goes where the mouse goes, and a tag
 * on the page can be dragged onto the road. After that, move it by its face, by tapping the road, or with
 * the arrow keys.
 */
import { button, el } from '../ui/dom';
import type { RoadScene } from './scene';

export interface FlagOptions {
  /** Where its foot stands now, in metres along the road, or null when it isn't planted yet. */
  spot(): number | null;
  /** Where it would go for someone who can't point at the road. */
  first(): number;
  /** False while a car is driving. */
  free(): boolean;
  /** True when a spot along the road is one the flag may stand on. */
  allows(s: number): boolean;
  /** The mouse is over this spot and the flag isn't planted. Null when it left the road. */
  onHover(s: number | null): void;
  onMove(s: number): void;
  /** The hand let go. */
  onDrop(): void;
  /** Someone pressed the flag without dragging it anywhere, so they need to see where it goes. */
  onPuzzled(): void;
  /** Enter, with the flag in hand. */
  onGo(): void;
}

/** Metres for each key. Up the road is toward the curve. */
const STEPS: Record<string, number> = { ArrowLeft: -3, ArrowDown: -3, ArrowRight: 3, ArrowUp: 3, PageDown: -15, PageUp: 15 };

export interface Flag {
  readonly face: HTMLElement;
  /** The flag before it's on the road. */
  readonly tag: HTMLButtonElement;
  /** True while a finger or the mouse is carrying it. */
  readonly held: boolean;
  say(text: string, far: string, metres: number): void;
  listen(scene: RoadScene, canvas: HTMLElement, options: FlagOptions): void;
}

export function createFlag(): Flag {
  const [text, far] = [el('span'), el('b')];
  const face = el('div', { class: 'flag-face', role: 'slider', tabindex: '0', 'aria-label': 'Where you would start braking', 'aria-valuemin': '0', 'aria-valuemax': '1000' }, text, far);
  const tag = button('Put your flag on the road', 'flag-tag', () => {});

  return {
    face, tag,
    get held() {
      return face.classList.contains('held');
    },
    say(words, distance, metres) {
      text.textContent = words;
      far.textContent = distance;
      face.setAttribute('aria-valuetext', distance);
      face.setAttribute('aria-valuenow', `${Math.round(metres)}`);
    },
    listen(scene, canvas, options) {
      const at = (x: number, y: number) => {
        const s = scene.along(x, y);
        return s !== null && options.allows(s) ? s : null;
      };
      /** Follows one finger or the mouse until it lets go. `dx` and `dy` lead from the finger to the flag's foot. */
      const carry = (holder: HTMLElement, event: PointerEvent, dx: number, dy: number) => {
        const stop = new AbortController();
        const { signal } = stop;
        holder.setPointerCapture(event.pointerId);
        face.classList.add('held');
        holder.addEventListener('pointermove', (move) => {
          if (move.pointerId !== event.pointerId) return;
          const s = scene.along(move.clientX + dx, move.clientY + dy);
          if (s !== null && (options.spot() !== null || options.allows(s))) options.onMove(s);
        }, { signal });
        for (const type of ['pointerup', 'pointercancel'] as const) holder.addEventListener(type, (end) => {
          if (end.pointerId !== event.pointerId) return;
          stop.abort();
          face.classList.remove('held');
          options.onDrop();
        }, { signal });
      };

      const foot = { x: 0, y: 0, w: 0 };
      face.addEventListener('pointerdown', (event) => {
        const spot = options.spot();
        if (!options.free() || spot === null) return;
        event.preventDefault();
        face.focus({ preventScroll: true });
        scene.toPage(spot, 0, 0, foot);
        carry(face, event, foot.x - event.clientX, foot.y - event.clientY);
      });
      face.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') return options.onGo();
        const step = STEPS[event.key];
        const spot = options.spot();
        if (!step || !options.free() || spot === null) return;
        event.preventDefault();
        options.onMove(spot + step);
        options.onDrop();
      });

      // Held a little above the finger, so the finger doesn't hide where it goes.
      tag.addEventListener('pointerdown', (event) => {
        if (options.free()) carry(tag, event, 0, event.pointerType === 'touch' ? -50 : 0);
      });
      /** The flag can only be focused once it's been drawn on the road, a picture or two later. */
      const takeFocus = (tries = 20) => {
        face.focus({ preventScroll: true });
        if (document.activeElement !== face && tries) requestAnimationFrame(() => takeFocus(tries - 1));
      };
      // Pressed with a key there's no road to point at, so it goes to a middling spot and the arrows take over.
      tag.addEventListener('click', (event) => {
        if (event.detail !== 0) return options.spot() === null ? options.onPuzzled() : undefined;
        options.onMove(options.first());
        takeFocus();
      });

      canvas.addEventListener('pointerdown', (event) => {
        if (!options.free()) return;
        const s = at(event.clientX, event.clientY);
        if (s === null) return;
        options.onMove(s);
        carry(canvas, event, 0, 0);
      });
      canvas.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'mouse' && options.free() && options.spot() === null) options.onHover(at(event.clientX, event.clientY));
      });
      canvas.addEventListener('pointerleave', () => options.spot() === null && options.onHover(null));
    },
  };
}
