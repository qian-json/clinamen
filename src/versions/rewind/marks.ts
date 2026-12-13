/** Everything the answer leaves on the road: the bars with their words, the striped stretch, and the signs beside it. */
import { brakeAt, chanceAt, momentAt, type Night } from './night';
import { TALL, type Paint } from './paint';
import type { Signs } from './signs';

type Bar = 'guess' | 'friend' | 'chance' | 'brake';

export interface Marks {
  /** The sign and its bar, moving along with the car until they're planted. */
  carry(night: Night, s: number): void;
  plant(night: Night, s: number): void;
  /** The last chance, and where a real person has to brake. Either one, or both. */
  answer(night: Night, which: { chance?: boolean; brake?: boolean }): void;
  friend(night: Night, name: string, s: number): void;
  /** How the paint looks from a car at `s`. What it has passed steps back, because it lies right under the words and buttons. */
  from(s: number): void;
  /** Leave only these, or nothing at all. */
  only(...bars: Bar[]): void;
  /** Make the signs while nothing is going on, so they don't hold anything up later. */
  prepare(): void;
}

const BARS: Bar[] = ['guess', 'friend', 'chance', 'brake'];
/** Signs closer together than this would hide each other, so one steps aside by that many metres. */
const CLOSE = 30, BESIDE = 4.5;
/** Metres of road one word may cover. */
const LONGEST = 17;
const CLEAR = 0.95, PASSED = 0.08;

export function makeMarks(paint: Paint, signs: Signs): Marks {
  const mine = signs.post('YOU'), theirs = signs.post('FRIEND');
  const at = new Map<Bar, number>();
  let striped: { from: number; to: number } | null = null;
  let seenFrom = -Infinity;

  /**
   * Letters shrink to fit before the next bar, so every bar is laid again when one of them changes. The
   * answer is seen from the place to brake, so letters farther on are stretched to read from there.
   */
  function lay({ road }: Night): void {
    const eye = at.get('brake') ?? Infinity;
    for (const [bar, s] of at) {
      const next = Math.min(...[...at.values()].filter((other) => other > s));
      paint[bar].lay(road, s, next - s, Math.min(LONGEST, Math.max(TALL, (s - eye) * 0.32)));
    }
    if (striped) paint.stripes(road, striped.from, striped.to);
    show();
  }
  function show(): void {
    for (const bar of BARS) {
      const s = at.get(bar);
      paint[bar].fade(s === undefined ? 0 : seenFrom > s + 2 ? PASSED : CLEAR);
    }
    mine.passed(seenFrom > (at.get('guess') ?? Infinity) + 2);
    theirs.passed(seenFrom > (at.get('friend') ?? Infinity) + 2);
    paint.fadeStripes(!striped || !at.has('chance') ? 0 : seenFrom > striped.to + 2 ? PASSED : 0.6);
  }

  return {
    carry(night, s) {
      mine.stand(night.road, s);
      mine.hover();
      at.set('guess', s);
      seenFrom = s;
      lay(night);
    },
    plant(night, s) {
      mine.stand(night.road, s);
      mine.plant();
      at.set('guess', s);
      lay(night);
    },
    answer(night, { chance = false, brake = false }) {
      const { answer, drive } = night;
      if (chance && answer?.t != null && answer.leavesAt !== null) {
        at.set('chance', chanceAt(night));
        striped = answer.hopelessFrom === null ? null : { from: chanceAt(night), to: momentAt(drive, Math.max(answer.t, answer.hopelessFrom)).s };
      } else if (answer) {
        at.delete('chance');
        striped = null;
      }
      // At the top of the speed dial that spot is back before the road we have even starts.
      if (brake && brakeAt(night) > 0) at.set('brake', brakeAt(night));
      else at.delete('brake');
      lay(night);
    },
    friend(night, name, s) {
      paint.friend.word(name || 'FRIEND');
      theirs.say(name || 'FRIEND');
      theirs.stand(night.road, s, Math.abs(s - (at.get('guess') ?? Infinity)) < CLOSE ? BESIDE : 0);
      theirs.plant();
      at.set('friend', s);
      lay(night);
    },
    from(s) {
      if (s === seenFrom) return;
      seenFrom = s;
      show();
    },
    only(...bars) {
      for (const bar of BARS) if (!bars.includes(bar)) at.delete(bar);
      if (!bars.includes('guess')) mine.hide();
      if (!bars.includes('friend')) theirs.hide();
      if (!bars.includes('chance')) striped = null;
      show();
    },
    prepare() {
      mine.prepare();
      theirs.prepare();
    },
  };
}
