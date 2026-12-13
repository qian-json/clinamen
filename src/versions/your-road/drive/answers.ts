/**
 * What we know about the curve on screen: where braking has to start, where the sign stands, the last way out a perfect driver was found, and
 * where it's proven nobody could. It's all worked out again when a slider moves, and only the newest answer counts.
 */
import { createSim, type LastChance, type Road } from '../../../core/sim';
import { GRIPS } from '../ui/controls';
import { units } from '../units';
import { createAsker } from './asker';
import { driveFor, spotAt, startOf, type Answer, type Question } from './brakeAt';

/** Grip below this is wet already, so there's nothing worse to warn about. */
const WET = 0.065;
/** Wait this long after a slider moved before starting the long search, in milliseconds. */
const PAUSE = 260;

/** Spots in metres along the road. Null when there's no such spot, or it isn't known yet. */
export interface Range { lastWay: number | null; hopeless: number | null }

export interface AnswersOptions {
  /** The answer is in: where braking has to start. */
  onAnswer(): void;
  /** The search is done, so the range is in. */
  onRange(): void;
}

export interface Answers {
  /** Null until the first answer for this road. After that it's the newest one, which may be a moment behind the sliders. */
  readonly now: Answer | null;
  /** True while a newer answer is on its way. */
  readonly stale: boolean;
  readonly last: LastChance | null;
  readonly range: Range;
  /** Metres before the curve where the sign would stand on wet ice. */
  readonly onWet: number | null;
  ask(road: Road, speed: number, grip: number): void;
  /** The drive the answer is about, ready to be tried from any braking spot. */
  question(): Question;
}

const UNKNOWN: Range = { lastWay: null, hopeless: null };

export function createAnswers(options: AnswersOptions): Answers {
  const sim = createSim();
  const asker = createAsker();
  let asked: { road: Road; speed: number; grip: number } | null = null;
  let answer: Answer | null = null;
  let stale = true;
  let last: LastChance | null = null;
  let range = UNKNOWN;
  let onWet: number | null = null;
  let timer = 0;

  const question = (): Question => {
    const { road, speed, grip } = asked!;
    return { road, speed, grip, slowTo: answer!.slowTo, from: startOf(road, speed, grip) };
  };

  async function search(mine: typeof asked): Promise<void> {
    while (stale && mine === asked) await new Promise((next) => setTimeout(next, 30));
    if (mine !== asked || !mine) return;
    const holding = driveFor(question(), Infinity);
    if (!holding.saved) {
      const found = await sim.lastChance(mine.road, holding, mine).catch(() => null);
      if (!found || mine !== asked) return;
      last = found;
      range = {
        lastWay: found.t === null ? null : spotAt(holding, found.t),
        hopeless: found.hopelessFrom === null ? null : spotAt(holding, found.hopelessFrom),
      };
    }
    options.onRange();
  }

  return {
    get now() {
      return answer;
    },
    get stale() {
      return stale;
    },
    get last() {
      return last;
    },
    get range() {
      return range;
    },
    get onWet() {
      return onWet;
    },
    question,
    ask(road, speed, grip) {
      if (road !== asked?.road) answer = null;
      const mine = (asked = { road, speed, grip });
      [stale, last, range, onWet] = [true, null, UNKNOWN, null];
      void asker.ask(road, speed, grip, units.now).then(async (found) => {
        if (!found || mine !== asked) return;
        [answer, stale] = [found, false];
        options.onAnswer();
        if (found.kind !== 'brake' || grip < WET) return;
        const worse = await asker.ask(road, speed, GRIPS.least, units.now);
        if (worse?.kind !== 'brake' || mine !== asked) return;
        onWet = road.curve.start - worse.sign;
      });
      clearTimeout(timer);
      timer = setTimeout(() => void search(mine), PAUSE) as unknown as number;
    },
  };
}
