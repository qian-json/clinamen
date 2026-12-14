/** The green sign you type your town into. */
import { typeAhead, type Place } from '../../core/road/places';
import type { LatLon } from '../../core/road/geo';
import { button, el, icon } from './dom';

export interface SearchOptions {
  /** Roads to try, for someone who hasn't typed anything. */
  ideas: readonly Place[];
  near(): LatLon;
  onPlace(place: Place): void;
}

export interface Search {
  readonly element: HTMLElement;
  /** One short line under the box, with an optional credit after it. An empty one goes away. */
  say(text: string, credit?: Node): void;
  /** What the line says now. */
  readonly saying: string;
  /** The magnifying glass looks around. */
  busy: boolean;
  clear(): void;
}

export function createSearch({ ideas, near, onPlace }: SearchOptions): Search {
  const input = el('input', {
    type: 'search', id: 'town', placeholder: 'Your town or street', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'search',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'places', 'aria-autocomplete': 'list', 'aria-label': 'Find your road. Type a town or a street.',
  });
  const list = el('ul', { id: 'places', class: 'places', role: 'listbox', 'aria-label': 'Places' });
  const note = el('p', { class: 'note', role: 'status' });
  const empty = () => {
    ahead.stop();
    input.value = '';
    element.classList.remove('filled', 'busy');
    say('');
    show([]);
  };
  const clear = button(icon('close'), 'search-clear', () => {
    empty();
    input.focus();
  }, 'Clear');
  const form = el('form', { class: 'search', role: 'search' }, icon('search'), input, clear);
  const element = el('div', 'search-box', form, note, list);
  let found: readonly Place[] = [];
  let marked = -1;
  /** The text the places in the list were found for. */
  let foundFor = '';
  /** Enter came before the places did. Then the first one is taken as soon as it's here. */
  let hurried = false;

  const ahead = typeAhead(
    (places, text) => {
      element.classList.remove('busy');
      foundFor = text.trim();
      show(foundFor ? places : ideas);
      if (hurried && places.length) return choose(0);
      hurried = false;
      say(!places.length && text.trim().length > 2 ? `Can’t find “${text.trim()}”. Try the town.` : '');
    },
    (error) => {
      hurried = false;
      element.classList.remove('busy');
      // Without the map there are still the roads that came with the page.
      show(ideas);
      say(error.message);
    },
  );

  const say = (text: string, credit?: Node) => note.replaceChildren(...(text ? [text, ...(credit ? [' ', credit] : [])] : []));

  function show(places: readonly Place[]): void {
    found = places;
    marked = -1;
    const rows = places.map((place, i) => {
      const item = el('li', { role: 'option', id: `place-${i}`, 'aria-selected': 'false' }, el('b', '', place.name), el('span', '', place.detail));
      item.addEventListener('pointerdown', (event) => event.preventDefault());
      item.addEventListener('click', () => choose(i));
      return item;
    });
    list.replaceChildren(...rows);
    input.setAttribute('aria-expanded', `${places.length > 0}`);
    input.removeAttribute('aria-activedescendant');
  }

  function mark(i: number): void {
    if (!found.length) return;
    marked = (i + found.length) % found.length;
    list.querySelectorAll('[role="option"]').forEach((item, k) => item.setAttribute('aria-selected', `${k === marked}`));
    input.setAttribute('aria-activedescendant', `place-${marked}`);
  }

  function choose(i: number): void {
    const place = found[i];
    hurried = false;
    if (!place) return;
    input.value = place.name;
    element.classList.add('filled');
    show([]);
    input.blur();
    say('');
    onPlace(place);
  }

  input.addEventListener('input', () => {
    hurried = false;
    say('');
    element.classList.toggle('busy', input.value.trim().length > 2);
    element.classList.toggle('filled', input.value !== '');
    ahead.input(input.value, near());
    if (!input.value.trim()) show(ideas);
  });
  input.addEventListener('focus', () => !input.value.trim() && show(ideas));
  input.addEventListener('click', () => !input.value.trim() && !found.length && show(ideas));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') mark(marked + 1);
    else if (event.key === 'ArrowUp') mark(marked - 1);
    else if (event.key === 'Escape') {
      show([]);
      input.blur();
    }
    else return;
    event.preventDefault();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (marked >= 0 || (text && text === foundFor && found.length)) return choose(Math.max(0, marked));
    // Enter with nothing typed shouldn't throw anyone onto a road they didn't pick.
    if (text.length < 3) return;
    hurried = true;
    show([]);
    if (text === foundFor || !element.classList.contains('busy')) ahead.input(text, near());
    element.classList.add('busy');
    say(`Looking for “${text}”`);
  });
  input.addEventListener('blur', () => setTimeout(() => show([]), 150));

  return {
    element, say, clear: empty,
    get saying() {
      return note.textContent ?? '';
    },
    get busy() {
      return element.classList.contains('busy');
    },
    set busy(busy) {
      element.classList.toggle('busy', busy);
    },
  };
}
