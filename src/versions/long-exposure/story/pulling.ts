/** What the three strips do: another speed, another grip, another curve, and the picture follows the finger. */
import { mpsToMph, type Setup } from '../../../core/sim';
import type { Lab } from '../exposure/lab';
import { factsOf } from '../exposure/facts';
import type { Scene } from '../exposure/types';
import type { Page } from '../page/page';
import * as words from '../page/words';
import type { Slide, Studio } from '../picture/studio';
import { makeNeighbours } from './neighbours';
import { madeUp, sceneOf, standAt, type Place } from './place';
import { THREAD, type Show } from './show';
import type { StripName, Visit } from './types';

const STOPS = {
  speed: [15, 18, 20, 22, 24, 26, 28, 30, 32, 34, 37, 40, 45, 52, 60],
  grip: [0.06, 0.08, 0.095, 0.11, 0.125, 0.14, 0.165, 0.2, 0.25, 0.33, 0.45, 0.62, 0.8],
  radius: [40, 50, 60, 70, 80, 92, 106, 125, 150, 200],
};
/** How much of the land is left while the road is being bent. */
const BENDING = 0.55;
/** A photograph that has just been replaced is still melting away, so its memory is given back a little later. */
const LATER = 1500;

export interface Pulling {
  /** Starts taking photographs around this one, so the strips have something to pull through. */
  gather(slide: Slide, changed: StripName | null): void;
  forget(): void;
  pull(name: StripName, value: number): void;
  rest(name: StripName, value: number): Promise<void>;
}

export function makePulling(studio: Studio, lab: Lab, page: Page, show: Show, visit: Visit): Pulling {
  const { knobs, motion } = show;
  let pulled: StripName | null = null, quick: Slide | null = null;

  const setupAt = (name: StripName, value: number): Setup => (name === 'radius' ? visit.setup : { ...visit.setup, [name]: value });
  const placeAt = (name: StripName, value: number): Place => (name === 'radius' ? madeUp(value, visit.setup, visit.guess ?? 0) : standAt(visit.place, setupAt(name, value), visit.guess ?? 0));
  const sceneAt = (name: StripName, value: number): Scene => sceneOf(placeAt(name, value), setupAt(name, value));
  const neighbours = makeNeighbours<StripName>(lab, studio, {
    speed: { stops: STOPS.speed.map((mph) => mph / mpsToMph(1)), at: (v) => sceneAt('speed', v) },
    grip: { stops: STOPS.grip, at: (v) => sceneAt('grip', v) },
    radius: { get stops() { return visit.place.real ? [] : STOPS.radius; }, at: (v) => sceneAt('radius', v) },
  });

  function replaceQuick(next: Slide | null): void {
    const old = quick;
    quick = next;
    if (old) setTimeout(() => studio.drop(old), LATER);
  }

  const pulling: Pulling = {
    gather(slide, changed) {
      neighbours.gather(slide, { speed: visit.setup.speed, grip: visit.setup.grip, radius: visit.place.road.curve.radius }, changed);
    },
    forget: neighbours.forget,

    pull(name, value) {
      visit.untouched = 0;
      if (visit.mode !== 'look') return;
      pulled = name;
      motion.hold('t');
      if (knobs.sliced > 0) void motion.to({ sliced: 0, focus: 0, thread: THREAD }, 0.3);
      if (name === 'grip') studio.setGrip(value);
      const scene = sceneAt(name, value), pair = neighbours.between(name, value);
      // The land can't be rebuilt while the road is being bent, so it steps back and a plain strip of road bends on top of it.
      if (name === 'radius') {
        studio.bend(scene.road);
        if (knobs.place > 0.9) void motion.to({ place: BENDING }, 0.2);
      }
      // What a person needs is worked out from the strip itself. Only the light has to catch up.
      show.ask(scene, pair !== null);
      if (pair) show.between(pair.from, pair.to, pair.mix);
      page.say(words.settled(show.facts, visit.guess));
      if (pair) return;
      // Nobody has been here yet. Take quick photographs along the way and melt from one to the next.
      void lab.develop(scene, { rough: true }).then((exposure) => {
        if (!exposure || pulled !== name) return;
        const slide = studio.slide(exposure);
        replaceQuick(slide);
        void show.melt(slide, 0.28);
      });
    },

    async rest(name, value) {
      if (visit.mode !== 'look') return;
      const mine = visit.count, before = visit.place.whole;
      pulled = null;
      [visit.place, visit.setup] = [placeAt(name, value), setupAt(name, value)];
      const scene = sceneOf(visit.place, visit.setup);
      show.ask(scene);
      const exposure = await lab.develop(scene, {});
      if (!exposure || mine !== visit.count) return;
      const slide = studio.slide(exposure);
      void show.melt(slide, 0.45).then(() => pulled === null && mine === visit.count && show.exposure === exposure && show.ask(null));
      replaceQuick(null);
      if (visit.place.whole !== before) await studio.place(visit.place.whole, !visit.place.real);
      if (mine !== visit.count) return;
      void motion.to({ place: 1 }, 0.6).then(() => pulled !== 'radius' && studio.bend(null));
      if (visit.mode === 'look' && !visit.cutting) page.say(words.settled(factsOf(exposure), visit.guess));
      pulling.gather(slide, name);
    },
  };
  return pulling;
}
