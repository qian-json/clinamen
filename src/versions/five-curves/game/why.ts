import { brakingDistance, mphToMps } from '../../../core/sim';
import type { Asker } from './asker';
import { curveAt, ICE, type Curve } from './curves';
import { makeRound, placeAt, type Round } from './round';
import { REACH, type Why } from './explain';
import { distance, seconds, speed } from './words';

const DRY = 0.8;

const chanceOf = async (round: Round): Promise<number | null> => {
  const truth = await round.answer;
  return truth?.t == null ? null : placeAt(round.drive, truth.t);
};
/** The same road at another speed or on another surface. Starts far enough back to still have a chance. */
const variant = (curve: Curve, setup: Curve['setup'], lead: number): Curve => ({ ...curve, setup, from: Math.max(0, curve.road.curve.start - lead * setup.speed) });

/** The reason behind one of the five. The other curves say theirs in a line, with the verdict. */
export async function whyFor(round: Round, asker: Asker): Promise<Why | null> {
  const { curve } = round, { start } = curve.road.curve, { speed: v, grip } = curve.setup, truth = await round.answer;
  if (truth?.t == null) return null;
  const chance = placeAt(round.drive, truth.t);

  if (curve.id === 'loveland-pass') {
    const at = placeAt(round.drive, truth.hands.from), dry = brakingDistance(v, 0, DRY), ice = brakingDistance(v, 0, grip);
    return {
      sky: `${Math.round(ice / dry)} times|as long`, braking: true,
      say: `Full brakes at ${speed(v)}. A dry road stops you in ${distance(dry)}. This ice takes ${distance(ice)}.`,
      bars: [{ from: at, to: at + ice, ink: 'band', text: 'This ice' }, { from: at, to: at + dry, ink: 'hands', text: 'Dry road' }],
    };
  }
  if (curve.id === 'skyline-parkway') {
    const other = curveAt(0), was = await chanceOf(makeRound(other, asker));
    if (was === null) return null;
    const then = other.road.curve.start - was, now = start - chance;
    return {
      sky: `${distance(now - then)}|sooner`,
      say: 'Same speed, same ice. The tighter bend takes your last chance away sooner.',
      bars: [{ from: start, to: start - now, ink: 'band', text: 'This bend' }, { from: start, to: start - then, ink: 'hands', text: 'The one before' }],
    };
  }
  if (curve.id === 'teton-pass') {
    const icy = await chanceOf(makeRound(variant(curve, { speed: v, grip: ICE }, 14), asker));
    if (icy === null) return null;
    return {
      sky: `${distance(chance - icy)}|sooner`, grip: ICE,
      say: `Now freeze the same road. Snow has ${(grip / ICE).toFixed(1)} times the grip of ice, and this is what the difference costs.`,
      bars: [{ from: start, to: icy, ink: 'chance', text: 'On ice' }, { from: start, to: chance, ink: 'hands', text: 'On snow' }],
    };
  }
  if (curve.id === 'innerbelt-curve') {
    const slower = [mphToMps(36), mphToMps(42)], places = await Promise.all(slower.map((s) => chanceOf(makeRound(variant(curve, { speed: s, grip }, 9), asker))));
    const [low, middle] = places;
    if (low === null || middle === null) return null;
    return {
      sky: `${Math.round((start - chance) / (start - low))} times|as far`,
      say: `A wide bend looks easy. Going ${speed(v)} in place of ${speed(slower[0])}, you have to act that much farther back.`,
      bars: [{ from: start, to: chance, ink: 'band', text: speed(v) }, { from: start, to: middle, ink: 'hands', text: speed(slower[1]) }, { from: start, to: low, ink: 'pale', text: speed(slower[0]) }],
    };
  }
  if (curve.id === 'appalachian-gap') {
    const hands = placeAt(round.drive, truth.hands.from);
    return {
      sky: 'Lights are|too late', bars: [],
      say: `Your headlights find the bend from ${distance(REACH)} away. Real hands have to start ${seconds((start - REACH - hands) / v)} before that.`,
      flags: [{ s: hands, text: 'Real hands', look: 'hands' }, { s: start, text: 'Curve starts', look: 'chance' }], reach: start - hands + 8,
    };
  }
  return null;
}

/** What the sky says about a press. After the line break is a shorter way to say it on a tall screen. */
export const skyFor = (miss: number, never: boolean): string => {
  if (never) return 'You let|it go';
  if (miss === 0) return 'Right|on it';
  const way = miss < 0 ? 'early' : 'late';
  return `${seconds(miss)} ${way}\n${Math.abs(miss).toFixed(1)} s|${way}`;
};
