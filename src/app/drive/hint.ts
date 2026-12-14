/** A small picture of how to drive, gone at the first touch: the arrow keys, or a thumb pulling down on a phone. */
export interface Hint {
  readonly element: SVGSVGElement;
  show(): void;
  hide(): void;
}

const key = (x: number, y: number, turn: number, name = '') =>
  `<g class="key ${name}" transform="translate(${x} ${y})"><rect x="-21" y="-21" width="42" height="42" rx="9"/><path d="M-8 4L0 -5L8 4" transform="rotate(${turn})"/></g>`;
const KEYS = key(70, 24, 0) + key(24, 70, -90) + key(70, 70, 180, 'down') + key(116, 70, 90);
const THUMB = `<circle class="rim" cx="70" cy="47" r="42"/>${[[70, 78, 180], [39, 47, -90], [101, 47, 90]].map(([x, y, turn]) => `<path d="M-6 3L0 -4L6 3" transform="translate(${x} ${y}) rotate(${turn})"/>`).join('')}<circle class="thumb" cx="70" cy="47" r="12"/>`;

export function createHint(): Hint {
  const element = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  element.setAttribute('viewBox', '0 0 140 94');
  element.setAttribute('class', 'drive-hint');
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', 'Arrow keys drive. Down brakes.');
  element.innerHTML = matchMedia('(pointer: coarse)').matches ? THUMB : KEYS;
  return {
    element,
    show: () => element.classList.add('on'),
    hide: () => element.classList.remove('on'),
  };
}
