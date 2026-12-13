/** What five presses say about somebody's eye. Plain rules, worked out from their own numbers. */
import type { Press } from './five';
import { listed, seconds } from './words';

export interface Result extends Press { id: string; name: string }

/** Seconds off, on average, early or late. */
export const average = (list: { miss: number }[]): number => list.reduce((a, r) => a + Math.abs(r.miss), 0) / Math.max(1, list.length);
const farthest = (results: Result[]): Result | undefined => results.reduce<Result | undefined>((a, b) => (a && Math.abs(a.miss) >= Math.abs(b.miss) ? a : b), undefined);

/** Closer than this is nothing to talk about, in seconds. */
const SMALL = 0.45;

/**
 * The press to learn from. The late ones come first, then the ones too late for real hands. A press that came soon
 * enough for those was the safe one, however far it was from the last chance, so nobody gets told off for it.
 */
export function worstOf(results: Result[]): Result | undefined {
  const real = results.filter((r) => !r.made && Math.abs(r.miss) >= SMALL);
  return farthest(real.filter((r) => r.miss > 0)) ?? farthest(real);
}

/** Says what was counted and leaves nothing out. Five presses are too few to call it learning, so it doesn't. */
export function headline(results: Result[]): string {
  const first = average(results.slice(0, 2)), last = average(results.slice(-2)), worst = worstOf(results), most = Math.max(...results.map((r) => Math.abs(r.miss)));
  if (most < SMALL) return `All five within ${seconds(Math.max(0.1, most))}.`;
  return `First two curves: ${seconds(first)} off. Last\u00a0two:\u00a0${last.toFixed(1)}.${worst && worst.miss > 0 ? ` ${worst.name} fooled you most, ${worst.miss.toFixed(1)} late.` : ''}`;
}

/** The same yardstick for both sets: would a press have been soon enough for real hands? */
export function handsLine(now: Result[], before?: Press[]): string {
  const made = now.filter((p) => p.made), all = now.length, was = before?.filter((p) => p.made).length;
  if (was !== undefined) {
    const count = made.length === 0 ? 'None' : made.length === all ? 'All' : String(made.length);
    return `${count} of these ${all} presses came soon enough for real hands. On the first ${all} it was ${was === 0 ? 'none' : was === all ? 'all of them' : was}.`;
  }
  if (made.length === 0) return `With real hands, none of your ${all} presses came soon enough.`;
  if (made.length === all) return `All ${all} of your presses came soon enough for real hands.`;
  return made.length === 1 ? `${made[0].name} was your only press a real driver could have used.` : `A real driver could have used ${made.length} of your presses: ${listed(made.map((p) => p.name))}.`;
}

interface Lesson { wrong: string; look: string }

/**
 * What went wrong on the curve to learn from, by which curve it was. `early` is for a press before the last chance
 * that was still too late for real hands, so it says what the eye misread and never that stopping was the mistake.
 */
const BY_CURVE: Record<string, { late: Lesson; early: Lesson }> = {
  'loveland-pass': {
    late: { wrong: 'You waited for something to look wrong. On ice nothing does until it’s over.', look: 'Pick your spot before the curve sign, while the car still feels fine.' },
    early: { wrong: 'On Loveland Pass you left some room. A perfect driver could use it, and real hands needed more.', look: 'Find where the bend starts, then count back from there.' },
  },
  'skyline-parkway': {
    late: { wrong: 'You read the ice, and missed how tight the bend was.', look: 'See how quickly the far edge of the road swings across. Fast means tight, and tight means sooner.' },
    early: { wrong: 'You gave the tight bend some room, which is the right instinct. Real hands needed more.', look: 'See how quickly the far edge of the road swings across. Fast means tight.' },
  },
  'teton-pass': {
    late: { wrong: 'Packed snow grips better than ice, and you gave it too much credit.', look: 'White road runs out too, just later.' },
    early: { wrong: 'Packed snow holds better than you thought. Real hands still had to start before you pressed.', look: 'Look at the surface first. Dark and shiny is the one to fear, white and dull holds a lot more.' },
  },
  'innerbelt-curve': {
    late: { wrong: 'A wide bend looked harmless. The speed was the trap.', look: 'Read the speed before the bend. Going a little faster costs a lot more road.' },
    early: { wrong: 'The speed worried you, and it should. Real hands needed even more road.', look: 'Read the speed before the bend. Going a little faster costs a lot more road.' },
  },
  'appalachian-gap': {
    late: { wrong: 'In the dark the bend showed up late, and you waited to be sure.', look: 'Reflectors shine from far past your lights. Read the bend from them.' },
    early: { wrong: 'The dark made you careful, and real hands still had to start before you pressed.', look: 'Count the reflectors. Where they start to swing, the bend starts.' },
  },
};

type General = { late: Lesson; early: Lesson; close: Lesson };
const GENERAL: General = {
  late: { wrong: 'You keep waiting for something to look wrong. On ice nothing does until it’s over.', look: 'Decide before the curve sign, while the car still feels fine.' },
  early: { wrong: 'You left room every time, enough for a perfect driver. Real hands need more.', look: 'Pick a tree or a post well before the curve sign and be slowing by then.' },
  close: { wrong: 'Nothing fooled you by much.', look: 'On a real road, go by the other mark. The last chance only works for a perfect driver.' },
};
/** For five presses that all came soon enough. */
const SAFE: Lesson = { wrong: 'You never left it too late for a real driver.', look: 'Do the same on a road you really drive.' };

/** For the second five, where a press means "here I'd start slowing". */
const HANDS: General = {
  late: { wrong: 'You waited until the bend was close, and braking takes longer than it looks.', look: 'Pick a tree or a post well before the curve sign and be slowing by then.' },
  early: { wrong: 'You started in time on every road. On ice that costs a few seconds and nothing else.', look: 'Keep doing that.' },
  close: { wrong: 'You found the spot on almost every road.', look: 'Do the same on a road you really drive.' },
};

export function lesson(results: Result[], asks: 'last' | 'hands'): Lesson {
  const general = asks === 'hands' ? HANDS : GENERAL, worst = worstOf(results);
  if (results.every((r) => Math.abs(r.miss) < SMALL)) return general.close;
  if (!worst) return results.every((r) => r.made) ? (asks === 'hands' ? HANDS.early : SAFE) : general.close;
  const side = worst.miss > 0 ? 'late' : 'early';
  if (asks === 'hands') return worst.miss < 0.9 ? { wrong: 'You left room to brake, but not to react.', look: general.late.look } : general[side];
  const same = results.filter((r) => !r.made && Math.abs(r.miss) > 0.3 && Math.sign(r.miss) === Math.sign(worst.miss)).length;
  return same >= 4 ? general[side] : (BY_CURVE[worst.id]?.[side] ?? general[side]);
}
