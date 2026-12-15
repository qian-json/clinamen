/**
 * How to drive, as key caps or a thumb, with what each one does. It stays until the first touch, because the car waits
 * for that.
 */
export interface Hint {
  readonly element: SVGSVGElement;
  /** `speed` is what the gas holds, as it reads: "55 mph". */
  show(speed: string): void;
  hide(): void;
}

const key = (x: number, y: number, turn: number, name = '') =>
  `<g class="key ${name}" transform="translate(${x} ${y})"><rect x="-21" y="-21" width="42" height="42" rx="9"/><path d="M-8 4L0 -5L8 4" transform="rotate(${turn})"/></g>`;
const KEYS = key(70, 24, 0, 'up') + key(24, 70, -90) + key(70, 70, 180, 'down') + key(116, 70, 90);
const THUMB = `<circle class="rim" cx="70" cy="47" r="42"/>${[[70, 16, 0], [70, 78, 180], [39, 47, -90], [101, 47, 90]].map(([x, y, turn]) => `<path d="M-6 3L0 -4L6 3" transform="translate(${x} ${y}) rotate(${turn})"/>`).join('')}<circle class="thumb" cx="70" cy="47" r="12"/>`;
/** Where the words go: beside the gas, and under the brake. */
const WORDS = { keys: [[98, 25], [70, 108]], thumb: [[70, -4], [70, 106]] } as const;

export function createHint(): Hint {
  const element = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const thumb = matchMedia('(pointer: coarse)').matches, [gas, brake] = thumb ? WORDS.thumb : WORDS.keys;
  element.setAttribute('viewBox', thumb ? '0 -20 140 136' : '0 0 160 116');
  element.setAttribute('class', `drive-hint${thumb ? ' thumb' : ''}`);
  element.setAttribute('role', 'img');
  element.innerHTML = `${thumb ? THUMB : KEYS}<text x="${gas[0]}" y="${gas[1]}" class="${thumb ? 'middle' : ''}"></text><text x="${brake[0]}" y="${brake[1]}" class="middle">brake</text>`;
  const [holds] = element.querySelectorAll('text');
  return {
    element,
    show(speed) {
      holds.textContent = thumb ? `up: ${speed}` : speed;
      element.setAttribute('aria-label', thumb ? `Pull up to drive at ${speed}, down to brake, sideways to steer.` : `Hold the up arrow to drive at ${speed}. Down brakes, left and right steer.`);
      element.classList.add('on');
    },
    hide: () => element.classList.remove('on'),
  };
}
