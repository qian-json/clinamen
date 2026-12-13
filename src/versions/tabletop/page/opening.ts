/**
 * The first few seconds. You start down on the snow next to the little car, then rise until you see the
 * whole thing is a toy. Touching anything cuts it short.
 */
import { blend } from '../model/framing';
import type { Model } from '../model/model';
import type { Story } from '../play/types';
import { beside, shotFor } from './shots';
import type { Tour } from './tour';

/** Seconds spent down by the car, and seconds to rise. */
const STAY = 0.9;
const RISE = 2.1;

/** Puts the camera down by the car before anything is drawn. Run what it gives back once the car is there to see. */
export function setOpening(model: Model, story: Story, tour: Tour): () => void {
  const page = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  story.watch(still);
  if (still || scrollY > innerHeight * 0.2) {
    page.classList.remove('opening');
    return () => {};
  }
  tour.pause(true);
  let time = 0;
  let over = false;
  let playing = false;
  model.setFrame(beside(model), 0);

  const stop = () => {
    if (over) return;
    over = true;
    page.classList.remove('opening');
    for (const name of ['pointerdown', 'keydown', 'scroll'] as const) removeEventListener(name, stop, true);
    if (story.phase !== 'driving') tour.pause(false);
  };
  for (const name of ['pointerdown', 'keydown', 'scroll'] as const) addEventListener(name, stop, true);

  model.onFrame((seconds) => {
    if (over) return false;
    if (playing) time += seconds;
    if (time > STAY + RISE * 0.9) page.classList.remove('opening');
    const t = Math.min(1, Math.max(0, (time - STAY) / RISE));
    const k = t * t * t * (t * (6 * t - 15) + 10);
    const [low, high] = [beside(model), shotFor('toy', model, story)];
    // Distance grows by the same share each moment, or the start would rush and the end would crawl.
    model.setFrame({ ...blend(low, high, k), away: low.away * (high.away / low.away) ** k }, 0);
    if (t >= 1) stop();
    return true;
  });
  return () => {
    if (over) return;
    story.watch();
    playing = true;
  };
}
