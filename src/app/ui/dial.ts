/** The road dial: the same five pictures in the same order as on the table's board, on a strip of the same birch, with the speed knob at its end. */
import { SURFACES, type SurfaceId } from '../../core/sim/surfaces';
import { drawPicture } from '../table/model/pictures';
import { el } from './dom';

export interface Dial {
  readonly element: HTMLElement;
  value: SurfaceId;
}

/** `near` hears when a hand comes to it, a moment before it turns. */
export function createDial(first: SurfaceId, onTurn: (id: SurfaceId) => void, near: () => void, knob: HTMLElement): Dial {
  const index = (id: SurfaceId) => SURFACES.findIndex((one) => one.id === id);
  const input = el('input', { type: 'range', min: '0', max: `${SURFACES.length - 1}`, step: '1', 'aria-label': 'Road' });
  const stops = SURFACES.map(({ id, name }) => el('span', 'dial-stop', picture(id), name.toLowerCase()));
  const element = el('div', { class: 'dial' }, el('div', { class: 'dial-wood', 'aria-hidden': 'true' }, ...stops, el('span', 'dial-ring')), input, knob);

  function show(): void {
    const at = input.valueAsNumber;
    element.style.setProperty('--at', `${at}`);
    input.setAttribute('aria-valuetext', SURFACES[at].name);
  }
  input.addEventListener('input', () => {
    show();
    onTurn(SURFACES[input.valueAsNumber].id);
  });
  for (const type of ['pointerenter', 'pointerdown', 'focus']) input.addEventListener(type, near);
  input.valueAsNumber = index(first);
  show();

  return {
    element,
    get value() {
      return SURFACES[input.valueAsNumber].id;
    },
    set value(id) {
      input.valueAsNumber = index(id);
      show();
    },
  };
}

/** Painted once, sharp enough for any screen. */
function picture(id: SurfaceId): HTMLCanvasElement {
  const side = 144;
  const canvas = el('canvas', { width: `${side}`, height: `${side}` });
  drawPicture(canvas.getContext('2d')!, id, side / 2, side / 2, side / 2);
  return canvas;
}
