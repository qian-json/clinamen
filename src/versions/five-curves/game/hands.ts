import type { Drove } from './driving';
import type { Parts } from './five';
import { slowEnough } from './person';
import type { Round } from './round';
import { distance, speed } from './words';
import type { Action } from '../page/paper';

type Needs = Pick<Parts, 'stage' | 'show' | 'paper'>;

/**
 * "Drive it yourself". First with the bar on the road: feel how long braking takes. Then the same road with no paint,
 * and they have to find the spot by the sign and the trees, and see afterwards how close they came.
 */
export function driveIt(parts: Needs, round: Round, next: Action, before?: Drove): void {
  const { truth, curve } = round, { stage, show, paper } = parts;
  if (!truth) return;
  const thumb = matchMedia('(pointer: coarse)').matches, limit = slowEnough(curve.road, curve.setup.grip), facts: [string, string] = [speed(limit), 'gets you round'];
  const again = { label: 'Try again', run: () => driveIt(parts, round, next, before) };
  paper.show({
    facts, size: 'loud', head: before ? 'No bar this time. Brake where you think it was.' : 'Press and hold the brake at the first bar.',
    body: thumb ? 'The car keeps its lane. Slide a thumb on the road to steer.' : 'The car keeps its lane. Space bar brakes, arrows steer.',
    main: { label: 'Brake', run: () => {}, held: show.brake },
    links: [{ label: 'Give it back', run: () => { show.letGo(); next.run(); } }],
  });
  show.takeWheel(truth, !before, {
    touched: paper.hush,
    done(drove) {
      if (before) {
        show.compare(drove);
        stage.words.say(spotSky(drove));
      }
      const main = before ? next : drove.held ? { label: 'Lose the bar', run: () => driveIt(parts, round, next, drove) } : again;
      paper.show({ facts, ...(before ? found(drove, before) : felt(drove, limit)), main, links: main === next ? [again] : [...(main === again ? [] : [again]), next] });
    },
  });
}

/** Where the brake went on, from the bar. */
const fromBar = (past: number): string => (Math.abs(past) < 2 ? 'right at the bar' : `${distance(past)} ${past < 0 ? 'before' : 'past'} the bar`);

/** After a drive with the bar on the road. */
function felt({ held, steered, past, atLast }: Drove, limit: number): { head: string; body: string } {
  if (steered) return { head: 'You steered out of your lane.', body: 'On ice a small turn goes a long way. Nudge it, then let go.' };
  if (held) return { head: past === null ? 'It stayed in its lane.' : `You braked ${fromBar(past)}, and it stayed in its lane.`, body: 'On a real road nobody paints the bar for you. Try it once without.' };
  if (past === null) return { head: 'You never braked.', body: `You have to be down to ${speed(limit)} for this bend. Hold the brake from the first bar on.` };
  return { head: atLast > limit * 1.04 ? `You were still doing ${speed(atLast)} at the last chance.` : 'It let go at the edge of the grip.', body: 'Brake sooner and keep holding. Steering can’t make up for it.' };
}

/** After one without it. */
function found({ held, steered, past, later }: Drove, before: Drove): { head: string; body: string } {
  const body = before.past === null ? 'The bar is back, next to where you braked.' : `With the bar on the road you braked ${fromBar(before.past)}.`;
  if (steered) return { head: 'You steered out of your lane.', body };
  if (past === null) return { head: 'You never braked.', body };
  // The bar leaves a second and a half to react, so a little past it is where a careful driver's brakes really come on.
  if (!held) return { head: 'Too late to get slow enough for this bend.', body };
  if (later < -1) return { head: 'It held, with road to spare.', body };
  return { head: later <= 1.5 ? 'It held, and you found the spot with nothing to show it.' : 'It held, but only just.', body };
}

const spotSky = ({ past }: Drove): string => {
  if (past === null) return 'You never|braked';
  return Math.abs(past) < 2 ? 'Right on|the bar' : `${distance(past)}|${past < 0 ? 'before' : 'past'} the bar`;
};
