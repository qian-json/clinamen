import { toRoad, type RealCurve } from '../../../core/road';
import { extendBack, findCrash, kmhToMps, makeCurve, mphToMps, type Road } from '../../../core/sim';
import type { Curve } from './curves';
import { factsOf, type Parts } from './five';
import { driveIt } from './hands';
import { handsFor } from './person';
import { judge, makeRound, placeAt, timeAt, type Round, type Truth } from './round';
import { startSky, tell } from './tell';
import { skyFor } from './why';
import { distance, fromCurve, shortDistance, speed, surface, units } from './words';
import { make } from '../page/dom';
import { openFinder } from '../page/finder';
import { blink } from '../page/paste';
import { slider } from '../page/slider';
import { colours, type Poster } from '../scene/inks';
import { survey } from '../scene/shots';

/** Road in front of the bend, enough to slow down from nearly any speed on the slider. Short roads get a straight piece added. */
const LEAD = 760;

/** The weather follows the surface: dry and wet roads, snow, ice, wet ice. */
function posterFor(grip: number, seed: number): Poster {
  const [backdrop, ink] = grip >= 0.42 ? (['peaks', colours.city] as const) : grip >= 0.17 ? (['storm', colours.storm] as const) : grip >= 0.1 ? (['peaks', colours.morning] as const) : (['peaks', colours.sundown] as const);
  return { backdrop, colours: ink, seed, trees: 0.45 };
}

