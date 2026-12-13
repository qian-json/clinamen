/** What the page says about what just happened. Every number comes from the engine. */
import { curveSpeedLimit, mpsToMph } from '../../../core/sim';
import { feet, miles, seconds } from '../play/units';
import { advice } from '../play/why';
import { roadName } from '../play/weather';
import type { Story } from '../play/types';
import type { Friend } from './keep';

export interface Words {
  big: string;
  more: string;
  /** The one thing to do next, if there is one, and the quieter choices beside it. */
  main: { does: 'drive' | 'watch'; says: string } | null;
  also: { does: 'watch' | 'show' | 'deal' | 'drive'; says: string }[];
}

const tenth = (time: number): number => Math.round(Math.abs(time) * 10) / 10;

/** "55 ft before the curve", "the start of the curve" or "10 ft into the curve". */
export function where(before: number): string {
  if (Math.abs(before) < 1) return 'the start of the curve';
  return before > 0 ? `${feet(before)} before the curve` : `${feet(-before)} into the curve`;
}

/** One line about the answer as things are set now. */
export function answerLine(story: Story): string {
  const { answer, person } = story;
  if (!story.crashes) return `At ${miles(story.mph)} on this, the car gets round.`;
  if (!answer) return 'Trying every way out.';
  if (answer.t === null) return `At ${miles(story.mph)} there was no way out anywhere on the road we have.`;
  return `A perfect driver has until ${where(story.before(answer.t))}. A person needs ${feet(person)}.`;
}

/** Beside the real roads: what's on the table, and what to do with it. */
export function roadLine(story: Story): string {
  if (story.course.kind === 'bend') return 'These are real curves, at their real size. Or find one you drive.';
  const { name } = story.course.curve;
  if (story.crashes && story.stage === 'ask') return `${name}, at ${miles(story.mph)}. Pull the car back and make your guess.`;
  return `${name}. ${answerLine(story)}`;
}

/** How the latest guess went, in a few words. */
function verdict(late: number, unproven: boolean): string {
  if (Math.abs(late) < 0.15) return 'Spot on.';
  if (late > 0) return unproven ? 'So close.' : `${seconds(tenth(late))} too late.`;
  return `Saved, with ${seconds(tenth(late))} to spare.`;
}

/** While the car is in someone's hand, after the answer is out. */
function held(story: Story): Pick<Words, 'big' | 'more'> {
  const { answer, now } = story;
  const spot = `This is ${where(story.before(now))}.`;
  if (!answer) return { big: 'Trying every way out.', more: spot };
  if (answer.t !== null && now <= answer.t + 0.005) return { big: 'Still a way out.', more: `${spot} Blue threads stay in the lane.` };
  if (answer.hopelessFrom !== null && now >= answer.hopelessFrom) return { big: 'No way out from here.', more: `${spot} Solid red is proven: no car with this grip could stay in its lane.` };
  return { big: 'No way out that we could find.', more: `${spot} Stripes mean we searched and every drive left the lane. That isn’t proof.` };
}

/** How the guess compares, in a few words, next to where they really had to start. */
const guessed = ({ guess }: Story): string => (guess ? ` You guessed ${guess.before > 1 ? feet(guess.before) : where(guess.before)}.` : '');

/** After somebody has driven it. Null before that. */
function driven(story: Story, perfect: number): Pick<Words, 'big' | 'more'> | null {
  const { runs, kept, lost, sure } = story;
  if (!runs.length) return null;
  const ideal = `A perfect driver has until ${where(perfect)}.`;
  const [from, late] = [kept === null ? '' : kept > 1 ? feet(kept) : 'the curve itself', lost === null ? '' : where(lost)];
  if (kept !== null && sure) return { big: `You need about ${from}.${guessed(story)}`, more: `You got round when you started slowing ${feet(kept)} back, and not from ${late}. ${ideal}` };
  if (kept !== null && lost !== null) return { big: `Somewhere between ${feet(Math.max(0, lost))} and ${from}.`, more: `You got round from ${from}, and not from ${late}. Try a spot in between. ${ideal}` };
  if (kept !== null) return { big: `You got it round from ${from}.`, more: `Try leaving it later, until you lose it. That’s how you find your own last chance. ${ideal}` };
  const last = runs[runs.length - 1];
  return { big: advice(last.cause, last.braked), more: `${runs.length === 1 ? 'One try' : `${runs.length} tries`}, and not round yet. ${lost === null ? '' : `Starting to slow ${late} was too late. `}${ideal}` };
}

