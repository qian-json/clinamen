/** What the page says, worked out from what really happened. Every number comes from the engine. */
import { brakingDistance, curveSpeedLimit } from '../../core/sim';
import { brakeAt, brakesSooner, chanceAt, momentAt, type Night } from './night';
import type { Words } from './page';
import { distanceText, secondsText, speedText, surfaceName } from './units';

export const touch = matchMedia('(pointer: coarse)').matches;
const scrollVerb = touch ? 'Swipe up' : 'Scroll';

/** "29 mph on ice" */
export const conditions = ({ setup }: Night) => `${speedText(setup.speed)} on ${surfaceName(setup.grip)}`;

/** Somebody else's sign waits on this road. */
export interface Friend { name: string; s: number }

export function opening(night: Night, friend: Friend | null): Words {
  if (friend) {
    const where = night.place ? ` on ${night.place.name}` : '';
    return { title: 'Already crashed.', text: `${friend.name || 'A friend'} planted a sign${where}. A simulated car, ${conditions(night)}. ${scrollVerb} to take it back, then plant yours.`, opening: true };
  }
  return { title: 'Already crashed.', text: `A simulated car, ${conditions(night)}. ${scrollVerb} to take it back.`, opening: true };
}

export const replayed = (night: Night): Words => ({ title: night.snowed ? 'And it’s gone.' : 'It’s in the other lane.', text: `${conditions(night)}. ${scrollVerb} to take it back.` });

/** How long before its moment a line in the rewind lasts, in film seconds. */
export const LINGER = 0.55;

/** The lines that go by during the rewind, from each true moment and a little before it. Null is silence, and the silence is on purpose. */
export function duringFilm(night: Night, t: number, start: Words): Words | null {
  const { leaves, notices, curveAt, end } = night;
  if (leaves === null || t > leaves + (end - leaves) * 0.45) return start;
  const at = (moment: number, long: number) => t <= moment + 0.02 && t > moment - long;
  if (at(leaves, Math.min(LINGER, leaves - curveAt - 0.1))) {
    return {
      title: night.crossed ? 'Here it crossed into the other lane.' : 'Here it left its lane.',
      text: notices !== null && notices < leaves - 0.05 ? `The driver let go of the gas ${secondsText(leaves - notices)} before this.` : 'The driver still had a foot on the gas.',
    };
  }
  if (at(curveAt, LINGER)) return { title: 'Here the curve began.', text: `That’s ${secondsText(leaves - curveAt)} before it left its lane.` };
  return t < 0.3 ? { title: 'And here it was just a car on a road.' } : null;
}

export const askGuess = (night: Night, friend: Friend | null): Words => ({
  title: 'Where was the last chance to save it?',
  text: `${conditions(night)}. ${touch ? 'Slide' : 'Drag'} the car back to the last moment it could still be saved.${friend ? ` Then see ${friend.name || 'your friend'}’s sign.` : ''}`,
});

export const searching: Words = { title: 'Trying every way out we can think of.' };

export function fromGuess({ saved, of }: { saved: number; of: number }): Words {
  return saved
    ? { title: saved === 1 ? `From your sign, one try in ${of} makes it.` : `From your sign, ${saved} of ${of} make it.`, text: 'Each line is one way to brake and steer. White stays in the lane.' }
    : { title: `From your sign, none of ${of} make it.`, text: 'Each line is one way to brake and steer. The red lights are where they ended up.' };
}

/** Where a moment is, against the start of the curve. */
function againstCurve(night: Night, t: number): string {
  const gap = night.curveAt - t;
  if (Math.abs(gap) < 0.1) return 'right where the curve starts';
  return gap > 0 ? `${secondsText(gap)} before the curve starts` : `${secondsText(gap)} into the curve`;
}

const nameOf = (friend: Friend) => friend.name || 'Your friend';
/** Closer than this, in metres, and a sign is right on the spot. */
const SPOT_ON = 3;

