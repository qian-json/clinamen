/** Names and points of light pinned to places in the picture. */
import { before } from '../exposure/facts';
import { arrange, type Put, type Want } from '../page/arrange';
import type { Page, TagName } from '../page/page';
import { place } from '../page/units';
import { ASK } from '../page/words';
import type { Colour } from '../picture/strokes';
import type { Studio } from '../picture/studio';
import { drawMarks, drawStart, LAMP_HIGH, markSpot, marksOf, roadSpot, yourLine } from './marks';
import type { Show } from './show';
import type { Visit } from './types';

const WARM: Colour = [1, 0.78, 0.5], COLD: Colour = [0.42, 0.74, 1];
/** Pixels: how tall a label is, how far it stays from the spot it names, and from the edge of the page. */
const HIGH = 20, AWAY = { wide: 46, tall: 28 }, MARGIN = 14;
/** Half the width and half the length of the car, in metres. */
const HALF = [0.95, 2.4];

export interface Tags {
  /** `moved` is true once the car has been dragged from where it crashed. */
  light(visit: Visit, moved: boolean): void;
  hang(visit: Visit, moved: boolean): void;
}

export function hangTags(studio: Studio, page: Page, show: Show): Tags {
  const { tags } = page, spot = { x: 0, y: 0, w: 0 };
  let was = new Map<string, Put>();
  /** Marks are for after the answer. They come up with the light of the sculpture. */
  const shown = ({ mode }: Visit): boolean => mode === 'look' || (mode === 'reveal' && show.knobs.band > 0.02);
  const flat = (): boolean => show.knobs.lift < 0.5;
  const inView = (): boolean => spot.w > 0 && spot.x > 0 && spot.x < studio.width && spot.y > 50 && spot.y < studio.height;

  /** The car, and what to call the moment it stands at. */
  function carWant(texts: string[], left: boolean): (Want & { texts: string[] }) | null {
    const car = show.carAt(show.knobs.t), high = show.height(show.knobs.t) + 0.6, big = 1 + 1.3 * show.knobs.lift, c = Math.cos(car.psi), s = Math.sin(car.psi);
    const [wide, long] = [[-s, c], [c, s]].map(([x, y], i) => {
      studio.toPage(car.x + x * HALF[i] * big, car.y + y * HALF[i] * big, high, spot);
      return spot.x;
    });
    studio.toPage(car.x, car.y, high, spot);
    return inView() ? { name: 'car', x: spot.x, y: spot.y, left, away: Math.max(Math.abs(spot.x - wide), Math.abs(spot.x - long)) + 18, texts, wide: texts.map((text) => page.widthOf(text)) } : null;
  }

  /** The one thing to do, right above the car, or beside it where the words are in the way. */
  function ask(): void {
    const car = show.carAt(show.knobs.t), { element } = tags.ask;
    if (element.textContent !== ASK) element.textContent = ASK;
    tags.ask.place(0, 0);
    const wide = element.offsetWidth, high = element.offsetHeight;
    studio.toPage(car.x, car.y, 0.7, spot);
    const { x, y } = spot, self = { left: x - 26, right: x + 26, top: y - 16, bottom: y + 14 };
    const trail = Array.from({ length: 40 }, (_, i) => {
      const at = show.carAt((show.end * i) / 39);
      studio.toPage(at.x, at.y, 0.5, spot);
      return { x: spot.x, y: spot.y };
    });
    const find = (at: number, away: number): Put | undefined => arrange([{ name: 'ask', x, y: at, wide: [wide], left: true, away }], {
      page: { left: MARGIN + 6, right: studio.width - MARGIN, top: 56, bottom: studio.height }, taken: [...page.taken(), self], bright: trail, high, away,
    }).get('ask');
    const above = find(self.top - high * 0.75, -0.4 * wide), found = above && above.drop <= 0 ? above : find(y, 44);
    if (found) tags.ask.place(found.box.left, found.box.top);
    else tags.ask.hide();
  }

  return {
    light(visit, moved) {
      const { mode, guess } = visit, { knobs, facts } = show, { strokes } = studio;
      strokes.clear();
      const put = (which: number, metres: number | null, colour: Colour, light: number, size: number): void => {
        if (metres === null || metres > facts.room) return studio.glints.set(which, 0, 0, 0, colour, 0, 0);
        const car = show.placeAt(metres);
        studio.glints.set(which, car.x, show.height(car.t) + LAMP_HIGH, car.y, colour, light, size);
      };
      const on = shown(visit);
      put(0, on && facts.crashes ? facts.last : null, WARM, 2.2 * (1 - knobs.sliced) * knobs.tries, 54);
      put(1, on || mode === 'reveal' ? guess : null, COLD, 1.6, 44);
      if (on) drawMarks(strokes, show, marksOf(show, visit), knobs.band);
      if (on || (mode === 'guess' && moved)) drawStart(strokes, show, 1);
    },

    hang(visit, moved) {
      const tall = show.shape() === 'tall', { mode } = visit, { knobs, exposure } = show, wants: (Want & { texts: readonly string[] })[] = [], spots = new Map<string, { x: number; y: number }>();
      const cut = knobs.sliced > 0.4 && (mode === 'look' || mode === 'reveal'), outward = !flat() && show.wordsLeft;
      if (mode === 'guess' && !moved) ask();
      else tags.ask.hide();

      if (mode === 'guess' && moved) {
        const far = place(before(exposure, knobs.t)), want = carWant([far, far.split(' before')[0]], true);
        if (want) wants.push(want);
      } else if (cut && !(mode === 'reveal' && shown(visit))) {
        const { ordinary, ordinaries, perfect, perfects } = show.nearest(mode === 'look' ? visit.goal : knobs.t), want = carWant([`${ordinary + perfect} of ${ordinaries + perfects} stay`], outward);
        if (want) wants.push(want);
      }
      // While someone cuts through time, only the cut talks.
      if (shown(visit) && !(cut && mode === 'look')) {
        for (const mark of marksOf(show, visit)) {
          if (show.low && (mark.name === 'late' || mark.name === 'skill')) continue;
          const at = markSpot(show, mark, visit);
          studio.toPage(at.x, at.y, at.high, spot);
          if (!inView()) continue;
          spots.set(mark.name, { x: spot.x, y: spot.y });
          wants.push({ name: mark.name, x: spot.x, y: spot.y, left: outward, optional: mark.name === 'late' || mark.name === 'skill', ...(mark.name === 'last' && !flat() ? { away: tall ? 30 : 62 } : {}), texts: show.low ? mark.texts.slice(-1) : mark.texts, wide: (show.low ? mark.texts.slice(-1) : mark.texts).map((text) => page.widthOf(text)) });
        }
      }
      if ((shown(visit) && !cut && !show.low) || (mode === 'guess' && moved)) {
        // In the flat photo it's left of the road. Under the sculpture it's on the outer side, where the camera stands.
        const { lane, curve } = show.facts.road, at = roadSpot(show, 0, flat() || !curve.left ? lane * 1.5 + 0.4 : -lane / 2 - 0.4), texts = ['The curve starts here', 'Curve starts here', 'Curve here'];
        studio.toPage(at.x, at.y, at.high, spot);
        if (inView()) {
          if (!flat()) spots.set('start', { x: spot.x, y: spot.y });
          wants.push({ name: 'start', x: spot.x, y: spot.y + (flat() ? 0 : 22), left: flat() || outward, oneSided: flat(), away: flat() ? 12 : 24, texts, wide: texts.map((text) => page.widthOf(text)) });
        }
      }

      const bright = wants.length ? [...(flat() ? [] : show.light), ...yourLine(show, visit, 60)].map(({ x, y, high }) => {
        studio.toPage(x, y, high, spot);
        return { x: spot.x, y: spot.y };
      }) : [];
      const put = arrange(wants, {
        page: { left: MARGIN, right: studio.width - MARGIN, top: 56, bottom: studio.height - 8 }, taken: page.taken(), bright, high: HIGH, away: tall ? AWAY.tall : AWAY.wide, was,
      });
      for (const name of Object.keys(tags) as TagName[]) {
        if (name === 'ask') continue;
        const found = put.get(name), old = was.get(name);
        if (!found) tags[name].hide();
        else tags[name].hang(wants.find((one) => one.name === name)!.texts[found.wording], found, spots.get(name) ?? null, !old || old.left !== found.left || old.wording !== found.wording);
      }
      was = put;
    },
  };
}
