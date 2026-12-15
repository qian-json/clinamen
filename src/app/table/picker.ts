/** Choosing your tyres and your car: three kinds of tyre, a search box, and five shapes. It stays open beside the board, so every tap shows on the sign. */
import { CAR_CREDIT, findCars, STARTERS, type BodyShape, type OwnCar } from '../../core/cars';
import { loadList } from '../../core/cars/list';
import type { TyreId } from '../../core/sim';
import { button, el, icon } from '../ui/dom';
import { createInfo } from '../ui/info';

const TYRES: readonly [TyreId, string][] = [['allSeason', 'All-season'], ['winter', 'Winter'], ['worn', 'Worn']];
/** Wait this long after a letter before looking, in ms. Looking is quick once the list is here, so this only spares fast typists. */
const PAUSE = 90;
/** Grey rows that stand in for the cars until they come. */
const WAITING = 3;
/** On a phone the keyboard comes up with the box, so the list takes the panel at once. */
const touch = matchMedia('(pointer: coarse)');

/** Side views, nose to the right: the body, and where its wheels are. */
const SIDES: Record<BodyShape, { body: string; glass: string; wheels: [number, number] }> = {
  hatch: { body: 'M9 30V21l5-10q1-2 4-2h16q3 0 5 2l7 8 10 2q4 1 4 5v4z', glass: 'M16 19l3.5-6.5H27V19zM30 19v-6.5h4.5l5.5 6.500z', wheels: [19, 49] },
  sedan: { body: 'M4 30v-7q0-3 3-3l9-1 8-7q2-2 5-2h10q3 0 5 2l8 7 11 2q3 1 3 4v5z', glass: 'M21 19l6-5q1-1 2-1h4v6zM36 19v-6h3q1 0 2 1l6 5z', wheels: [17, 53] },
  suv: { body: 'M6 30V15q0-6 6-7h24q3 0 5 2l7 8 11 2q4 1 4 5v5z', glass: 'M11 17q0-5 3-5h7v5zM24 17v-5h11q1 0 2 1l4 4z', wheels: [18, 52] },
  pickup: { body: 'M3 30V19h24V10q0-2 2-2h11q2 0 4 2l7 8 11 2q4 1 4 5v5z', glass: 'M31 18v-6h8q1 0 2 1l5 5z', wheels: [15, 55] },
  van: { body: 'M4 30V11q0-4 4-4h35q4 0 7 4l7 9 6 2q3 1 3 4v4z', glass: 'M8 17v-6h12v6zM23 17v-6h12v6zM38 17v-6h5q2 0 3 2l3 4z', wheels: [17, 53] },
};

function side(shape: BodyShape): HTMLElement {
  const { body, glass, wheels } = SIDES[shape];
  const box = el('span', 'table-side');
  box.innerHTML = `<svg viewBox="0 0 70 38" aria-hidden="true"><path class="body" d="${body}"/><path class="glass" d="${glass}"/>${wheels.map((x) => `<circle cx="${x}" cy="30" r="6"/><circle class="hub" cx="${x}" cy="30" r="2.600"/>`).join('')}</svg>`;
  return box;
}

export interface Picker {
  readonly element: HTMLDialogElement;
  open(car: OwnCar, tyres: TyreId): void;
  close(): void;
}

export interface PickerOptions {
  onCar(car: OwnCar): void;
  onTyres(tyres: TyreId): void;
  /** Someone started or stopped looking for a car, which on a phone brings up the keyboard. */
  onFinding(on: boolean): void;
}