/** The last chance, and how their sign did against it. That's the question they were asked, so it's the only thing that scores. */
export function theChance(night: Night, guess: number, friend: Friend | null): Words {
  const answer = night.answer!, late = guess - chanceAt(night), gap = distanceText(late);
  const sure = answer.hopelessFrom !== null ? ' Past the stripes, even an ideal car couldn’t.' : '';
  const where = `The last chance was here, ${againstCurve(night, answer.t!)}.`;
  if (friend) {
    const theirs = friend.s - chanceAt(night), lead = Math.abs(theirs) - Math.abs(late), name = nameOf(friend);
    const title = Math.abs(lead) < 1 ? `You and ${friend.name || 'your friend'} tied.` : lead > 0 ? `You beat ${friend.name || 'your friend'}.` : `${name} beat you.`;
    return { title, text: `${where} Your sign was ${offBy(late)}. ${name}’s was ${offBy(theirs)}.` };
  }
  const tried = `${answer.tried.toLocaleString('en-US')} model drives found no later way out.${sure}`;
  if (Math.abs(late) < SPOT_ON) return { title: 'You found the last chance.', text: `${sentence(againstCurve(night, answer.t!))}. ${tried}` };
  return { title: late > 0 ? `Your sign was ${gap} too late.` : `You had ${gap} to spare.`, text: `${where} ${tried}` };
}

const offBy = (late: number) => (Math.abs(late) < SPOT_ON ? 'right on it' : `${distanceText(late)} too ${late > 0 ? 'late' : 'early'}`);

/** The same second from the low camera. Whoever planted in time hears only how calm it looked. */
export const passedBy = (late: boolean): Words => (late
  ? { title: 'You went right past it.', text: 'Nothing looked wrong.' }
  : { title: 'This is how it looked.', text: 'The last chance goes by, and nothing looks wrong.' });

/** One more thing the last chance doesn't tell you: where a person with ordinary hands has to act. */
export function theBrake(night: Night, guess: number): Words {
  const spot = `${distanceText(night.brake)} before the curve`, person = 'That’s a second to react, then firm braking.';
  if (brakesSooner(night)) return { title: 'A real person has to brake even sooner.', text: `${sentence(spot)}, farther back than we can show here. ${person}` };
  const early = brakeAt(night) - guess;
  if (early > -SPOT_ON) return { title: 'Your sign works for real people too.', text: `They have to brake by here, ${spot}. ${person}${early > SPOT_ON ? ` You left ${distanceText(early)} to spare.` : ''}` };
  return { title: 'A real person has to brake here.', text: `${sentence(spot)}. ${person} The last chance only works with perfect hands.` };
}

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);

/** True when the stored road starts too close to the curve to slow down in time at this speed. */
export function startsTooClose({ road, setup }: Night): boolean {
  return road.curve.start < 1.15 * brakingDistance(setup.speed, curveSpeedLimit(road.curve.radius, setup.grip), setup.grip) + setup.speed;
}

export function noChance(night: Night): Words {
  if (startsTooClose(night)) {
    return { title: 'There was no chance to find.', text: `The road we have starts ${distanceText(night.road.curve.start)} before this curve. At ${speedText(night.setup.speed)} on ${surfaceName(night.setup.grip)}, a real person would need about ${distanceText(night.brake)}. Try a lower speed.` };
  }
  return night.answer?.hopelessFrom === 0
    ? { title: 'There was no last chance.', text: 'It was lost before this picture starts. From here, even an ideal car couldn’t stay in the lane.' }
    : { title: 'We never found a way out.', text: `We ran ${night.answer?.tried.toLocaleString('en-US') ?? 'thousands of'} drives and none stayed in the lane, even from the start.` };
}

export const itHolds = (night: Night): Words => ({
  title: 'This time it holds.',
  text: `At ${conditions(night)}, the car stays in its lane. Try it a little faster.`,
});

/** While someone scrubs around after the answer. */
export function fromHere(night: Night, t: number, count: { saved: number; of: number }): Words {
  const title = count.saved === 0 ? 'From here, none of them make it.' : count.saved === 1 ? 'From here, one line makes it.' : `From here, ${count.saved} of ${count.of} make it.`;
  return { title, text: `${sentence(againstCurve(night, t))}. Each line is one way a person could try.` };
}

