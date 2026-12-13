/** Everything the page says about a photograph. */
import { CAR, curveSpeedLimit, F, G, stateAt, STRIDE, type Drive, type Setup } from '../../../core/sim';
import { FRONT_SLIP, peakSlip } from '../../../core/sim/car';
import type { Facts } from '../exposure/facts';
import type { Standing } from '../story/show';
import { distance, place, seconds, speed } from './units';

export interface Saying {
  big: string;
  small: string;
}

/** What the grip slider is called out loud. */
export function surface(grip: number): string {
  if (grip < 0.075) return 'wet ice';
  if (grip < 0.17) return 'ice';
  if (grip < 0.24) return 'rough ice';
  if (grip < 0.42) return 'packed snow';
  if (grip < 0.62) return 'a wet road';
  return 'a dry road';
}
const pace = ({ speed: mps, grip }: Setup): string => `${speed(mps)} on ${surface(grip)}`;
export const whole = (n: number): string => n.toLocaleString('en-US');

export const opening = ({ setup, road }: { setup: Setup; road: { name?: string } }, lines: number, friend?: string): Saying => ({
  big: `${whole(lines)} ways this drive could have gone.`,
  small: `${road.name ? `${road.name}. ` : ''}${pace(setup)}, all in one photo. White lines stay in your lane. Red lines don’t.${friend ? ` ${friend} already guessed.` : ''}`,
});
export const ASK = 'Drag the car back to the last moment you could still save it.';
/** Said while time lifts out of the photo. */
export const lifting: Saying = { big: 'Higher up is later.', small: 'Each line is a driver who goes for the brake right there.' };
/** Next to the strips, until someone has tried it. */
export const HINT = 'Drag the light down or up to cut through time, sideways to turn it.';

/** Nothing to save, or nothing left to save. Null when there is a place to talk about. */
function outright({ crashes, last, hopeless, setup, tried }: Facts): Saying | null {
  if (!crashes) return { big: 'Nothing goes wrong here.', small: `At ${pace(setup)}, the car just goes round. Pull the speed up, or make it icier.` };
  if (last !== null) return null;
  if (hopeless) return { big: 'Already too late when the photo starts.', small: `At ${pace(setup)}, no car could stay on this stretch of road. That part is proven.` };
  return { big: 'No white lines at all.', small: `We tried ${whole(tried)} ways from the very first moment, and none worked.` };
}

const needed = (person: number): string => `You’d have to brake ${distance(person)} before the curve.`;
/** Only said when the photo can't show the spot itself. */
const farther = ({ person, room }: Facts): string => (person > room ? 'That’s farther back than this road goes. ' : '');
/** Where the car slides off slowly, the last line can start well inside the curve. Said, so nobody takes it for a place to wait for. */
function lastLine({ last, road }: Facts): string {
  if (last === null) return '';
  if (last > 1.5) return `The last line that stays starts ${distance(last)} before it.`;
  const slow = road.curve.radius > 120 ? 'It’s a wide curve and the slide is slow, so the' : 'The slide is slow here, so the';
  return `${last < -8 ? slow : 'The'} last line that stays starts ${place(last)}.`;
}

/** What a spot is good for, once it's later than where a person has to brake. */
function fromThere(guess: number, { last, late, quick }: Facts): string {
  if (quick !== null && guess >= quick) return 'From your spot, only a quick driver could save it.';
  if (guess >= last! - 1) return 'From your spot, only perfect hands could save it.';
  return late !== null && guess <= late ? 'From your spot, no car could be saved. That part is proven.' : 'From your spot, nothing we tried could save it.';
}

/** The answer, next to their guess. A guess is judged against a person first, and against perfect hands second. */
export function answer(facts: Facts, guess: number | null, friend: { name: string; before: number } | null): Saying {
  const plain = outright(facts);
  if (plain) return plain;
  const { person, setup } = facts, last = lastLine(facts), said = friend ? ` ${friend.name} said ${place(friend.before)}.` : '';
  if (guess === null) return { big: needed(person), small: `That’s a real person at ${pace(setup)}. ${farther(facts)}${last} Only perfect hands could drive it.${said}` };
  const off = person - guess;
  if (off < 3) {
    return {
      big: off > -3 ? 'That’s the spot.' : 'You’d have made it.',
      small: `At ${pace(setup)}, a real person has to go for the brake ${distance(person)} before the curve. You said ${distance(guess)}. ${last} Only perfect hands could drive it.${said}`,
    };
  }
  return { big: `${distance(off)} too late.`, small: `At ${pace(setup)}, a real person has to go for the brake ${distance(person)} before the curve. ${farther(facts)}${fromThere(guess, facts)}${said}` };
}

/**
 * While a strip is being pulled, and after. A guess stays on its spot, so it can be held against the new drive.
 * The distance a person needs is always right at once. The last line isn't named until the search has caught up.
 */
