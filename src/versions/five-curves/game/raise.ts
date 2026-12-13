import type { Curve } from './curves';
import { pullOff } from '../page/paste';
import type { Print } from '../scene/print';
import { rgb } from '../scene/shade';
import type { Stage } from '../scene/stage';

/** How bright a colour is to the eye, as the rules for readable text count it. */
function brightness(hex: string): number {
  const c = rgb(hex), linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(c.x) + 0.7152 * linear(c.y) + 0.0722 * linear(c.z);
}
/** How much two colours stand out from each other: 4.5 is enough for small writing. */
export function contrast(a: string, b: string): number {
  const [high, low] = [brightness(a), brightness(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
/** Dark or white writing, whichever stands out more on a colour. */
export const writingOn = (hex: string, dark: string): string => (contrast(hex, '#ffffff') >= contrast(hex, dark) ? '#ffffff' : dark);

/** Hangs posters: makes the next one early, then pulls the old one off to show it. */
export function makeHanger(stage: Stage, wall: HTMLElement) {
  let early: { curve: Curve; making: Making } | null = null, used = false;

  function dress({ poster: { colours: c } }: Curve) {
    const set = (name: string, value: string) => document.documentElement.style.setProperty(name, value);
    set('--paper', c.paper);
    set('--text', c.text);
    set('--button', c.button);
    set('--button-text', c.buttonText);
    set('--sky-text', writingOn(c.sky, c.inks.dark));
    set('--chance', c.inks.chance);
    set('--hands', c.inks.hands);
    set('--band', c.inks.band);
    set('--band-text', writingOn(c.inks.band, c.inks.dark));
    set('--dark', c.inks.dark);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', c.sky);
  }
  const print = (curve: Curve) => stage.make(curve.poster, { road: curve.road, grip: curve.setup.grip, mirrored: curve.mirrored, oneWay: curve.oneWay });

  const finish = (making: Making): Print => {
    for (;;) {
      const { done, value } = making.next();
      if (done) return value;
    }
  };

  return {
    /** Make a poster now, a little between every two pictures, so hanging it later takes no time. */
    prepare(curve: Curve) {
      if (early?.curve === curve) return;
      if (early) finish(early.making).dispose();
      const mine = (early = { curve, making: print(curve) });
      const step = () => {
        if (early !== mine) return;
        const { done, value } = mine.making.next();
        // Handed out again when it's asked for.
        if (done) mine.making = ready(value);
        else setTimeout(step, 24);
      };
      step();
    },
    /** `quietly` swaps it in place, for a slider that changes the road under the car. */
    hang(curve: Curve, quietly = false) {
      const next = finish(early?.curve === curve ? early.making : print(curve));
      if (early?.curve === curve) early = null;
      if (used && !quietly) pullOff(stage.copy(), wall, stage.calm);
      used = true;
      stage.put(next);
      dress(curve);
    },
  };
}
export type Hanger = ReturnType<typeof makeHanger>;

type Making = Generator<undefined, Print, unknown>;
/** A poster that's already finished. */
function* ready(print: Print): Making {
  return print;
}