/** A line under the close-up while the answer comes out. */
export function caption({ stage, last, answer }: Story): string {
  if (stage === 'paint') return 'Now back from the crash. Red is where every way out is gone.';
  if (stage === 'found') return answer?.t == null ? 'Still nothing. The road we have starts too late.' : 'There. The first thread that stays in its lane.';
  if (stage !== 'try') return '';
  if (!last) return 'Let’s see. Each thread is one way to steer and brake from there.';
  return last.saved ? 'Blue threads stay in the lane. Dark ones don’t.' : 'Every way to steer and brake from there leaves the lane.';
}

export function say(story: Story, friend: Friend | null): Words {
  const { answer, guess, stage, phase, last, misses, person } = story;
  const drive = { does: 'drive', says: story.runs.length ? 'Drive it again' : 'Drive it yourself' } as const;
  const deal = { does: 'deal', says: 'Guess another one' } as const;
  if (!story.crashes) {
    const holds = miles(mpsToMph(curveSpeedLimit(story.road.curve.radius, story.setup.grip)));
    return { big: 'No crash.', more: `At ${miles(story.mph)} on ${roadName(story.degrees).toLowerCase()}, the car gets round. This curve holds about ${holds}.`, main: drive, also: story.course.kind === 'bend' ? [{ does: 'deal', says: 'Back to the ice' }] : [] };
  }
  switch (stage) {
    case 'ask': {
      const set = `${roadName(story.degrees)}, ${miles(story.mph)}.`;
      const from = friend && !misses.length ? (friend.before === null ? `${friend.name} sent you this curve.` : `${friend.name} has guessed on this curve. You’ll see both.`) : 'Make your guess.';
      return {
        big: story.dealt ? `${story.dealt}. Where’s the last chance now?` : 'Pull the car back to the last spot where it could still be saved. Then let go.',
        more: `${set} ${from}`,
        main: null,
        also: phase === 'rest' ? [{ does: 'watch', says: 'Watch it again' }, { does: 'show', says: 'Just show me' }] : [],
      };
    }
    case 'try':
    case 'paint':
    case 'found':
      return { big: '', more: '', main: null, also: [] };
  }
  if (!answer) return { big: 'Working it out.', more: 'Trying every way out on this road.', main: null, also: [] };
  if (answer.t === null) {
    return { big: 'There was never a way out.', more: `At ${miles(story.mph)} on this, we found no way to save it anywhere on the road we have. A person would have to start ${feet(person)} back.`, main: drive, also: [deal] };
  }

  const perfect = story.before(answer.t);
  const lastWay = `The last way out was ${seconds(tenth((answer.leavesAt ?? 0) - answer.t))} before the car left its lane.`;
  const late = guess ? guess.t - answer.t : 0;
  const close = guess ? verdict(late, guess.t < (answer.hopelessFrom ?? Infinity)) : null;
  if (stage === 'answer') return { big: close ?? `${feet(Math.abs(perfect))} ${perfect > 0 ? 'before' : 'into'} the curve.`, more: lastWay, main: null, also: [] };

  if (phase === 'held') return { ...held(story), main: null, also: [] };
  if (last && guess && last.t !== guess.t) {
    return last.saved
      ? { big: 'This one makes it.', more: 'The car is following the last blue thread. It takes perfect hands.', main: drive, also: [deal] }
      : { big: 'Too late from there.', more: `Every thread leaves the lane. ${lastWay}`, main: drive, also: [deal] };
  }
  const own = driven(story, perfect);
  if (own) return { ...own, main: drive, also: [deal] };
  // The guess stays the headline. The sign is the second thing to see, so it gets one line.
  const sign = guess && guess.before >= person ? 'That’s early enough for a person too. The yellow sign is where they’d have to start.' : `A person has to start back at the yellow sign, ${feet(person)}.`;
  if (!guess || !close) return { big: `${feet(Math.abs(perfect))} ${perfect > 0 ? 'before' : 'into'} the curve.`, more: `That’s the last way out, with perfect hands. ${sign}`, main: drive, also: [deal] };
  const [before, now] = [misses.at(-2), misses.at(-1)];
  const trend = before === undefined || now === undefined ? '' : tenth(now) < tenth(before) ? 'Closer than last time. ' : tenth(now) > tenth(before) ? 'Farther off than last time. ' : '';
  return { big: close, more: `${trend}${sign}`, main: drive, also: [deal] };
}