export function settled(facts: Facts, guess: number | null): Saying {
  if (facts.settled || !facts.crashes) {
    const plain = outright(facts);
    if (plain) return plain;
  }
  const off = guess === null ? null : facts.person - guess, last = facts.settled ? `${lastLine(facts)} ` : '';
  const yours = off === null ? (last ? 'Only perfect hands could drive it.' : `That’s a real person at ${pace(facts.setup)}.`) : off > 3 ? `Your spot is ${distance(off)} too late.` : 'From your spot, you’d make it.';
  return { big: needed(facts.person), small: `${farther(facts)}${last}${yours}` };
}

/** What a cut through time shows. `before` is the metres left to the curve at the moment it's cut. */
export function cut({ crashes, last, late, tried }: Facts, { t, ordinary, ordinaries, perfect, perfects }: Standing, before: number): Saying {
  const at = `${seconds(t)} in, ${place(before)}.`;
  if (crashes && late !== null && before <= late) return { big: 'Too late for any car.', small: `${at} Even an ideal car with this grip would leave the lane. That part is proven.` };
  if (crashes && (last === null || before < last - 0.1)) return { big: 'None of them stay in the lane.', small: `${at} We tried ${whole(tried)} ways in this drive, and the last one that worked started earlier.` };
  if (ordinary > 0) return { big: `${ordinary} of ${ordinaries} ordinary drivers make it from here.`, small: `They go for the brake ${at} With perfect hands, ${perfect} of ${perfects} do.` };
  return { big: 'No ordinary driver makes it from here.', small: `${perfect} of the ${perfects} with perfect hands ${perfect === 1 ? 'does' : 'do'}. ${at}` };
}

/** `keys` is false on a phone, where there are none. */
export const takeOver = (keys: boolean): Saying => ({
  big: 'Your turn.', small: `Press and pull: sideways steers, down brakes.${keys ? ' Or use the arrow keys.' : ''} Nothing moves until you do.`,
});

/** How a lost drive went through the curve: the speed it came in with, and how hard it asked the tyres to turn and to brake from there until it left the lane. 1 is the most they can do. */
function through({ road, setup }: Pick<Facts, 'road' | 'setup'>, { data, frames, dt, leftLaneAt }: Drive): { entered: number; turning: number; braking: number } | null {
  let entered: number | null = null, turning = 0, braking = 0, count = 0;
  const bend = road.curve.left ? 1 : -1, most = peakSlip(setup.grip) * FRONT_SLIP, until = leftLaneAt === null ? frames : Math.min(frames, Math.round(leftLaneAt / dt));
  for (let k = 0; k < until; k++) {
    const at = (field: number): number => data[k * STRIDE + field], u = Math.max(1, at(F.u));
    if (at(F.s) < road.curve.start) continue;
    entered ??= u;
    turning += (bend * (at(F.steer) - (at(F.v) + CAR.toFront * at(F.r)) / u)) / most;
    braking += (at(F.brake) * CAR.fullBrake) / (setup.grip * G);
    count++;
  }
  return entered === null ? null : { entered, turning: turning / count, braking: braking / count };
}

/** `keepsLeft` is true where people drive on the left. */
export function drove(about: Pick<Facts, 'road' | 'setup'>, run: Drive, stayed: boolean, keepsLeft: boolean): Saying {
  const { road, setup } = about, limit = curveSpeedLimit(road.curve.radius, setup.grip), curve = through(about, run), end = stateAt(run, run.frames - 1);
  if (stayed) {
    const stopped = Math.hypot(end.u, end.v) < 1;
    return {
      big: stopped ? 'You stopped in time.' : 'You stayed in your lane.',
      small: `${curve ? `You went into the curve at ${speed(curve.entered)}.` : `You never reached the curve. ${distance(road.curve.start - end.s)} to spare.`} Yours is the blue line.`,
    };
  }
  if (run.leftLaneAt === null) return { big: 'It spun.', small: 'Too much at once. On ice the tyres can steer or brake, and only a little of both.' };
  // Where traffic keeps right, the other lane is on your left.
  const { n, u } = stateAt(run, run.leftLaneAt / run.dt), crossed = n > 0, inside = crossed === road.curve.left;
  if (u < 3) return { big: 'You rolled out of your lane.', small: 'Slow enough, but the road turned and the car didn’t.' };
  const big = keepsLeft ? 'You left your lane.' : crossed ? (inside ? 'You crossed into the other lane.' : 'You slid into the other lane.') : inside && curve ? 'You ran off the inside edge.' : 'You slid off the road.';
  if (!curve) return { big, small: 'The curve hadn’t even started. A little steering goes a long way on ice.' };
  if (inside) return { big, small: 'You turned in harder than the curve does.' };
  if (curve.entered > limit * 1.06) return { big, small: `You went into the curve at ${speed(curve.entered)}. With this grip it holds about ${speed(limit)}.` };
  if (curve.turning > 1.1) return { big, small: 'You were slow enough, but you turned the wheel past what the ice could hold. Ease it back a little.' };
  if (curve.braking > 0.5) return { big, small: 'You were slow enough, but still braking, and that took the grip you needed to turn.' };
  if (curve.turning > 0.8) return { big, small: 'That was close. A touch slower, or turning in a bit sooner, and it holds.' };
  return { big, small: 'You were slow enough, but you didn’t turn enough.' };
}