/** Any road, any speed, any surface. You set it up, you guess, and only then do the sliders show the answer. */
export function makeOwn({ stage, show, paper, tags, asker, hanger, wall, credit, score }: Parts, sheet: HTMLDialogElement, ways: { poster(curve: Curve, far: number, mapped: boolean): void; leave(): void; enter(start: () => void): void }) {
  let picked: RealCurve | null = null, v = mphToMps(35), grip = 0.12, radius = 80, guessed = false, live = false;
  let whole: Road, curve: Curve, round: Round, poster: Poster, truth: Truth | null = null, asked = 0, turning = 0;

  /** The road as it is now, with the car far enough back for this speed. */
  function build() {
    // On a long road an earlier bend may be the one that gets you. The story is about that one then.
    const { road } = findCrash(whole, { speed: v, grip }), { start } = road.curve;
    curve = {
      id: 'own', name: picked ? picked.name.split(',')[0] : 'Your|curve', full: picked?.name ?? 'A curve you made', place: picked?.place ?? '', news: '', asks: 'last',
      road, setup: { speed: v, grip }, from: Math.max(0, start - 7.5 * v), poster,
      view: { back: 25, up: 7.8, side: 1.5, ahead: Math.min(58, 30 + v * 1.4), zoom: 1 }, mirrored: picked?.leftHand,
    };
    // Real hands may have to start long before the car comes into view.
    const first = asker.crash(road, curve.setup, curve.from), { from } = handsFor(curve, first, 0.1);
    const drive = from < 2 && first.leftLaneAt !== null ? asker.crash(road, curve.setup, (curve.from = Math.max(0, placeAt(first, from) - 2 * v))) : first;
    // The drive is quick. The full answer takes a search, so that waits until somebody guesses.
    round = { curve, drive, leaves: drive.leftLaneAt, truth: null, told: false, answer: Promise.resolve(null) };
  }

  function road() {
    whole = picked ? toRoad(picked) : makeCurve({ radius, angleDeg: 80, lead: LEAD, left: true, runout: 160, name: 'Your curve' });
    if (whole.curve.start < LEAD) whole = extendBack(whole, LEAD - whole.curve.start);
  }

  /** Both marks and nothing else, for the sliders and for the poster. */
  function paintMarks() {
    const { chance, lost, hands, handsEnd } = judge(round, truth!, 0);
    stage.print!.surface.paint({ bend: { at: curve.road.curve.start, shown: 1 }, aim: { from: hands, until: handsEnd, ink: 'hands', shown: 1 }, you: 0, grow: 0, other: truth!.t === null ? undefined : { from: chance, until: lost, ink: 'chance', shown: 1 } });
  }

  /** Before a guess the car waits in front of the bend. After one, the whole stretch is on show with the car where real hands start. */
  function lay() {
    stage.print!.surface.grip = grip;
    const { start } = curve.road.curve, seen = guessed && truth !== null && truth.t !== null && round.leaves !== null;
    show.wait(round, timeAt(round.drive, seen ? placeAt(round.drive, truth!.hands.from) - 7 : start - 75));
    stage.words.say(seen ? startSky(start - placeAt(round.drive, truth!.hands.from)) : curve.name);
    if (seen) {
      const { chance, hands } = judge(round, truth!, 0);
      paintMarks();
      tags.add({ s: hands, n: -2.6, text: 'Start here', look: 'hands' });
      tags.add({ s: chance, n: 3.4, text: 'Last chance', look: 'chance' });
      tags.add({ s: start, n: -2.6, text: 'Curve starts', look: 'plain' });
      stage.shoot(survey(stage.print!.line, hands - 6, start + 8, curve.road.curve.left ? -0.7 : 0.7, stage.size, 0.2), 0.5);
    } else show.stand();
  }

  /** After a guess both marks slide along the road as the sliders move. */
  async function follow() {
    const mine = ++asked;
    if (round.leaves === null) {
      truth = null;
      lay();
      return note('At this speed the model car gets round. Go faster, or add ice.');
    }
    if (!guessed) {
      lay();
      return note('Set it like your own drive. Then guess.');
    }
    const here = round, rough = await asker.rough(curve.road, round.drive, curve.setup);
    if (mine !== asked || !rough || !live) return;
    truth = { ...rough, hands: handsFor(here.curve, here.drive, 0.1) };
    Object.assign(here, { truth, told: true });
    lay();
    const { start } = curve.road.curve, { chance, hands } = judge(round, truth, truth.t ?? 0);
    if (rough.t === null) return note('Too fast for the road we have. The car is lost before the drawing starts.');
    note(`Real hands start ${fromCurve(hands, start)}. The last chance is ${fromCurve(chance, start)}.`);
  }

  const line = make('p', 'note');
  const note = (text: string) => void (line.textContent = text);

  /** At most one new picture of the road for every frame on screen. */
  function change(shape = false) {
    const dress = posterFor(grip, poster.seed), other = dress.colours !== poster.colours;
    poster = dress;
    if (!turning) turning = requestAnimationFrame(() => {
      turning = 0;
      if (shape) road();
      build();
      if (shape || other) hanger.hang(curve, true);
      if (!guessed) lay();
      void follow();
    });
  }
  function controls(): HTMLElement {
    const box = make('div', 'sliders');
    const top = units === 'us' ? mphToMps(60) : kmhToMps(100);
    box.append(
      slider({ label: 'Your speed', min: 6.7, max: top, step: 0.05, value: v, tell: speed, change: (x) => { v = x; change(); } }),
      // Evenly spaced by feel: the icy end gets more room, because that's where small changes matter.
      slider({ label: 'The road', min: Math.log(0.07), max: Math.log(0.85), step: 0.005, value: Math.log(grip), tell: (x) => surface(Math.exp(x)), change: (x) => { grip = Math.exp(x); change(); } }),
    );
    if (!picked) box.append(slider({ label: 'The bend', min: 30, max: 260, step: 1, value: radius, tell: (x) => (x < 55 ? 'Tight' : x < 120 ? 'Medium' : 'Wide') + `, ${shortDistance(x)}`, change: (x) => { radius = x; change(true); } }));
    const all = make('div', 'setting');
    all.append(box, line);
    return all;
  }

  function setUp() {
    paper.show({
      head: '', extra: controls(), size: 'tall',
      main: guessed ? { label: 'Save poster', run: save } : { label: 'Go', run: go },
      links: [...(guessed ? [{ label: 'Guess again', run: go }] : []), { label: 'Another road', run: choose }, { label: 'Back to the five', run: ways.leave }],
    });
    lay();
    void follow();
  }
  function save() {
    if (round.leaves === null || !truth) return note('It gets round at this speed, so there’s no spot to mark. Go faster, or add ice.');
    paintMarks();
    ways.poster(curve, curve.road.curve.start - judge(round, truth, 0).hands, !!picked);
  }

  function go() {
    if (round.leaves === null) return note('It gets round at this speed, so there’s nothing to save. Go faster, or add ice.');
    round = makeRound(curve, asker);
    tags.clear();
    stage.words.say(curve.name);
    paper.show({ facts: factsOf(round), head: 'Stop it while it can still be saved.', size: 'loud', main: { label: 'Stop', run: () => { const at = show.clock; if (at !== null) void press(at, false); }, now: true } });
    show.run(round, false, () => void press(round.leaves ?? 0, true));
  }

  async function press(at: number, never: boolean) {
    const mine = round, facts = factsOf(mine);
    blink(wall, stage.calm);
    paper.show({ facts, head: '' });
    show.freeze();
    const answer = await mine.answer;
    if (!answer || !live || round !== mine) return;
    guessed = true;
    truth = answer;
    const verdict = judge(mine, answer, at, never), far = curve.road.curve.start - verdict.hands;
    const links = [{ label: 'Change speed or ice', run: setUp }, { label: 'Drive it yourself', run: () => driveIt({ stage, show, paper }, mine, { label: 'Change it', run: setUp }) }, { label: 'Another road', run: choose }];
    await show.reveal(answer, verdict, {
      sky: verdict.kind === 'hopeless' ? 'Too fast|from the start' : skyFor(verdict.miss, never),
      tries: (count) => `${count} tries,|no way out`,
      shown: () => paper.show({ facts, ...tell(mine, verdict), main: { label: 'Next', run: () => void show.goBack() }, links }),
      back() {
        stage.words.say(startSky(far));
        paper.show({
          facts, head: `At ${speed(v)} on ${surface(grip).toLowerCase()}, start slowing ${distance(far)} before this curve.`,
          body: 'A moment to react, then steady braking. It’s a model’s limit, so start sooner than that.', main: { label: 'Save poster', run: save }, links,
        });
      },
    });
  }

  function choose() {
    openFinder(sheet, (chosen) => ways.enter(() => {
      picked = chosen === 'made up' ? null : chosen;
      credit.hidden = !picked;
      guessed = false;
      truth = null;
      live = true;
      if (picked?.speedLimit) v = Math.min(mphToMps(60), picked.speedLimit);
      poster = posterFor(grip, picked ? Math.round(picked.radius * 7) % 90 : 12);
      road();
      build();
      score.show([], -1);
      hanger.hang(curve);
      stage.words.say(curve.name, true);
      setUp();
    }));
  }

  return { choose, stop() { live = false; } };
}
