/** The places that matter in a photograph, each with its name, and the strokes of light that point them out. */
import { stateAt } from '../../../core/sim';
import { skilled } from '../exposure/facts';
import type { Colour, Spot, Strokes } from '../picture/strokes';
import { distance } from '../page/units';
import type { Show } from './show';
import type { Visit } from './types';

export type MarkName = 'person' | 'last' | 'skill' | 'late' | 'guess' | 'friend' | 'yours';

export interface Mark {
  name: MarkName;
  /** Metres before the curve. */
  before: number;
  /** What to call it, and something shorter for where that doesn't fit. */
  texts: readonly string[];
  colour: Colour;
}

const HEADLAMP: Colour = [1, 0.8, 0.56], BLINKER: Colour = [1, 0.42, 0.05], TAIL: Colour = [1, 0.09, 0.03], COLD: Colour = [0.42, 0.74, 1], MOON: Colour = [0.5, 0.64, 0.85];

/** Every mark there is to show, the most important first. */
export function marksOf(show: Show, { guess, friend, drove }: Pick<Visit, 'guess' | 'friend' | 'drove'>): Mark[] {
  const { crashes, person, last, late, room, settled, road } = show.facts, marks: Mark[] = [];
  const add = (name: MarkName, before: number | null, texts: string[], colour: Colour): void => {
    if (before !== null) marks.push({ name, before, texts, colour });
  };
  if (crashes) {
    if (person > 0 && person <= room) add('person', person, [`A person has to brake here, ${distance(person)}`, `Brake by here, ${distance(person)}`], HEADLAMP);
    // A place inside the curve has no distance before it to give, and one that's still being looked for has none yet.
    const far = settled && last !== null && last > 1.5 ? `, ${distance(last)}` : '';
    add('last', last, [`The last line that stays${far}`, `Last line${far}`], BLINKER);
  }
  // The road may be longer than the photo, but a guess can't be off the road.
  const onRoad = (before: number | null | undefined): number | null => (before == null ? null : Math.min(before, road.curve.start));
  if (guess !== null) add('guess', onRoad(guess), [`Your guess, ${distance(guess)}`, 'Your guess'], COLD);
  add('friend', onRoad(friend?.before), [friend?.name || 'Your friend'], COLD);
  if (crashes) {
    const stretch = skilled(show.facts);
    if (stretch && settled && stretch.from - stretch.to > 12) add('skill', (stretch.from + stretch.to) / 2, ['Only perfect hands'], BLINKER);
    add('late', late, ['Too late for any car'], TAIL);
  }
  if (drove) add('yours', 0, ['Your drive'], COLD);
  return marks;
}

/** Metres the lamps of the car are above the road, where a mark sits on its line. */
export const LAMP_HIGH = 0.8;

/** A spot on the road, `left` metres beside the middle of the lane. */
export function roadSpot(show: Show, before: number, left: number, high = 0.1): Spot {
  const { road } = show.exposure, at = Math.max(0, Math.min(road.n - 1.001, (road.curve.start - before) / road.ds)), i = Math.floor(at), f = at - i, psi = road.psi[i];
  return { x: road.x[i] + (road.x[i + 1] - road.x[i]) * f - Math.sin(psi) * left, y: road.y[i] + (road.y[i + 1] - road.y[i]) * f + Math.cos(psi) * left, high };
}

/** Where the car's own line passes a place. Farther back than the photo goes there's only the road. */
function onLine(show: Show, before: number): Spot {
  const { road, from } = show.exposure;
  if (before > road.curve.start - from) return roadSpot(show, before, 0);
  const { x, y, t } = show.placeAt(before);
  return { x, y, high: show.height(t) };
}

/** Spots along the line you drove yourself, in the picture as it stands. */
export function yourLine(show: Show, { drove }: Pick<Visit, 'drove'>, count: number): Spot[] {
  if (!drove) return [];
  const { whole, began } = drove, end = (whole.frames - 1) * whole.dt;
  return Array.from({ length: count }, (_, i) => {
    const t = began + ((end - began) * i) / (count - 1), { x, y } = stateAt(whole, t / whole.dt);
    return { x, y, high: show.height(t) + LAMP_HIGH };
  });
}

/** Where a mark's name points: beside the lane while the photo lies flat, on the car's own line once it stands. */
export function markSpot(show: Show, { name, before }: Mark, visit: Pick<Visit, 'drove'>): Spot {
  // Two thirds along your own line, where it has usually left the others.
  if (name === 'yours') return yourLine(show, visit, 10)[6];
  if (show.knobs.lift < 0.5) return roadSpot(show, before, -show.facts.road.lane / 2 - 0.5);
  const spot = onLine(show, before);
  return { ...spot, high: spot.high + LAMP_HIGH };
}

/** Draws the marks: a bar across the lane, a thread up to the sculpture, and the edges of the lane where only perfect hands help. */
export function drawMarks(strokes: Strokes, show: Show, marks: readonly Mark[], light: number): void {
  const { facts, knobs: { band } } = show, half = facts.road.lane / 2 + 0.3;
  for (const { before, colour, name } of marks) {
    if (name === 'skill' || name === 'yours') continue;
    const { x, y, high } = onLine(show, before), big = name === 'person' || name === 'last' ? 1 : 0.55;
    strokes.add(roadSpot(show, before, -half), roadSpot(show, before, half), colour, 2.6 * light * big, 2.4);
    if (high > 0.5) strokes.add({ x, y, high: 0.1 }, { x, y, high: high + LAMP_HIGH }, colour, 0.5 * light * big, 1.3);
  }
  const stretch = skilled(facts);
  if (!stretch || band <= 0.01) return;
  const { from, to } = stretch, steps = Math.min(40, Math.ceil((from - to) / 4));
  for (let i = 0; i < steps; i++) {
    const a = from + ((to - from) * i) / steps, b = from + ((to - from) * (i + 1)) / steps;
    for (const side of [-half, half]) strokes.add(roadSpot(show, a, side), roadSpot(show, b, side), BLINKER, 0.8 * band, 1.6);
  }
}

/** A quiet line right across the road where the curve begins. */
export const drawStart = (strokes: Strokes, show: Show, light: number): void =>
  strokes.add(roadSpot(show, 0, -show.facts.road.lane / 2 - 0.3), roadSpot(show, 0, show.facts.road.lane * 1.5 + 0.3), MOON, 0.9 * light, 1.6);
