/** The print: the picture at paper size, with a white border and a caption under it. */
import type { Story } from '../story/story';
import type { Studio, ToPage } from '../picture/studio';
import type { Spot } from '../picture/strokes';
import { markSpot, marksOf, yourLine } from '../story/marks';
import { arrange, type Box } from './arrange';
import { distance, place, speed } from './units';
import { surface, whole } from './words';

/** Pixels of the picture itself. At 300 to the inch, the wide one is 15 by 10 inches. */
const WIDE = [4500, 3000] as const, TALL = [3000, 3750] as const, SMALL = 0.62;
/** Farther to the side than any paper is wide. */
const OFF_PAPER = 20000;
const PAPER = '#f5f6f7', INK = '#12161c', SOFT = '#56606c';

/** Line one is what it shows, line two what to take from it. Before the answer is out, the caption keeps quiet about it. */
function caption({ show, visit: { place: { real }, setup, guess }, answered }: Story): [string, string] {
  const { facts, exposure: { grid } } = show, where = real ? `${real.name}${real.place ? `, ${real.place}` : ''}. ` : '';
  const first = `${where}${speed(setup.speed)} on ${surface(setup.grip)}, and ${whole(grid.moments * grid.tries)} ways it could have gone.`;
  if (!answered) return [first, 'White lines stay in the lane. Red lines don’t.'];
  if (!facts.crashes) return [first, 'All the way round, with grip to spare.'];
  if (facts.last === null) return [first, 'No line stays in the lane.'];
  return [first, `A person has to brake ${distance(facts.person)} before the curve.${guess === null ? '' : ` My guess was ${place(guess)}.`}`];
}

/** The same names the page hangs on the picture, set into the paper. */
function names(c: CanvasRenderingContext2D, { show, visit, answered }: Story, toPaper: ToPage, paper: Box, unit: number): void {
  if (!answered) return;
  const stands = show.knobs.lift >= 0.5, marks = marksOf(show, visit).filter(({ name }) => name !== 'late' && name !== 'skill'), spot = { x: 0, y: 0, w: 0 };
  const find = ({ x, y, high }: Spot): { x: number; y: number; w: number } => {
    toPaper(x, y, high, spot);
    return { ...spot };
  };
  c.save();
  c.font = `400 ${unit}px "Overpass Variable", sans-serif`;
  c.textBaseline = 'middle';
  const wants = marks.flatMap((mark) => {
    const { x, y, w } = find(markSpot(show, mark, visit)), [first] = mark.texts, text = mark.name === 'yours' ? 'My drive' : mark.name === 'guess' ? first.replace('Your', 'My') : first;
    return w > 0 && x > paper.left && x < paper.right && y > paper.top && y < paper.bottom ? [{ name: mark.name, text, colour: `rgb(${mark.colour.map((part) => Math.round(255 * part ** 0.35)).join()})`, x, y, wide: [c.measureText(text).width], left: stands && show.wordsLeft }] : [];
  });
  const put = arrange(wants, {
    page: { left: paper.left + unit, right: paper.right - unit, top: paper.top + unit, bottom: paper.bottom - unit }, taken: [],
    bright: [...(stands ? show.light : []), ...yourLine(show, visit, 80)].map(find), high: unit * 1.35, away: unit * (stands ? 3.4 : 1.9),
  });
  for (const { name, text, colour, x, y } of wants) {
    const found = put.get(name);
    if (!found) continue;
    const { left, box } = found, high = (box.top + box.bottom) / 2, gap = unit * 0.5;
    // A soft dark patch behind the words, so light that passes under them doesn't strike them out.
    // Only its shadow lands on the paper, so it has no edges.
    c.shadowColor = '#05070bc0';
    c.shadowBlur = unit * 1.1;
    c.shadowOffsetX = OFF_PAPER;
    c.fillStyle = '#000';
    c.fillRect(box.left - gap - OFF_PAPER, box.top, box.right - box.left + gap * 2, box.bottom - box.top);
    c.shadowColor = 'transparent';
    c.fillStyle = c.strokeStyle = colour;
    c.lineWidth = unit * 0.06;
    c.fillText(text, box.left, high);
    c.beginPath();
    c.moveTo(left ? box.right + gap : box.left - gap, high);
    c.lineTo(left ? x - gap : x + gap, y);
    c.stroke();
  }
  c.restore();
}

export async function makePrint(studio: Studio, story: Story): Promise<{ canvas: HTMLCanvasElement; words: string }> {
  const [first, second] = caption(story), scale = studio.low || matchMedia('(pointer: coarse)').matches ? SMALL : 1;
  const [w, h] = (studio.width >= studio.height ? WIDE : TALL).map((n) => Math.round(n * scale));
  const border = Math.round(Math.min(w, h) * 0.07), foot = Math.round(border * 2.35);
  const canvas = document.createElement('canvas');
  canvas.width = w + border * 2;
  canvas.height = h + border + foot;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('No room for the print.');
  c.fillStyle = PAPER;
  c.fillRect(0, 0, canvas.width, canvas.height);
  const toPaper = await studio.print(w, h, (part, x, y) => c.putImageData(part, border + x, border + y));
  names(c, story, (x, y, high, out) => {
    toPaper(x, y, high, out);
    out.x += border;
    out.y += border;
  }, { left: border, top: border, right: border + w, bottom: border + h }, Math.min(w, h) * 0.0185);

  const write = (text: string, size: number, weight: number, colour: string, x: number, y: number, most: number): void => {
    c.fillStyle = colour;
    let fit = size;
    do c.font = `${weight} ${fit}px "Overpass Variable", sans-serif`;
    while (c.measureText(text).width > most && (fit *= 0.97) > 8);
    c.fillText(text, x, y);
  };
  const size = border * 0.36, y = border + h;
  c.textBaseline = 'alphabetic';
  write(first, size, 400, INK, border, y + border * 0.86, w);
  write(second, size, 300, SOFT, border, y + border * 1.42, w);
  if (story.visit.place.real) write('Road shape © OpenStreetMap contributors', size * 0.6, 400, SOFT, border, y + border * 1.92, w);
  return { canvas, words: `${first} ${second}` };
}
