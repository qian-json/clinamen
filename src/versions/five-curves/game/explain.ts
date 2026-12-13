import type { Cues } from './cues';
import { timeAt, type Round } from './round';
import { barMiddle, type Bar } from '../scene/road';
import { moment, survey } from '../scene/shots';
import { blankCar, type Stage } from '../scene/stage';
import type { Sound } from '../page/sound';
import type { Tags } from '../page/tags';
import { STRIDE } from '../../../core/sim';

/** How far the drawn headlights reach, metres. */
export const REACH = 40;

/** One quiet reason, drawn on the road that was just driven. */
export interface Why {
  /** For the paper, and for the sky. */
  say: string;
  sky: string;
  /** Solid bars next to each other, with a flag at the end of each. */
  bars: (Omit<Bar, 'grown'> & { text: string })[];
  /** The car brakes to a stop along the first bar, and the others grow in step with it. */
  braking?: boolean;
  /** Named spots without a bar. */
  flags?: { s: number; text: string; look: 'hands' | 'chance' }[];
  /** The road's grip at the end, when the reason is about the surface. */
  grip?: number;
  /** Headlights reach this far at the end, when it's about the dark. */
  reach?: number;
}

/** Draws reasons: solid bars side by side on the same road, for a distance you can compare by eye. */
export function makeExplain(stage: Stage, cues: Cues, tags: Tags, sound: Sound) {
  const car = blankCar(), spot = { x: 0, y: 0, psi: 0 }, soft = (t: number): number => 1 - (1 - t) ** 3;

  /** Stands the car on the road somewhere, also beside its lane. */
  function park(s: number, n: number, braking = false) {
    const { x, y, psi } = stage.print!.line.at(s, n, spot);
    stage.pose(Object.assign(car, { s, n, x, y, psi, u: 0, v: 0, r: 0, steer: 0, brake: braking ? 1 : 0 }));
  }

  return ({ sky, bars, braking, flags = [], grip, reach }: Why, { curve, drive }: Round, side: number) => {
    const { surface, line, poster } = stage.print!, drawn: Bar[] = bars.map((bar) => ({ ...bar, grown: 0 }));
    stage.words.say(sky);
    surface.bars([]);
    const places = [...bars.flatMap((b) => [b.from, b.to]), ...flags.map((f) => f.s)], near = Math.min(...places), far = Math.max(...places);
    stage.shoot(survey(line, near, far, side, stage.size, 0.24), 1.2);
    if (bars.length) park(near - 3, barMiddle(0, bars.length));
    else {
      const at = timeAt(drive, near);
      stage.pose(moment(drive, at, car, STRIDE));
      stage.setTime(at);
    }

    const longest = Math.max(...bars.map((b) => Math.abs(b.to - b.from)), 1), long = 2.6;
    bars.forEach((bar, k) => {
      // Braking, every bar takes its own share of the time. Otherwise they follow one another.
      const share = Math.sqrt(Math.abs(bar.to - bar.from) / longest), over = braking ? long * share : 0.7, at = braking ? 1 : 0.9 + k * 0.75, middle = barMiddle(k, bars.length);
      cues.slide(at, over, (x) => {
        drawn[k].grown = braking ? 1 - (1 - x) ** 2 : soft(x);
        surface.bars(drawn);
        if (braking && k === 0) park(bar.from + (bar.to - bar.from) * drawn[k].grown, middle, x < 1);
      });
      cues.at(at + over * (braking ? 1 : 0.6), () => {
        sound.paint();
        // Each flag in the colour of its bar.
        tags.add({ s: bar.to, n: middle, text: bar.text, look: bar.ink === 'band' ? 'you' : bar.ink === 'hands' ? 'hands' : 'chance' });
      });
    });
    flags.forEach(({ s, text, look }, k) => cues.at(0.85 + k * 0.7, () => tags.add({ s, n: k % 2 ? -2.6 : 2.6, text, look })));
    const { uReach } = stage.shade.uniforms, from = curve.setup.grip;
    if (grip) cues.slide(1.6, 1.4, (k) => {
      surface.grip = from + (grip - from) * k;
      stage.shade.freeze(poster.colours, k);
    });
    if (reach) cues.slide(1.9, 1.8, (k) => (uReach.value = REACH + (reach - REACH) * k * k));
  };
}
