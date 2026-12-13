import { CAR, G, metresToFeet, mpsToMph } from '../../core/sim';

/** Everything the car says. Numbers always come from the drive that just happened. */

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty'];
const inWords = (n: number) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''));

/** The rhyme along the road, one board after another. The last line stands where you end up. */
export const rhyme = (speed: number, grip: number): string[] => [
  grip < 0.45 ? 'The road\nlooks wet' : 'The road\nis clear',
  'It feels\nall right',
  `And\n${inWords(Math.round(mpsToMph(speed)))}`,
  'is slow\ntonight',
];
export const PUNCHLINE = 'Already\ncrashed';
/** What stands down the road for people who get through. */
export const ENDING = 'Made it\nhome';

/** From wet ice to dry road. Names follow the published friction ranges in the manual. */
export function surfaceName(grip: number): string {
  if (grip < 0.095) return 'Wet ice';
  if (grip < 0.2) return 'Ice';
  if (grip < 0.28) return 'Rough ice';
  if (grip < 0.42) return 'Packed snow';
  if (grip < 0.55) return 'Half cleared';
  return grip < 0.7 ? 'Wet road' : 'Dry road';
}

/** The same, as it goes after a speed: "35 mph on ice", "35 mph on a wet road". */
export const onSurface = (grip: number): string => {
  const name = surfaceName(grip).toLowerCase();
  return grip < 0.42 ? `on ${name}` : `on a ${name}${name.endsWith('road') ? '' : ' road'}`;
};

/** A spot's distance in feet, the way every sign and screen shows it. */
const printed = (metres: number): number => {
  const feet = metresToFeet(metres), step = Math.abs(feet) >= 100 ? 10 : Math.abs(feet) >= 20 ? 5 : 1;
  return Math.round(feet / step) * step;
};
/** "160 ft", kept together on one line. */
export const far = (metres: number): string => `${printed(Math.max(0, metres))}\u00a0ft`;
/** Feet between two spots, worked out from the numbers on their signs, so it always adds up. */
export const gap = (one: number, other: number): number => printed(one) - printed(other);

export const inches = (metres: number): string => {
  const whole = Math.round(metresToFeet(metres) * 12);
  return `${whole < 1 ? 'under 1' : whole}\u00a0in`;
};

/** What the perfect foot is doing. */
export function footwork({ brake }: { brake: number }, grip: number): string {
  const share = (brake * CAR.fullBrake) / (grip * G);
  return share > 0.6 ? 'Hard on the brake.' : share > 0.15 ? 'Easing off the brake.' : 'Off the brake, only steering.';
}

/** Where even an ideal car is done, as a sentence. */
export const proof = (metres: number): string => {
  const spot = metres > 1.5 ? far(metres) : metres < -1.5 ? `${far(-metres)} into the curve` : 'the start of the curve';
  return `Past ${spot}, not even an ideal car could make it.`;
};

export const beforeCurve = (metres: number): string =>
  metres > 1.5 ? `${far(metres)} before the curve` : metres < -1.5 ? `${far(-metres)} into the curve` : 'right where the curve starts';

/** A try that didn't work. Distances are in metres before the curve. */
export interface Try {
  /** Where they took over, and where they first braked. */
  from: number;
  braked: number | null;
  /** They steered hard, or let go of the brake too soon. */
  steered: boolean;
  letGo: boolean;
  last: number | null;
  hopeless: number | null;
  /** Where just holding the brake is enough. */
  brakes: number | null;
  /** They've seen the answer, so it's no secret any more. */
  known: boolean;
}

/** What went wrong, told as far as the search can honestly tell it. */
export function whatWentWrong({ from, braked, steered, letGo, last, hopeless, brakes, known }: Try): { say: string; more: string } {
  if (hopeless !== null && from <= hopeless) {
    return { say: 'Too late from there.', more: `From ${beforeCurve(from)}, not even an ideal car could make it. Go back further.` };
  }
  if (last === null || from < last) return { say: 'Too late from there.', more: `We couldn’t find a way out from ${beforeCurve(from)}. Go back a bit more.` };
  if (braked === null) return { say: 'You never braked.', more: known ? `The last chance was ${beforeCurve(last)}.` : 'You went back far enough. There was still a way from there.' };
  if (braked < last) {
    return known
      ? { say: gap(last, braked) ? `You braked ${gap(last, braked)} ft too late.` : 'You braked a touch too late.', more: `You started ${beforeCurve(braked)}. The last chance was ${beforeCurve(last)}.` }
      : { say: 'You braked too late.', more: 'You went back far enough, though. There was still a way from there.' };
  }
  if (letGo) return { say: 'You let go too soon.', more: `${brakes !== null && braked >= brakes ? 'You braked in time. ' : ''}Hold the brake until the car is slow.` };
  if (brakes === null || braked < brakes) {
    const room = brakes !== null && known && gap(brakes, braked) > 0 ? `Just braking takes ${gap(brakes, braked)} ft more.` : 'Just braking takes more room.';
    return { say: 'So close.', more: `Perfect hands could still save it from there. ${room}` };
  }
  return steered
    ? { say: 'You had the room.', more: 'Steering used up grip the brakes needed. Hold the brake and steer less.' }
    : { say: 'So close.', more: 'Brake a touch earlier.' };
}

/** Their guess against the last chance, both in metres before the curve. */
export function theGap(guess: number, last: number): string {
  const feet = gap(last, guess);
  if (feet > 12) return `Your mark is ${feet} ft too late.`;
  return feet < -12 ? `You had ${-feet} ft to spare.` : 'You got it, right on the spot.';
}
