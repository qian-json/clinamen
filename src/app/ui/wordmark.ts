/** The site's name as it's drawn: "Clinamen", with the dot of the i as a small curve sign that has swerved off its line. notes/brand.md has the rules. */
import './wordmark.css';
import { el } from './dom';

export const NAME = 'Clinamen';

/** Screen readers hear the plain name. The drawn one uses a dotless i so the sign can stand where the dot was. */
export function wordmark(): HTMLSpanElement {
  return el('span', 'wordmark',
    el('span', { class: 'wordmark-heard' }, NAME),
    el('span', { class: 'wordmark-drawn', 'aria-hidden': 'true' }, 'Cl', el('span', 'wordmark-i', 'ı'), 'namen'));
}
