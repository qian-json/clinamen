/** The site's name as it's drawn: "Clinamen", with the dot of the i as a small curve sign that has swerved off its line. notes/brand.md has the rules. */
import './wordmark.css';
import { el } from './dom';

export const NAME = 'Clinamen';

/**
 * The page's text is the plain name, once, for screen readers, copying, search engines and link previews. The drawn one is
 * all in the style sheet, with a dotless i so the sign can stand where the dot was, so it never doubles the name as text.
 */
export function wordmark(): HTMLSpanElement {
  return el('span', 'wordmark',
    el('span', { class: 'wordmark-heard' }, NAME),
    el('span', { class: 'wordmark-drawn', 'aria-hidden': 'true' }, el('span', 'wordmark-i')));
}