export function createPicker({ onCar, onTyres, onFinding }: PickerOptions): Picker {
  const choice = (name: string, value: string, label: string, picture?: HTMLElement) => {
    const input = el('input', { type: 'radio', name, value });
    return { input, label: el('label', 'table-choice', input, picture, el('span', '', label)) };
  };
  const shapes = STARTERS.map((car) => ({ car, ...choice('table-shape', car.shape, car.name, side(car.shape)) }));
  const tyres = TYRES.map(([id, name]) => ({ id, ...choice('table-tyres', id, name) }));
  const search = el('input', { type: 'search', placeholder: '2019 Civic', 'aria-label': 'Find your car: year and model', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  const found = el('ul', { class: 'table-found', 'aria-label': 'Cars found' });
  const credit = el('a', { class: 'table-cars', href: CAR_CREDIT.licence, target: '_blank', rel: 'noopener' }, CAR_CREDIT.text);
  // Opens downward, away from the answer above the panel.
  const why = createInfo('Grip is mostly tires, so they move the sign most. Your car sets its shape and feel in the drive.', 'Why tires matter more', 'below');
  const close = el('button', { type: 'button', class: 'table-close', 'aria-label': 'Close' }, icon('close'));
  const stop = el('button', { type: 'button', class: 'table-close table-stop', 'aria-label': 'Stop searching' }, icon('close'));
  const choices = el('div', { class: 'table-shapes', role: 'radiogroup', 'aria-label': 'Car shape' }, ...shapes.map(({ label }) => label));
  const element = el('dialog', { class: 'table-picker', 'aria-label': 'Your tires and car', tabindex: '-1' },
    el('div', 'table-tyres', el('div', { class: 'table-tyre-choices', role: 'radiogroup', 'aria-label': 'Tires' }, ...tyres.map(({ label }) => label)), why.element, close),
    el('div', 'table-search', icon('search'), search, stop), found, choices, credit);

  function mark({ name, shape }: OwnCar): void {
    for (const { input } of shapes) input.checked = input.value === shape;
    search.value = STARTERS.some((one) => one.name === name) ? '' : name;
    credit.hidden = !search.value;
  }

  let [timer, asked] = [0, 0];
  let finding = false;
  /** The cars in the list, for Enter and the arrow keys. */
  let listed: OwnCar[] = [];
  /** While someone looks for their car, the list takes the place of everything else in the panel, which stays as big as it was. */
  function find(on: boolean): void {
    if (finding === on) return;
    finding = on;
    element.style.height = on ? `${element.offsetHeight}px` : '';
    element.classList.toggle('finding', on);
    if (!on) {
      clearTimeout(timer);
      asked++;
      listed = [];
      looking(false);
      found.replaceChildren();
      search.blur();
    }
    onFinding(on);
  }
  /** The moment a letter is typed: the cars already there fade a little, or grey rows stand in for them. */
  function looking(on: boolean): void {
    element.classList.toggle('looking', on);
    found.setAttribute('aria-busy', `${on}`);
    if (on && !listed.length) found.replaceChildren(...Array.from({ length: WAITING }, () => el('li', { class: 'table-wait', 'aria-hidden': 'true' })));
  }
  function take(car: OwnCar): void {
    mark(car);
    find(false);
    onCar(car);
  }
  async function look(): Promise<OwnCar[]> {
    clearTimeout(timer);
    const text = search.value.trim();
    const mine = ++asked;
    const cars = text.length < 2 ? [] : await findCars(text).catch(() => null);
    if (mine !== asked) return [];
    looking(false);
    listed = cars ?? [];
    if (!cars?.length) {
      found.replaceChildren(...(text.length < 2 ? [] : [el('li', { class: 'table-none', role: 'status' }, cars ? 'No match. Try the make and model, or pick a shape.' : 'Car search is down. Pick a shape.')]));
      return [];
    }
    // Each one pops in a moment after the one above it.
    found.replaceChildren(...cars.map((car, i) => el('li', { class: 'table-car', style: `--i: ${i}` }, button(car.name, '', () => take(car)))), el('li', 'table-source', CAR_CREDIT.text));
    found.scrollTop = 0;
    return cars;
  }
  search.addEventListener('focus', () => {
    // With a mouse the shapes stay until something is typed, so the panel never stands there empty.
    if (touch.matches || search.value.trim()) find(true);
    search.select();
  });
  search.addEventListener('blur', (event) => {
    // With nothing typed there's nothing to look at. The keyboard going away doesn't end a search, and neither does Tab to the button beside it, which would vanish under it.
    if (!search.value.trim() && !element.contains(event.relatedTarget as Node | null)) find(false);
  });
  search.addEventListener('input', () => {
    const text = search.value.trim();
    if (text || touch.matches) find(true);
    else return find(false);
    clearTimeout(timer);
    if (text.length < 2) {
      asked++;
      listed = [];
      looking(false);
      return found.replaceChildren();
    }
    looking(true);
    timer = window.setTimeout(look, PAUSE);
  });
  search.addEventListener('keydown', async (event) => {
    // Escape ends the search first, and only then closes the panel.
    if (event.key === 'Escape' && finding) {
      event.preventDefault();
      event.stopPropagation();
      stop.click();
      // So the next Escape closes the panel.
      return element.focus();
    }
    if (event.key === 'ArrowDown' && finding) {
      event.preventDefault();
      return found.querySelector('button')?.focus();
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const [best] = await look();
    if (best) take(best);
  });
  // Up and down walk the list, and up from the first car goes back to the box.
  found.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      return search.focus();
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const all = [...found.querySelectorAll('button')];
    const at = all.indexOf(document.activeElement as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1);
    (at < 0 ? search : all[Math.min(at, all.length - 1)])?.focus();
  });
  stop.addEventListener('click', () => {
    search.value = '';
    credit.hidden = true;
    find(false);
  });
  for (const { car, input } of shapes) input.addEventListener('change', () => {
    mark(car);
    onCar(car);
  });
  for (const { id, input } of tyres) input.addEventListener('change', () => onTyres(id));
  close.addEventListener('click', () => element.close());
  element.addEventListener('close', () => {
    why.close();
    find(false);
  });

  return {
    element,
    open(car, id) {
      // The list of cars comes before anyone types, so the first letters already find something.
      void loadList().catch(() => {});
      mark(car);
      for (const { input } of tyres) input.checked = input.value === id;
      element.show();
      // Not the search box: on a phone that would bring the keyboard up over everything.
      element.focus();
    },
    close() {
      find(false);
      if (element.open) element.close();
    },
  };
}
