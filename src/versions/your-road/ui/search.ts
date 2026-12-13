/** The green sign you type your town into. */
import { typeAhead, type Place } from '../../../core/road/places';
import type { LatLon } from '../../../core/road/geo';
import { button, el, icon } from './dom';

/** Something to pick before anything is typed. */
export interface Idea {
  name: string;
  detail: string;
  /** Its yellow sign, as svg. */
  sign: string;
  choose(): void;
}

export interface SearchOptions {
  ideas: readonly Idea[];
  near(): LatLon;
  onPlace(place: Place): void;
}

export interface Search {
  readonly element: HTMLElement;
}

export function createSearch({ ideas, near, onPlace }: SearchOptions): Search {
  const input = el('input', {
    type: 'search', id: 'town', placeholder: 'Town, street or pass', autocomplete: 'off', autocapitalize: 'words', spellcheck: 'false', enterkeyhint: 'search',
    role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'places', 'aria-autocomplete': 'list', 'aria-label': 'Find your road. Type a town, a street or a pass.',
  });
  const list = el('ul', { id: 'places', class: 'places', role: 'listbox', 'aria-label': 'Places' });
  const note = el('p', { class: 'search-note', role: 'status' });
  const clear = button(icon('close'), 'search-clear', () => {
    input.value = '';
    element.classList.remove('filled');
    show(ideas);
    input.focus();
  }, 'Clear');
  const form = el('form', { class: 'search', role: 'search' }, icon('search'), input, clear);
  const element = el('div', 'search-box', form, list, note);
  let found: readonly (Place | Idea)[] = [];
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
      note.textContent = !places.length && text.trim().length > 2 ? `Nothing found for "${text.trim()}". Try the town name.` : '';
    },
    (error) => {
      hurried = false;
      element.classList.remove('busy');
      note.textContent = '';
      // Without the map there are still the roads that came with the page.
      show(ideas, error.message);
    },
  );

  const isIdea = (one: Place | Idea): one is Idea => 'choose' in one;

  function show(places: readonly (Place | Idea)[], head = 'Or try a road we already have'): void {
    found = places;
    const own = places.length > 0 && isIdea(places[0]);
    list.classList.toggle('ideas', own);
    marked = -1;
    const rows = places.map((place, i) => {
      const item = el('li', { role: 'option', id: `place-${i}`, 'aria-selected': 'false' }, el('b', '', place.name), el('span', '', place.detail));
      if (isIdea(place)) item.insertAdjacentHTML('afterbegin', place.sign);
      item.addEventListener('pointerdown', (event) => event.preventDefault());
      item.addEventListener('click', () => choose(i));
      return item;
    });
    list.replaceChildren(...(own ? [el('li', { class: 'ideas-head', role: 'presentation' }, head)] : []), ...rows);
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
    input.value = isIdea(place) ? '' : place.name;
    element.classList.toggle('filled', input.value !== '');
    show([]);
    input.blur();
    note.textContent = '';
    if (isIdea(place)) place.choose();
    else onPlace(place);
  }

  input.addEventListener('input', () => {
    hurried = false;
    note.textContent = '';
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
    else if (event.key === 'Escape') show([]);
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
    note.textContent = `Looking for "${text}"`;
  });
  input.addEventListener('blur', () => setTimeout(() => show([]), 150));

  return { element };
}
