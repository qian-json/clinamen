/**
 * The guess and the answer. The crash runs once more from above, they drag the car back and plant their sign.
 * Then time rolls to the last chance, which is what they were asked for. They see the calm second they scrolled
 * right past, and then the place a real person has to brake, farther back still.
 */
import { ahead, crest, film, overview, type Stretch } from './camera';
import type { CarState } from '../../core/sim';
import * as copy from './copy';
import { clearAir, evening } from './looks';
import { brakeAt, brakeTime, momentAt, spotAt, upTo, whenAt } from './night';
import { wait, type Tale } from './tale';

export interface Reveal {
  ask(): void;
  /** Every new moment on the clock while they choose. */
  carry(): void;
  /** Every picture while they choose. */
  frame(): void;
  /** Every new moment while time rolls to the answer. */
  sweep(now: CarState): void;
  /** The shot that holds everything from the calm start to the snowbank, and the same shot after the night has changed. */
  wide(): ReturnType<typeof overview>;
  measure(): void;
}

/** Metres of road in the picture behind the car while it's being dragged back. */
const SPARE = 48;

export function makeReveal(tale: Tale): Reveal {
  const { set, clock, page, line, fan, marks, edges, frame, calm } = tale;
  const { stage } = set;

  const stretch: Stretch = { x: 0, y: 0, h: 0, heading: 0, length: 60 };
  function measure(): void {
    const { road, drive, end } = tale.night, b = momentAt(drive, end);
    // While they choose, it stays close to the car, with road to spare behind it, and backs away as the car goes back.
    const behind = tale.act === 'guess' || tale.act === 'rise' ? momentAt(drive, clock.goal).s - SPARE : 0;
    const a = momentAt(drive, whenAt(drive, behind, end)), m = spotAt(road, a.s + (b.s - a.s) * 0.7, 0);
    Object.assign(stretch, {
      x: a.x, y: a.y, h: stage.heightAt(a.x, a.y, a.s),
      heading: Math.atan2(m.y - a.y, m.x - a.x), length: Math.max(50, Math.hypot(b.x - a.x, b.y - a.y)),
    });
  }
  const wide = () => {
    measure();
    return overview(stretch, frame, tale.act === 'tune');
  };

  let offered = false;
  /** The fan keeps up with the car while time rolls, except when it has to be out of the way. */
  let fanned = false;

  /** The camera goes up while the crash runs once more below it, and leaves a red line where the car went. */
  async function ask(): Promise<void> {
    const gone = tale.enter('rise'), { night } = tale;
    delete document.body.dataset.start;
    edges.clearCrossing();
    page.say(null);
    page.offer(null);
    set.beams = 1.7;
    tale.glide(wide(), 2.2);
    stage.setLook(clearAir, 2);
    await wait(calm ? 0 : 0.9);
    if (gone()) return;
    fan.trace([upTo(night.drive, night.end)], true);
    if (!(await clock.roll(night.end, 2.8)) || gone()) return;
    tale.enter('guess');
    offered = false;
    page.say(copy.askGuess(night, tale.friend));
  }

  function carry(): void {
    const { night } = tale;
    // The button comes with the first move, so nobody plants a sign they never placed.
    if (night.end - clock.t < 0.25) return;
    marks.carry(night, momentAt(night.drive, clock.t).s);
    if (offered) return;
    offered = true;
    page.offer({ label: 'Plant your sign', run: () => void plant() });
  }

  /** Holds a picture for as long as it takes to read. A press or a scroll moves on, once there's been time to see it. */
  function hold(seconds: number): Promise<void> {
    return new Promise((done) => {
      const kinds = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
      const move = () => {
        for (const kind of kinds) removeEventListener(kind, move);
        clearTimeout(over);
        done();
      };
      const over = setTimeout(move, seconds * 1000);
      setTimeout(() => {
        for (const kind of kinds) addEventListener(kind, move, { passive: true });
      }, 1100);
    });
  }

  async function plant(): Promise<void> {
    const gone = tale.enter('sweep'), { night, friend } = tale;
    const at = momentAt(night.drive, clock.goal);
    clock.seek(at.t);
    tale.guess = { t: at.t, s: at.s };
    marks.plant(night, at.s);
    line.mark('guess', at.t);
    page.offer(null);
    page.say(night.answer ? null : copy.searching);
    fan.fade(0);
    set.beams = 1;
    tale.glide(crest(frame), 2);
    stage.setLook(evening, 2);
    await Promise.all([tale.answered(), wait(1)]);
    if (gone()) return;
    const { answer } = night;
    if (!answer || answer.t === null) return tale.go.look(copy.noChance(night));

    // What their own sign would have been good for. Nothing to show when the car was already in the snow there.
    if (night.leaves !== null && at.t < night.leaves) {
      await fan.follow(night, at, true);
      if (gone()) return;
      page.say(copy.fromGuess(fan.count));
      await hold(3.4);
      if (gone()) return;
      page.say(null, at.t > answer.t);
    }

    // Time rolls on its own until the futures change their answer.
    const far = Math.abs(answer.t - at.t);
    fanned = true;
    const arrived = await clock.roll(answer.t, Math.min(3.6, 0.9 + far * 0.8));
    fanned = false;
    if (!arrived || gone()) return;
    void fan.follow(night, momentAt(night.drive, answer.t), true);
    marks.answer(night, { chance: true });
    line.reveal();
    if (friend) {
      marks.friend(night, friend.name, friend.s);
      line.mark('friend', whenAt(night.drive, friend.s, night.end));
    }
    page.say(copy.theChance(night, at.s, friend));
    await hold(6.2);
    if (gone()) return;

    await passBy(gone);
    if (!gone()) await finish(gone, at.s);
  }

  /** The same second they scrolled past, from the same low camera, at its real pace. */
  async function passBy(gone: () => boolean): Promise<void> {
    const { night } = tale, last = night.answer!.t!;
    const from = Math.max(0, last - 1.9);
    page.say(null);
    fan.fade(0);
    tale.glide(film(night, clock, frame), 1.7);
    if (!(await clock.roll(from, 1.7)) || gone()) return;
    page.say({ ...copy.passedBy(tale.guess!.t > last), right: !night.road.curve.left }, false);
    await wait(0.5);
    if (gone()) return;
    // A little past the bar, so it goes by under the wheels.
    const to = last + 0.35;
    if (!(await clock.roll(to, to - from, true)) || gone()) return;
    await hold(1.5);
  }

  /** Back to where a real person has to brake, which is where the story comes to rest. */
  async function finish(gone: () => boolean, guessed: number): Promise<void> {
    const { night } = tale;
    page.say(null);
    marks.answer(night, { chance: true, brake: true });
    // The camera rises first and stays high while the road goes by, or the car would run out of the bottom of the picture.
    tale.glide(crest(frame), 1.7);
    await wait(calm ? 0 : 0.8);
    const metres = Math.max(0, momentAt(night.drive, clock.t).s - brakeAt(night));
    if (gone() || !(await clock.roll(brakeTime(night), Math.min(4, 1.5 + metres / 45))) || gone()) return;
    tale.glide(ahead(frame), 1.6);
    void fan.follow(night, momentAt(night.drive, clock.t), true);
    tale.go.look(copy.theBrake(night, guessed));
  }

  function sweep(now: CarState): void {
    marks.from(now.s);
    if (fanned) void fan.follow(tale.night, now);
  }

  /** The camera holds still under a finger on the car, or the car would run away from it. */
  const reframe = () => {
    if (!tale.hands.holding) measure();
  };

  return { ask: () => void ask(), carry, frame: reframe, sweep, wide, measure };
}
