/** Their hands on the wheel: taking over at a moment, what came of it, and seeing both drives side by side. */
import { driveWith, findWayOut, G, ordinaryDriver, QUICK, splice, stateAt, takeWheel, type CarState, type Drive, type Player } from '../../core/sim';
import { aftermath, ahead, behind, crest, overview, type Stretch } from './camera';
import * as copy from './copy';
import type { Slip } from './copy';
import { clearAir, evening } from './looks';
import { chanceAt, momentAt, spotAt, upTo, whenAt, type Night } from './night';
import type { Choice } from './page';
import { wait, type Act, type Tale } from './tale';

export interface Driving {
  wheel(t: number): Promise<void>;
  /** One picture's worth of the acts that belong here. Null when none of them is on. */
  update(dt: number): boolean | null;
}

/** Seconds in the curve, steady, before it counts as made. */
const STEADY = 1;
/** The acts in which a drive is kept, so it can be undone. */
const MINE = new Set<Act>(['drive', 'after', 'watch']);

export function makeDriving(tale: Tale): Driving {
  const { set, clock, page, fan, marks, edges, wheel, gauge, frame } = tale;
  const { stage } = set;

  let player: Player | null = null, takenAt = 0, done = 0, steadyFor = 0;
  /** A drive that plays by itself, until a moment. */
  let playing: { drive: Drive; t: number; until: number; then(): void } | null = null;
  /** What was driven last, joined to the story before it, so it can be undone the same way as everything else here. */
  let driven: { drive: Drive; t: number; from: number } | null = null;
  /** That undoing, while it runs. */
  let undoing: { drive: Drive; t: number; from: number; passed: number; seconds: number; done(): void } | null = null;

  const last = () => tale.night.answer?.t ?? null;

  /** Runs the last attempt backwards, quickly, until the car is back where it was taken over. */
  function undo(): Promise<void> {
    const run = driven;
    if (!run) return Promise.resolve();
    if (playing) run.t = playing.t;
    playing = null;
    tale.enter('watch');
    page.say(null);
    page.offer(null);
    fan.fade(0);
    driven = null;
    stage.setLook(evening, 1);
    tale.glide(crest(frame), 1);
    return new Promise((done) => { undoing = { ...run, passed: 0, seconds: tale.calm ? 0.01 : Math.min(1.9, 0.9 + (run.t - run.from) * 0.16), done }; });
  }

  function unwind(dt: number): true {
    const run = undoing!, x = Math.min(1, (run.passed += dt) / run.seconds);
    set.show(momentAt(run.drive, run.t + (run.from - run.t) * x * x * (3 - 2 * x)));
    if (x === 1) {
      undoing = null;
      run.done();
    }
    return true;
  }

  /** Hand over the car at a moment. Nothing moves until they do. */
  async function take(t: number): Promise<void> {
    await undo();
    const { night } = tale;
    tale.enter('drive');
    edges.clearCrossing();
    const from = momentAt(night.drive, Math.max(0, Math.min(t, night.end)));
    takenAt = from.t;
    done = steadyFor = 0;
    stage.setDrive(night.drive);
    stage.cutAfter(from.t);
    player = takeWheel(night.road, from, night.setup);
    wheel.start(night.setup.grip);
    set.show(from);
    clock.jump(from.t);
    // The bar stays on the road, so they can see it coming.
    marks.only('chance');
    marks.from(from.s);
    edges.lane(night.road, from.s);
    fan.fade(0);
    tale.glide(behind(frame), 1.3);
    page.say(copy.handOver);
    page.offer(null, { label: 'Give it back', run: () => void giveBack(takenAt) });
  }

  function drive(dt: number): true {
    const { state } = player!;
    wheel.update(dt, state);
    if (!wheel.touched) return true;
    if (done === 0) {
      page.say(null);
      gauge.show(tale.night.road, tale.night.setup);
      done = 0.001;
    }
    player!.drive(wheel.ask, dt);
    stage.addMoment(state);
    set.show(state);
    gauge.read(Math.hypot(state.u, state.v));
    marks.from(state.s);
    steadyFor = held(state) ? steadyFor + dt : 0;
    if (player!.outcome !== 'driving' || player!.over || steadyFor > STEADY) done += dt;
    // Let a slide finish before saying anything about it.
    if (done > (player!.outcome === 'lost' && !player!.over ? 1.5 : 0.2)) finish();
    return true;
  }

  /** In the curve, in the middle of the lane, and slower than the curve allows by a good margin. The rest is just driving home. */
  function held({ s, n, u, v }: CarState): boolean {
    const { road, setup } = tale.night, room = 0.8 * setup.grip * G * road.curve.radius;
    return player!.outcome === 'driving' && s > road.curve.start + 12 && Math.abs(n) < 0.8 && u * u < room && Math.abs(v) < 0.06 * u;
  }

  function finish(): void {
    const run = player!.record(), saved = player!.outcome !== 'lost', { night } = tale;
    player = null;
    wheel.stop();
    gauge.hide();
    const whole = splice(night.drive, Math.round(takenAt / night.drive.dt), run);
    tale.enter('after');
    if (saved) won(whole, run);
    else lost(whole, run);
  }

  const toRoads: Choice = { label: 'Your own road', run: () => tale.openRoads() };
  const toKeep: Choice = { label: 'Keep this sign', run: () => tale.openKeep() };
  const onward = () => (tale.night.place ? toKeep : toRoads);

  /** The rest of the way. An ordinary driver can do it from here, at this speed or a little less. If not, the search knows a way. */
  function home({ road, setup }: Night, now: CarState): Drive | null {
    for (const ease of [1, 0.88, 0.75]) {
      const rest = driveWith(road, now, { ...setup, speed: Math.max(3, now.u * ease) }, ordinaryDriver);
      if (rest.saved) return rest;
    }
    return findWayOut(road, now, setup, QUICK).way;
  }

  /** The car drives on round the curve by itself. Then the camera goes up, and both drives are there to compare. */
  function won(whole: Drive, run: Drive): void {
    const { night } = tale, from = takenAt, now = stateAt(run, run.frames - 1);
    edges.clear();
    tale.glide(behind(frame, 2.6), 1.4);
    const rest = home(night, now);
    const joined = rest ? splice(whole, whole.frames, rest) : whole;
    const begun = (whole.frames - 1) * whole.dt, over = whenAt(joined, night.road.curve.end + 25, (joined.frames - 1) * joined.dt);
    driven = { drive: joined, t: over, from };
    stage.setDrive(joined);
    const tries: Choice[] = [{ label: 'Drive it again', run: () => void take(from) }];
    if (last() !== null && from < last()! - 0.3) tries.push({ label: 'Try it from the last chance', run: () => void take(last()!) });
    page.say(copy.driveSaved(night, from, momentAt(run, whenAt(run, night.road.curve.start, (run.frames - 1) * run.dt)).u));
    page.offer(onward(), ...tries);
    play(joined, begun, Math.max(begun, over), () => {});
    const still = driven;
    void wait(1.1).then(() => {
      if (driven !== still || tale.act !== 'after') return;
      // Close enough to see the two lines part: from a little before the curve to a little past the snowbank.
      const { road } = night, a = spotAt(road, road.curve.start - 14, 0), b = momentAt(night.drive, night.end), length = Math.max(52, Math.hypot(b.x - a.x, b.y - a.y) * 1.25);
      const all: Stretch = { x: a.x, y: a.y, h: stage.heightAt(a.x, a.y), heading: Math.atan2(b.y - a.y, b.x - a.x), length };
      tale.glide(overview(all, frame), 2.6);
      stage.setLook(clearAir, 2.2);
      marks.only();
      fan.trace([upTo(night.drive, night.end), { ...joined, saved: true }], true);
    });
  }

  function lost(whole: Drive, run: Drive): void {
    const { night } = tale, from = takenAt, how = slip(run);
    tale.losses++;
    driven = { drive: whole, t: (whole.frames - 1) * whole.dt, from };
    const { road } = night, out = momentAt(run, run.leftLaneAt ?? (run.frames - 1) * run.dt);
    // The lane stays lit, with the part they ran over in red, and the camera steps back to show both.
    edges.crossed(road, run, momentAt(run, (run.frames - 1) * run.dt).s + 2);
    tale.glide(aftermath({ x: out.x, y: out.y, h: stage.heightAt(out.x, out.y, out.s), heading: spotAt(road, out.s, 0).psi }, frame), 1.5);
    page.say(copy.driveLost(night, from, how));
    const again: Choice = { label: 'Try again', run: () => void take(from) };
    const sooner = Math.max(0, from - 1);
    const earlier: Choice = { label: from - sooner > 0.85 ? 'Start a second earlier' : 'Start from the beginning', run: () => void take(sooner) };
    const proof: Choice = { label: 'Show me one that works', run: () => void watchWay() };
    // More time only helps someone who used the time they had.
    const rushed = from > 0.05 && !copy.neverBraked(night, how) && (copy.tooFast(night, how) || (last() !== null && from > last()! - 0.3));
    const other = tale.losses > 2 && !night.place ? toRoads : proof;
    page.offer(rushed ? earlier : again, ...(rushed ? [again] : []), ...(other !== proof || night.answer?.way ? [other] : []));
  }

  function slip(run: Drive): Slip {
    const out = momentAt(run, run.leftLaneAt ?? (run.frames - 1) * run.dt), { start, left } = tale.night.road.curve;
    const entry = out.s > start + 3 ? momentAt(run, whenAt(run, start, out.t)).u : null;
    return { entry, inside: out.n > 0 === left, spun: run.leftLaneAt === null };
  }

  /** Back to looking around, from a moment of the first crash. */
  async function giveBack(t: number): Promise<void> {
    await undo();
    const { night, guess, friend } = tale;
    player = playing = null;
    wheel.stop();
    gauge.hide();
    edges.clear();
    edges.clearCrossing();
    stage.setDrive(night.drive);
    stage.setLook(evening, 1);
    clock.seek(t);
    tale.refresh();
    if (guess) marks.plant(night, guess.s);
    if (friend) marks.friend(night, friend.name, friend.s);
    marks.answer(night, { chance: true, brake: true });
    tale.glide(ahead(frame), 1.6);
    await fan.follow(night, momentAt(night.drive, t));
    if (tale.act === 'after' || tale.act === 'drive' || tale.act === 'watch') tale.go.look(copy.fromHere(night, t, fan.count));
  }

  function play(drive: Drive, t: number, until: number, then: () => void): void {
    playing = { drive, t, until, then };
  }

  /** Plays the way out the search found, from a breath before it begins. */
  async function watchWay(): Promise<void> {
    const { night } = tale, { answer } = night;
    if (!answer?.way || answer.t === null) return;
    await undo();
    tale.enter('watch');
    const from = answer.t, whole = splice(night.drive, Math.round(from / night.drive.dt), answer.way);
    stage.setDrive(whole);
    edges.clearCrossing();
    edges.lane(night.road, chanceAt(night));
    tale.glide(behind(frame, 2.2), 1.2);
    page.say(copy.showingWay);
    page.offer(null, { label: 'Stop', run: () => void giveBack(from) });
    play(whole, Math.max(0, from - 1), whenAt(whole, night.road.curve.end + 14, (whole.frames - 1) * whole.dt), () => {
      tale.enter('after');
      page.offer({ label: 'Let me try', run: () => void take(takenAt) }, onward());
    });
  }

  function roll(dt: number): true {
    const run = playing!;
    run.t = Math.min(run.until, run.t + dt);
    set.show(momentAt(run.drive, run.t));
    if (run.t < run.until) return true;
    playing = null;
    run.then();
    return true;
  }

  return {
    wheel: take,
    update(dt) {
      if (undoing) return unwind(dt);
      if (player && tale.act === 'drive') return drive(dt);
      // They went on to something else while the car was still driving home.
      if (!MINE.has(tale.act)) playing = driven = null;
      if (tale.act !== 'after' && !playing) return null;
      // They scrolled or dragged: back to looking around, from wherever that points.
      if (tale.act === 'after' && Math.abs(clock.goal - clock.t) > 0.02) void giveBack(clock.goal);
      return playing ? roll(dt) : false;
    },
  };
}