export const handOver: Words = {
  title: 'You have the wheel.',
  text: touch
    ? 'Press and pull. Sideways steers, down brakes. The ring is all the grip there is.'
    : 'Arrow keys steer and brake, or press and pull with the mouse. The ring is all the grip there is. Time waits until you move.',
};

/** How a drive went wrong: what it did at the curve, against what the curve can hold. */
export interface Slip {
  /** Speed going into the curve, or null when it left the lane before getting there. */
  entry: number | null;
  /** It left on the inside of the curve. */
  inside: boolean;
  /** It turned right round without leaving the lane. */
  spun: boolean;
}

export function driveLost(night: Night, from: number, { entry, inside, spun }: Slip): Words {
  const last = night.answer?.t ?? null, title = 'Out of the lane.';
  if (last !== null && from > last + 0.05) return { title, text: 'You started after the last chance. Nobody we tried could save it from there.' };
  if (spun) return { title: 'It spun.', text: 'The back slid out and came round. Turn less while you brake, and stay inside the ring.' };
  if (entry === null) return { title, text: 'It left the lane before the curve started. Keep it straight while you brake, then turn.' };

  const went = `You went into the curve at ${speedText(entry)}`, holds = curveSpeedLimit(night.road.curve.radius, night.setup.grip);
  if (inside) return { title, text: `${went} and cut it too tight. Let the wheel out sooner.` };
  if (!tooFast(night, { entry, inside, spun })) return { title, text: `${went}, slow enough to make it. Start turning a little sooner, and stay inside the ring.` };

  let next = 'Brake longer while the road is straight.';
  if (neverBraked(night, { entry, inside, spun })) next = touch ? 'Pull down to brake first.' : 'The down arrow is the brake.';
  else if (last !== null && from > last - 0.3) next = 'From the last chance it takes a near perfect drive. A second earlier, you have room.';
  return { title, text: `${went}. This one holds about ${speedText(holds)}. ${next}` };
}

/** It left on the outside because it was still going faster than the curve can hold. */
export const tooFast = ({ road, setup }: Night, { entry, inside, spun }: Slip): boolean =>
  entry !== null && !inside && !spun && entry > curveSpeedLimit(road.curve.radius, setup.grip) * 1.04;

/** Still within a couple of miles an hour of the speed they were given. */
export const neverBraked = ({ setup }: Night, { entry }: Slip): boolean => entry !== null && entry > setup.speed - 1;

export function driveSaved(night: Night, from: number, entry: number): Words {
  const last = night.answer?.t ?? null;
  const first = momentAt(night.drive, night.curveAt).u;
  const when = last === null || Math.abs(from - last) < 0.15 ? '' : from < last ? ` You had ${secondsText(last - from)} more than the last chance.` : '';
  return { title: 'You kept it on the road.', text: `You went into the curve at ${speedText(entry)}. The first time, it was ${speedText(first)}.${when}` };
}

export const showingWay: Words = { title: 'One that makes it.', text: 'This is the last way out the search found. It brakes early, then uses the whole lane. It’s what the car could still do, not a driving lesson.' };

/** The two places that matter, while the sliders move. */
export function tuned(night: Night, rough: boolean): Words {
  if (night.leaves === null) return { title: 'The car makes it round.', text: `At ${conditions(night)}, it stays in its lane.` };
  const { answer, brake } = night;
  if (answer?.t === null && !rough) return noChance(night);
  const title = `Brake ${distanceText(brake)} before the curve.`, person = 'That’s a second to react, then firm braking.';
  if (!answer || answer.t === null) return { title, text: `${person} Looking for the last chance.` };
  const gap = night.road.curve.start - chanceAt(night), chance = gap > 1 ? `${distanceText(gap)} before the curve` : gap > -1 ? 'right at the curve' : `${distanceText(gap)} into the curve`;
  return { title, text: `${person} With perfect hands, the last chance is ${chance}.${brakesSooner(night) ? ' The place to brake is farther back than we can show here.' : ''}` };
}

export const askPace = (name: string): Words => ({ title: name, text: 'How fast do you take it? Set your speed and the road, then let it run.' });
