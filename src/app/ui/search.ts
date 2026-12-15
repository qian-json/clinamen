/** The green sign you type your town into. */
import { isRoadName, typeAhead, type Place } from '../../core/road/places';
import { matchKnown } from '../route/known';
import type { LatLon } from '../../core/road/geo';
import { button, el, icon } from './dom';

/** Most places to show at once. */
const MOST = 6;

export interface SearchOptions {
  /** Roads to try, for someone who hasn't typed anything. */
  ideas: readonly Place[];
  /** Where they chose to look, if they did. */
  near(): LatLon | undefined;
  onPlace(place: Place): void;
}

export interface Search {
  readonly element: HTMLElement;
  /** One short line under the box. An empty one goes away. */
  say(text: string): void;
  /** A second line that stays, with who said so: the weather there, for as long as the dial goes by it. */
  sayWeather(text: string, credit?: Node): void;
  /** What the line says now. */
  readonly saying: string;
  /** The magnifying glass looks around. */
  busy: boolean;
  clear(): void;
  /** Puts a name in the box, as if it had been picked. */
  name: string;
}

export function createSearch({ ideas, near, onPlace }: SearchOptions): Search {
  const input = el('input', {
    type: 'search', id: 'town', placeholder: 'Your town or street', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'search',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'places', 'aria-autocomplete': 'list', 'aria-label': 'Find your road: town or street',
  });
  // The arrow keys walk it from the box, so Tab never stops on it, even when it scrolls.
  const list = el('ul', { id: 'places', class: 'places', role: 'listbox', 'aria-label': 'Places', tabindex: '-1' });
  list.hidden = true;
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
  const weather = el('p', { class: 'note', role: 'status' });
  const form = el('form', { class: 'search', role: 'search' }, icon('search'), input, clear);
  const element = el('div', 'search-box', form, note, weather, list);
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
      const own = matchKnown(text).places;
      const all = [...own, ...places.filter((place) => !own.some(({ name }) => name === place.name))].slice(0, MOST);
      show(foundFor ? all : ideas);
      if (hurried && all.length) return choose(0);
      hurried = false;
      // Half the towns there are have an Elm Street.
      const which = isRoadName(text) && !near() && all.filter(({ name }) => name === all[0].name).length > 1;
      say(!all.length && text.trim().length > 2 ? `Can’t find “${text.trim()}”. Try the town.` : which ? 'Add the town.' : '');
    },
    (error) => {
      hurried = false;
      element.classList.remove('busy');
      // Without the map there are still the roads that came with the page.
      show(ideas);
      say(error.message);
    },
  );

  const say = (text: string) => void (note.textContent = text);

  /** A phone's keyboard lies over the page without making it smaller, so the list ends where the keyboard begins. */
  function fitList(): void {
    const seen = window.visualViewport;
    if (seen && found.length) list.style.maxHeight = `${Math.max(84, seen.offsetTop + seen.height - list.getBoundingClientRect().top - 10)}px`;
  }
  for (const type of ['resize', 'scroll']) window.visualViewport?.addEventListener(type, fitList);

  function show(places: readonly Place[]): void {
    found = places;
    marked = -1;
    const rows = places.map((place, i) => {
      // Each one pops in a moment after the one above it.
      const item = el('li', { role: 'option', id: `place-${i}`, 'aria-selected': 'false', style: `--i: ${i}` }, el('b', '', place.name), el('span', '', place.detail));
      item.addEventListener('pointerdown', (event) => event.preventDefault());
      item.addEventListener('click', () => choose(i));
      return item;
    });
    list.replaceChildren(...rows);
    list.hidden = !rows.length;
    list.removeAttribute('aria-busy');
    fitList();
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', `${places.length > 0}`);
    input.removeAttribute('aria-activedescendant');
  }

  /** The moment there's something to look for: grey rows stand in for the places, unless some are showing already. */
  function waiting(): void {
    if (found.length) return;
    list.replaceChildren(...[0, 1].map(() => el('li', { class: 'places-wait', 'aria-hidden': 'true' })));
    list.hidden = false;
    list.setAttribute('aria-busy', 'true');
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
    // An answer still on its way would open the list again.
    ahead.stop();
    element.classList.remove('busy');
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
    // What came with the page is there before any server answers.
    const known = matchKnown(input.value).places;
    if (!input.value.trim()) show(ideas);
    else if (known.length) show(known);
    else if (input.value.trim().length > 2) waiting();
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
    const known = matchKnown(text);
    if (marked < 0 && known.sure) {
      show(known.places);
      return choose(0);
    }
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
    sayWeather: (text, credit) => weather.replaceChildren(...(text ? [text, ...(credit ? [' ', credit] : [])] : [])),
    get name() {
      return input.value;
    },
    set name(name) {
      input.value = name;
      element.classList.toggle('filled', name !== '');
    },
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
