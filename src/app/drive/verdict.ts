/** What the page says once the cars, or you, have shown what happens. A big line and a small one. */
import { iceName } from '../ui/controls';
import * as say from '../units';
import type { Answer } from './brakeAt';
import type { Visit } from './room';

export type Words = readonly [big: string, small: string];

export interface Outcome {
  visit: Visit;
  answer: Answer;
  /** Speed on the way in, m/s. */
  speed: number;
  grip: number;
  /** Metres before the curve: where the flag stood, the last chance, and the sign. The last two are null when there's no such spot. */
  braked: number;
  last: number | null;
  sign: number | null;
  /** A street you pass a little before the sign, and how far before the curve it is. */
  landmark: Landmark | null;
  /** Whether the same choice worked on packed snow and on a dry road. */
  snowHeld: boolean;
  dryHeld: boolean;
}

export interface Landmark { name: string; before: number }

/** "300 ft before the curve", or what to say when that would be next to nothing. */
export const spotWords = (metres: number): string => (metres < 8 ? 'right where the curve starts' : `${say.distance(metres)} before the curve`);

export function verdict(outcome: Outcome): Words {
  const { answer, speed, grip, braked, last, sign, landmark, snowHeld, dryHeld } = outcome;
  const ice = iceName(grip).toLowerCase();
  if (answer.kind === 'holds') return [`At ${say.speed(speed)} this curve holds, even on ${ice}`, "That's our model, with the same grip all the way. Go faster and find where it stops holding."];
  if (last === null || sign === null) return ["We couldn't find a spot that works here", "Our driver left the lane from every spot we tried. So there's no sign for this one. Try a little slower."];
  const late = last - braked;
  const start = landmark ? `Start at ${landmark.name}, ${say.distance(landmark.before)} out.` : `Your sign stands at ${say.distance(sign)}, with time to react.`;
  const theirs = friendLine(outcome, last);
  if (late > 1) {
    const others = snowHeld && dryHeld ? 'Snow and dry road were fine. ' : dryHeld ? 'The dry road was fine. ' : '';
    return [
      late < 5 ? `So close. A car length too late for ${ice}` : `${say.distance(late)} too late for ${ice}`,
      `${theirs || others}On ${ice}, the last chance was ${last < 8 ? 'right at the curve' : `${say.distance(last)} out`}. ${start}`,
    ];
  }
  return [late > -6 ? 'You stayed on, just barely' : `You stayed on, with ${say.distance(-late)} to spare`, `${theirs}${braked < sign - 1 ? start : `That's even sooner than your sign, at ${say.distance(sign)}.`}`];
}

/** How your friend's spot did, as long as it's still the same question. */
function friendLine({ visit, speed, grip }: Outcome, last: number): string {
  const { friend } = visit;
  if (!friend || Math.abs(visit.speed - speed) > 0.05 || Math.abs(visit.grip - grip) > 0.001) return '';
  return `${friend.from || 'Your friend'} braked ${say.distance(friend.guess)} before the curve ${friend.guess >= last - 1 ? 'and stayed on.' : 'and slid off.'} `;
}

/** After someone drove it themselves. `braked` is null when they never did, and below zero inside the curve. */
export function wheelVerdict({ stayed, deep }: { stayed: boolean; deep: boolean }, braked: number | null, last: number | null): Words {
  const when = braked === null ? 'You never touched the brake.' : braked < 0 ? 'You braked after the curve had already started.' : `You braked ${spotWords(braked)}.`;
  const soonEnough = !stayed && braked !== null && last !== null && braked >= last;
  const rest = soonEnough ? ' That was soon enough. The car still needs steering to stay in the lane.' : last === null ? '' : ` The last chance was ${last < 8 ? 'right there' : `at ${say.distance(last)}`}.`;
  return [stayed ? 'You made it round' : deep ? 'Into the snowbank' : 'Out of your lane', when + rest];
}
