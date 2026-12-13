import type { Asker } from './asker';
import { curveAt, FIVE, setOf } from './curves';
import { driveIt } from './hands';
import type { Hanger } from './raise';
import { judge, makeRound, placeAt, target, type Round, type Truth } from './round';
import type { Dare } from './share';
import type { Why } from './explain';
import type { Show } from './show';
import { tell, tellHands } from './tell';
import { skyFor, whyFor } from './why';
import { speed, surface } from './words';
import type { Paper } from '../page/paper';
import { blink } from '../page/paste';
import type { Tags } from '../page/tags';
import type { Stage } from '../scene/stage';

export interface Parts {
  stage: Stage;
  show: Show;
  paper: Paper;
  tags: Tags;
  asker: Asker;
  hanger: Hanger;
  wall: HTMLElement;
  /** Who the road's shape comes from. Hidden when it's made up. */
  credit: HTMLElement;
  score: { show(misses: number[], now: number): void };
}

/** One press, and what came of it. */
export interface Press { miss: number; made: boolean }

export const factsOf = ({ curve: { setup } }: Round): [string, string] => [speed(setup.speed), surface(setup.grip)];

/** The game: five curves, one press each. */
export function makeFive({ stage, show, paper, tags, asker, hanger, wall, score }: Parts, finish: (presses: Press[], set: number, known: { round: Round; truth: Truth }[]) => void) {
  const rounds = new Map<number, Round>(), played = new Map<number, Press[]>();
  let set = 0, index = 0, presses: Press[] = [], dare: Dare | null = null, why: Promise<Why | null> | null = null, live = false;

  const roundAt = (i: number, of = set): Round => {
    const key = of * FIVE + i;
    let round = rounds.get(key);
    if (!round) rounds.set(key, (round = makeRound(curveAt(key), asker)));
    return round;
  };
  const misses = () => presses.map((p) => p.miss);

  /** The first words of a set say what to do. After that they only say what changed. */
  function opening(curve: Round['curve'], first: boolean): { head: string; body?: string } {
    if (!first) return { head: curve.news, body: `${curve.full}, ${curve.place}` };
    const head = curve.asks === 'hands' ? 'Now it’s your hands. Press where you’d have to start slowing.' : 'Stop the car while it can still be saved.';
    if (dare) return { head, body: `${dare.from || 'A friend'} sent you these five curves${curve.asks === 'hands' ? '' : '. Press at the last moment'}.` };
    if (curve.asks === 'hands') return { head, body: 'Five new roads. Leave time to react, and brake like a person.' };
    return { head, body: matchMedia('(pointer: coarse)').matches ? 'Tap the picture at the last moment.' : 'Press at the last moment. Space bar or click.' };
  }

  function open(i: number, title?: string) {
    live = true;
    index = i;
    const round = roundAt(i), { curve } = round, first = i === 0;
    hanger.hang(curve);
    stage.words.say(title ?? curve.name, true);
    score.show(misses(), i);
    paper.show({ facts: factsOf(round), size: 'loud', ...opening(curve, first), main: { label: curve.asks === 'hands' ? 'Brake' : 'Stop', run: stop, now: true } });
    show.run(round, first, () => void press(round.leaves ?? 0, true));
    why = whyFor(round, asker);
  }

  function stop() {
    if (show.rewinding) return show.skipBack();
    const at = show.clock;
    if (at !== null) void press(at, false);
  }

  async function press(at: number, never: boolean) {
    const round = show.round!, mine = index, byHands = round.curve.asks === 'hands';
    blink(wall, stage.calm);
    paper.show({ facts: factsOf(round), head: '' });
    show.freeze();
    const truth = await round.answer;
    if (!truth || !live || index !== mine) return;
    const verdict = judge(round, truth, at, never);
    presses[index] = { miss: verdict.miss, made: verdict.made && !never };
    const onward = { label: 'Next', run: () => void (show.goBack() || explain()) };
    const links = [{ label: 'Drive it yourself', run: () => driveIt({ stage, show, paper }, round, { label: 'Next', run: () => void explain() }) }];
    await show.reveal(truth, verdict, {
      sky: skyFor(verdict.miss, verdict.never),
      tries: (count) => `${count} tries,|no way out`,
      shown() {
        if (dare) tags.add({ s: placeFor(round, truth, dare.misses[index]), n: 5.6, text: dare.from || 'Friend', look: 'friend' });
        score.show(misses(), index);
        paper.show({ facts: factsOf(round), ...tell(round, verdict), main: onward, links });
        if (index < FIVE - 1) show.cues.after(byHands ? 3.4 : 2.2, () => hanger.prepare(roundAt(index + 1).curve));
      },
      back: byHands ? undefined : () => {
        const { sky, ...words } = tellHands(round, verdict, mine === 0);
        stage.words.say(sky);
        paper.show({ facts: factsOf(round), ...words, main: onward, links });
      },
    });
  }
  /** Where somebody with this miss pressed. */
  function placeFor(round: Round, truth: Truth, miss: number): number {
    const { from, until } = target(round, truth);
    return placeAt(round.drive, (miss < 0 ? from : until) + miss);
  }

  async function explain() {
    const mine = index, reason = await Promise.race([why, new Promise<null>((r) => setTimeout(r, 2500, null))]);
    if (index !== mine || !live) return;
    if (!reason) return next();
    show.explain(reason);
    paper.show({ head: reason.say, size: 'loud', main: { label: index === FIVE - 1 ? 'Your five' : 'Next curve', run: next } });
  }

  function next() {
    if (index < FIVE - 1) return open(index + 1);
    live = false;
    played.set(set, presses);
    const [mine, which] = [presses, set];
    void all(which).then((known) => finish(mine, which, known));
  }

  /** Every curve of a set with its truth. */
  async function all(of: number): Promise<{ round: Round; truth: Truth }[]> {
    const list = await Promise.all(Array.from({ length: FIVE }, async (_, i) => ({ round: roundAt(i, of), truth: await roundAt(i, of).answer })));
    return list.filter((r): r is { round: Round; truth: Truth } => !!r.truth);
  }

  return {
    start(which: number, from: Dare | null = null, title?: string) {
      set = which % setOf();
      presses = [];
      dare = from;
      open(0, title);
    },
    /** Leaving for another part of the page. */
    stop() { live = false; },
    roundAt,
    all,
    /** The presses of a finished set. */
    played: (of: number): Press[] | undefined => played.get(of),
  };
}
export type Five = ReturnType<typeof makeFive>;
