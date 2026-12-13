/** When the graphics can't be drawn: a still of the photo and one plain line, instead of a black page. */
import { byId, make, makeButton } from './dom';

/** `again` adds a button that starts the page over. */
export function showStill(line: string, again = false): void {
  if (document.querySelector('.still')) return;
  const still = make('img', 'still');
  still.src = new URL('./still.jpg', import.meta.url).href;
  still.alt = 'A night road on ice. Light trails run along it, most of them white and staying in the lane, others red and leaving it at the curve.';
  byId('picture').replaceWith(still);
  document.documentElement.dataset.mode = 'still';
  byId('tags').replaceChildren();
  byId('big').textContent = '2,080 ways one drive on ice could go.';
  byId('small').textContent = line;
  byId('words').classList.remove('quiet');
  byId('acts').replaceChildren(...(again ? [makeButton('Take it again', 'main', () => location.reload())] : []));
}
