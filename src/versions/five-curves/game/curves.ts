import { builtInCurve, toRoad, type BuiltInCurve } from '../../../core/road';
import { mphToMps, type Road, type Setup } from '../../../core/sim';
import { colours, type Poster } from '../scene/inks';
import type { Follow } from '../scene/shots';
import { speed } from './words';

/** One curve to judge: a real road, a speed, a surface, and the poster it's printed as. */
export interface Curve {
  id: string;
  /** Short name for the sky. */
  name: string;
  /** Full name and place, for the paper strip. */
  full: string;
  place: string;
  /** What's different this time, for the paper strip. */
  news: string;
  /** What a press means here: the last moment anyone could save it, or the moment real hands have to start. */
  asks: 'last' | 'hands';
  road: Road;
  setup: Setup;
  /** Distance along the road where the car starts, in metres. */
  from: number;
  poster: Poster;
  view: Follow;
  mirrored?: boolean;
  oneWay?: boolean;
}

interface Plan { id: string; name: string; mph: number; grip: number; lead: number; news(speed: string): string; poster: Poster; view: Follow; oneWay?: boolean }

export const ICE = 0.12, SNOW = 0.32;

/**
 * In this order on purpose: each one breaks the habit the one before it taught. The speeds spread the last
 * chances out, from about 30 to 290 feet before the bend, so no single distance or count gets you through.
 */
const PLANS: Plan[] = [
  { id: 'loveland-pass', name: 'Loveland|Pass', mph: 33, grip: ICE, lead: 7.5, news: () => '', poster: { backdrop: 'peaks', colours: colours.morning, seed: 11, trees: 0.5 }, view: { back: 25, up: 7.6, side: 1.5, ahead: 52, zoom: 1 } },
  { id: 'skyline-parkway', name: 'Duluth', mph: 33, grip: ICE, lead: 9, news: () => 'Same speed, same ice. A tighter bend.', poster: { backdrop: 'lake', colours: colours.sundown, seed: 4, trees: 0.3 }, view: { back: 24, up: 7.4, side: -1.5, ahead: 50, zoom: 1 } },
  { id: 'teton-pass', name: 'Teton|Pass', mph: 58, grip: SNOW, lead: 6.5, news: (v) => `${v} now, on packed snow.`, poster: { backdrop: 'storm', colours: colours.storm, seed: 23, trees: 0.8 }, view: { back: 25, up: 8, side: 1, ahead: 56, zoom: 1 } },
  { id: 'innerbelt-curve', name: 'Cleveland', mph: 48, grip: ICE, lead: 11, oneWay: true, news: (v) => `Back on ice. A wide bend at ${v}.`, poster: { backdrop: 'city', colours: colours.city, seed: 7, trees: 0.1 }, view: { back: 26, up: 8, side: 1.5, ahead: 60, zoom: 1 } },
  { id: 'appalachian-gap', name: 'Appalachian|Gap', mph: 29, grip: ICE, lead: 7.5, news: (v) => `Only ${v}, but it’s dark.`, poster: { backdrop: 'peaks', colours: colours.night, seed: 31, trees: 0.5 }, view: { back: 23, up: 7, side: 1.5, ahead: 52, zoom: 1 } },

  // Five more, and a question people can use: where do real hands have to start?
  { id: 'gaspe-coast', name: 'Gaspé|coast', mph: 32, grip: ICE, lead: 8.7, news: () => '', poster: { backdrop: 'coast', colours: colours.sundown, seed: 41, trees: 0.4 }, view: { back: 25, up: 7.6, side: 1.5, ahead: 50, zoom: 1 } },
  { id: 'lake-superior', name: 'Lake|Superior', mph: 46, grip: ICE, lead: 10, news: (v) => `A wide bend on ice, at ${v}.`, poster: { backdrop: 'lake', colours: colours.morning, seed: 52, trees: 0.4 }, view: { back: 25, up: 7.8, side: 1.5, ahead: 58, zoom: 1 } },
  { id: 'cabot-trail', name: 'Cabot|Trail', mph: 48, grip: SNOW, lead: 7, news: (v) => `${v} on packed snow.`, poster: { backdrop: 'storm', colours: colours.storm, seed: 63, trees: 0.8 }, view: { back: 26, up: 8, side: 1, ahead: 55, zoom: 1 } },
  { id: 'kancamagus', name: 'Kancamagus', mph: 47, grip: ICE, lead: 13.5, news: (v) => `Ice again, at ${v}.`, poster: { backdrop: 'peaks', colours: colours.city, seed: 74, trees: 0.7 }, view: { back: 26, up: 8, side: 1.5, ahead: 60, zoom: 1 } },
  { id: 'seward-highway', name: 'Seward|Highway', mph: 46, grip: ICE, lead: 9.5, news: (v) => `${v} in the dark.`, poster: { backdrop: 'coast', colours: colours.night, seed: 85, trees: 0.3 }, view: { back: 23, up: 7, side: 1.5, ahead: 56, zoom: 1 } },
];

function build(plan: Plan, set: number): Curve {
  const real: BuiltInCurve = builtInCurve(plan.id)!, road = toRoad(real), v = mphToMps(plan.mph);
  return {
    ...plan, road, full: real.name, place: real.place, news: plan.news(speed(v)), asks: set === 0 ? 'last' : 'hands', setup: { speed: v, grip: plan.grip },
    from: Math.max(0, road.curve.start - plan.lead * v), mirrored: real.leftHand,
  };
}

const built = new Map<number, Curve>();
export const FIVE = 5;
/** How many sets of five there are. */
export const setOf = (): number => PLANS.length / FIVE;
/** The curve at a place in the list. Made when first asked for. */
export function curveAt(i: number): Curve {
  let curve = built.get(i);
  if (!curve) built.set(i, (curve = build(PLANS[i], Math.floor(i / FIVE))));
  return curve;
}
