/**
 * The director. One evening, told in acts that run into each other without a cut: the rewind, the guess, the
 * answer, looking around, taking the wheel, changing the night, and moving to another road. Each act has its
 * own file. This one hands over between them and keeps the picture in step with the clock.
 */
import { lastChance, type CarState } from '../../core/sim';
import { ahead, behind, film, makeGrip, waiting } from './camera';
import * as copy from './copy';
import type { Friend } from './copy';
import { makeDriving } from './driving';
import { momentAt, whenAt, type Night } from './night';
import type { Choice, Words } from './page';
import { makeReveal } from './reveal';
import { makeRewind } from './rewind';
import type { Squall } from './squall';
import { type Act, type Kit, type Tale, type Ways } from './tale';
import { makeTravel } from './travel';
import { makeTuning } from './tuning';

export interface Story {
  readonly night: Night;
  /** Where the person planted their sign, in metres along the road, or null before that. */
  readonly guess: number | null;
  readonly go: Ways;
  nudge(seconds: number): void;
  slideTo(s: number): void;
  seek(t: number): void;
  /** One picture's worth of everything that moves. */
  update(dt: number): boolean;
  fanChanged(): void;
  /** The window changed shape, so the camera stands somewhere else. */
  reframe(): void;
}

/** The acts where scrolling moves time. Right after a drive it does too, and that's the way back to looking around. */
const TIMELY = new Set<Act>(['film', 'guess', 'free', 'after']);

export function makeStory(kit: Kit, squall: Squall, first: Night, from: Friend | null): Story {
  const { set, sim, clock, page, line, fan, marks, edges, frame } = kit;
  const { stage } = set, grip = makeGrip(stage.view);
  let act: Act = 'film', chapter = 0, drawn = NaN;
  let answers: Promise<unknown> = Promise.resolve();

  const go = {} as Ways;
  const tale: Tale = {
    ...kit, go,
    get hands() { return kit.hands; },
    get act() { return act; },
    night: first, friend: from, guess: null, losses: 0,
    enter(next) {
      act = next;
      page.act(next);
      kit.hands.mode = next === 'guess' ? 'road' : TIMELY.has(next) ? 'time' : 'off';
      clock.lock(!TIMELY.has(next));
      const mine = ++chapter;
      return () => mine !== chapter;
    },
    glide: (shot, seconds) => grip.glide(shot, kit.calm ? 0 : seconds),
    cut: grip.cut,
    lookFor(night) {
      const { road, setup, drive } = night;
      // Without a worker, as on a connection that just dropped, the page works it out itself and stops for a moment.
      answers = sim.lastChance(road, drive, setup).catch(() => lastChance(road, drive, setup)).then((answer) => { if (answer) night.answer = answer; });
    },
    answered: () => answers,
    refresh() { drawn = NaN; },
  };
  const rewind = makeRewind(tale), reveal = makeReveal(tale), driving = makeDriving(tale);
  Object.assign(go, {
    film: rewind.start, ask: reveal.ask, look, wheel: driving.wheel,
    tune: makeTuning(tale, reveal).tune, visit: makeTravel(tale, squall).visit,
  } satisfies Ways);

  // ---- looking around ----

  /** The words the act began with. They stay until time has moved a little. */
  let resting: { words: Words; t: number } | null = null;

  function look(words: Words): void {
    tale.enter('free');
    resting = { words, t: clock.t };
    marks.from(momentAt(tale.night.drive, clock.t).s);
    page.say(words);
    offerNext();
  }

  function scrubbed(now: CarState): void {
    const { night } = tale;
    void fan.follow(night, now);
    marks.from(now.s);
    if (resting && Math.abs(now.t - resting.t) > 0.1) resting = null;
    if (!resting) page.say(copy.fromHere(night, now.t, fan.count));
  }

  const toWheel: Choice = { label: 'Take the wheel', run: () => void go.wheel(clock.t) };
  const toTune: Choice = { label: 'Change speed or ice', run: go.tune };
  const toRoads: Choice = { label: 'Your own road', run: () => kit.openRoads() };
  const toKeep: Choice = { label: 'Keep this sign', run: () => kit.openKeep() };

  /** A small wide picture has room for one row. Another road is on the sign's own sheet too. */
  function offerNext(): void {
    const { night } = tale, nothing = night.leaves === null || night.answer?.t == null;
    const roads = night.place ? { ...toRoads, label: 'Another road' } : toRoads;
    if (nothing) page.offer(toTune, roads);
    else if (night.place) page.offer(toKeep, toWheel, toTune, ...(frame.low ? [] : [roads]));
    else page.offer(toWheel, toTune, roads);
  }

  // ---- every picture ----

  function update(dt: number): boolean {
    const fading = [set.paint.update(dt), set.signs.update(dt), edges.update(dt), fan.update(dt)].some(Boolean);
    const drove = driving.update(dt);
    if (drove !== null) return drove || fading;
    if (act === 'tune' || act === 'travel' || act === 'pace') return fading;

    let alive = clock.update(dt);
    const { t } = clock;
    if (t !== drawn) {
      const back = !(t > drawn), now = momentAt(tale.night.drive, t);
      drawn = t;
      alive = true;
      set.show(now);
      line.at(t);
      if (act === 'film') rewind.at(t, back);
      else if (act === 'guess') reveal.carry();
      else if (act === 'sweep') reveal.sweep(now);
      else if (act === 'free' && tale.night.leaves !== null) scrubbed(now);
    }
    if (act === 'film') alive = rewind.wonder(dt) || alive;
    else if (act === 'guess' || act === 'rise') reveal.frame();
    return alive || fading;
  }

  // ---- the first picture ----

  tale.lookFor(first);
  page.credit(!!first.place);
  line.set(first);
  stage.setDrive(first.drive);
  clock.wind(first.end, first.end);
  rewind.start(copy.opening(first, from), true);

  return {
    get night() { return tale.night; },
    get guess() { return tale.guess?.s ?? null; },
    go, update,
    nudge: (seconds) => clock.seek(clock.goal + seconds),
    slideTo: (s) => clock.seek(whenAt(tale.night.drive, s, tale.night.end)),
    seek: (t) => clock.seek(t),
    fanChanged() {
      if (act === 'free' && !resting && tale.night.leaves !== null) page.say(copy.fromHere(tale.night, clock.t, fan.count));
    },
    reframe() {
      const { night } = tale;
      const shot = act === 'film' ? film(night, clock, frame)
        : act === 'pace' ? waiting(night, clock, frame)
          : act === 'rise' || act === 'guess' || act === 'tune' ? reveal.wide()
            : act === 'drive' || act === 'watch' || act === 'after' ? behind(frame) : ahead(frame);
      tale.glide(shot, 0.4);
      if (act === 'free') offerNext();
    },
  };
}
