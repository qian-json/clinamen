import { stateAt, STRIDE, type Drive } from '../../../core/sim';
import type { Asker } from './asker';
import { makeCues } from './cues';
import { makeDriving, type Drove, type Told } from './driving';
import { makeExplain, REACH, type Why } from './explain';
import { filmFor } from './film';
import type { Round, Truth, Verdict } from './round';
import { blankCar, type Stage } from '../scene/stage';
import type { Mark, Paint } from '../scene/road';
import { close, follow, moment, survey } from '../scene/shots';
import type { Tags } from '../page/tags';
import type { Sound } from '../page/sound';
import type { Wheel } from './wheel';

const soft = (t: number): number => 1 - (1 - t) ** 3;
/** Seconds the crash stays on show before the loop runs back, how fast it runs back, and from lane edge to snow bank. */
const LINGER = 2.4, REWIND = 5, TO_SNOW = 0.55;
/** How long the crash may take to come after a press, and how long a save plays, in seconds on the clock. */
const CRASH_WITHIN = 2, SAVE_WITHIN = 4.6;
/** How long it takes to shoot out everything that was tried. */
const SHOOTING = 1.35;
const countUp = (count: number): string => `${count} tries`;

/** How a press is told: what the sky says, and what the page does as the picture gets there. */
export interface Telling {
  sky: string;
  /** For the sky while the search's failed tries shoot out. */
  tries?(count: number): string;
  /** The verdict is up. */
  shown(): void;
  /** The camera has gone all the way back to where real hands have to start. Never called when that's already in view. */
  back?(): void;
  /** Where a whole room called, along the road. With several calls there's no single miss to paint. */
  crowd?: number[];
}

/**
 * Plays everything that moves on the road: the run, the freeze, the truth, the reason why, and a drive with
 * somebody at the wheel. It knows nothing about scores or pages.
 */
export function makeShow(stage: Stage, asker: Asker, tags: Tags, sound: Sound, wheel: Wheel) {
  const car = blankCar(), cues = makeCues(stage.wake), draw = makeExplain(stage, cues, tags, sound), hands = makeDriving(stage, cues, tags, sound, wheel);
  let round: Round | null = null;
  let phase: 'still' | 'run' | 'rewind' | 'film' | 'wheel' = 'still';
  let t = 0, loops = false, paused = false, film: Drive | null = null, until = 0, rate = 1, hit = false;
  /** Goes back to where real hands start. Null once it's done, or when there's nothing to go back to. */
  let further: (() => void) | null = null;
  /** Called when the car leaves the road with nobody having pressed. */
  let missed: () => void = () => {};

  const place = (drive: Drive, at: number) => {
    stage.pose(moment(drive, at, car, STRIDE));
    stage.setTime(at);
  };
  const icy = () => (round?.curve.setup.grip ?? 0) < 0.2;
  const ready = () => stage.print!;
  /** The inside of the bend is the side to look from. */
  const side = () => (round!.curve.road.curve.left ? -1 : 1);
  const crunch = () => {
    hit = true;
    sound.thud();
    stage.bump();
  };

  function load(next: Round) {
    round = next;
    cues.clear();
    tags.clear();
    film = further = null;
    hit = false;
    hands.stop();
    stage.setDrive(next.drive, next.curve.road, icy());
    const { surface } = ready();
    surface.grip = next.curve.setup.grip;
    surface.paint();
    surface.bars([]);
    stage.fan.clear();
    stage.shade.uniforms.uReach.value = REACH;
    t = 0;
    place(next.drive, 0);
  }

  stage.onFrame((dt) => {
    if (paused) return false;
    const more = cues.step(dt);
    if (phase === 'run' && round) {
      t += dt;
      place(round.drive, t);
      sound.road(car.u, Math.abs(car.v));
      const out = round.leaves ?? Infinity;
      if (!hit && t > out + TO_SNOW) crunch();
      if (loops ? t > out + LINGER : t > out + 0.7) {
        if (loops) phase = 'rewind';
        else missed();
      } else if (t > round.drive.frames * round.drive.dt) missed();
      return true;
    }
    if (phase === 'rewind' && round) {
      t -= dt * REWIND;
      sound.road(0, 0);
      place(round.drive, Math.max(0, t));
      if (t <= 0) {
        phase = 'run';
        hit = false;
      }
      return true;
    }
    if (phase === 'film' && film) {
      t = Math.min(until, t + dt * rate);
      place(film, t);
      sound.road(car.u, Math.abs(car.v));
      if (!hit && film.leftLaneAt !== null && t > film.leftLaneAt + TO_SNOW) {
        crunch();
        rate = 1;
      }
      if (t >= until) {
        phase = 'still';
        sound.road(0, 0);
      }
      return true;
    }
    if (phase === 'wheel') {
      if (!hands.step(dt) && phase === 'wheel') phase = 'still';
      return true;
    }
    return more;
  });

  /** The poster is already up. The car starts rolling. */
  function run(next: Round, loop: boolean, onMissed: () => void) {
    load(next);
    loops = loop;
    missed = onMissed;
    stage.hold(false);
    stage.shoot(follow(ready().line, car, next.curve.view, stage.size));
    phase = 'run';
    stage.wake();
  }

  /** Tries from this moment, shot out one after another, with the sky counting along. Says when the last one is out. */
  async function fan(at: number, truth: Truth, tries?: (count: number) => string): Promise<number> {
    const mine = round!, { road, setup } = mine.curve, state = stateAt(mine.drive, at / mine.drive.dt);
    const [drives, all] = await Promise.all([asker.futures(road, state, setup, 72, truth.ways), tries ? asker.wayOut(road, state, setup) : null]);
    if (!drives || round !== mine || phase !== 'still') return cues.now;
    stage.fan.set(drives);
    let said = 0;
    cues.slideAfter(0, SHOOTING, (k) => {
      stage.fan.shot(k);
      if (!tries || !all || (k < 1 && cues.now - said < 0.07)) return;
      said = cues.now;
      stage.words.say(k < 1 ? countUp(Math.round(all.tried * k)) : tries(all.tried), true, true, tries(all.tried));
    });
    return cues.now + SHOOTING;
  }

  /**
   * Two shots. First it stays right behind the car while it goes where it was always going. Then the camera
   * backs up the road: past you, past the last chance, and on to where real hands have to start.
   */
  async function reveal(truth: Truth, verdict: Verdict, { sky, tries, shown, back, crowd = [] }: Telling) {
    const mine = round!, { surface, line } = ready(), { chance, lost, you, hands, handsEnd, kind, press, never } = verdict, byHands = mine.curve.asks === 'hands', bend = mine.curve.road.curve.start;
    phase = 'still';
    sound.road(0, 0);
    sound.press();
    stage.hold(true);
    stage.words.say('');
    cues.clear();
    const search = !byHands && !never && !crowd.length && (kind === 'late' || kind === 'early');
    stage.shoot(close(line, car, stage.size, search ? 2 : 1), 0.5);
    const shot = search ? fan(press, truth, kind === 'late' ? tries : undefined) : null;
    if (kind === 'early' && search) cues.at(0.2, () => stage.words.say('Still a|way out'));
    const [next, shotAt] = await Promise.all([crowd.length ? { drive: mine.drive, from: press, saved: false } : filmFor(mine, truth, verdict, asker), shot]);
    if (round !== mine) return;

    const last: Mark = { from: chance, until: lost, ink: 'chance', shown: 0 }, real: Mark = { from: hands, until: handsEnd, ink: 'hands', shown: 0 };
    const starts = { at: bend, shown: 0 }, paint: Paint = { aim: byHands ? real : last, you, grow: 0, other: byHands ? last : real, bend: starts };
    const repaint = () => surface.paint(paint);
    const all = [you, chance, lost, ...crowd, ...(byHands ? [hands] : [])], near = Math.min(...all), far = Math.max(...all);

    // Let it go.
    const go = never ? 0.2 : shotAt !== null ? shotAt + (kind === 'late' ? 0.5 : 0.1) : kind === 'on' ? 0.75 : 0.5;
    if (next.from < press) cues.slide(0.3, 0.35, (k) => place(mine.drive, press + (next.from - press) * soft(k)));
    const end = (next.drive.frames - 1) * next.drive.dt, snow = (next.drive.leftLaneAt ?? end - TO_SNOW) + TO_SNOW, start = never ? t : next.from;
    const pace = next.saved ? Math.min(3, Math.max(1, (end - start) / SAVE_WITHIN)) : Math.min(2.6, Math.max(1, (snow - start) / CRASH_WITHIN));
    cues.at(go, () => {
      film = next.drive;
      hit = never;
      if (film !== mine.drive) stage.setDrive(film, mine.curve.road, icy());
      t = start;
      rate = pace;
      until = next.saved ? end : Math.min(end, snow + 3.4);
      phase = 'film';
      stage.hold(false);
      if (search) stage.shoot(close(line, car, stage.size), 0.8);
    });
    if (search) {
      // The lines go as the car sets off. The stakes stay, and it runs them down.
      cues.slide(go, 0.6, stage.fan.fade);
    }

    // The verdict comes with the crunch, or as soon as the car answers the brakes.
    const told = go + (never ? 0.1 : next.saved ? 0.9 : Math.max(0.2, (snow - start) / pace));
    cues.at(told, () => {
      mine.told = true;
      stage.words.say(sky);
      shown();
    });
    const look = told + (next.saved ? Math.min(2.8, Math.max(1, (end - start) / pace - 1)) : 1.15);
    const marks = () => {
      if (!crowd.length && verdict.miss !== 0) tags.add({ s: you, n: -2.6, text: 'You', look: 'you' });
      if (kind !== 'hopeless') tags.add({ s: chance, n: 3.4, text: 'Last chance', look: 'chance' });
      if (!byHands) return;
      tags.add({ s: hands, n: 3.4, text: 'Start here', look: 'hands' });
      tags.add({ s: bend, n: -2.6, text: 'Curve starts', look: 'plain' });
    };
    cues.at(look, () => {
      stage.fan.clear();
      stage.shoot(survey(line, near, byHands ? Math.max(far, bend) : far, side(), stage.size, byHands ? 0.2 : 0.33), 1.4);
    });
    cues.at(look + 0.5, () => {
      sound.paint();
      marks();
    });
    cues.slide(look + 0.5, 0.35, (k) => {
      last.shown = kind === 'hopeless' ? 0 : soft(k);
      if (byHands) real.shown = starts.shown = soft(k);
      repaint();
    });
    if (!crowd.length && kind !== 'hopeless') cues.slide(look + 0.9, 0.6, (k) => {
      paint.grow = soft(k);
      repaint();
    });
    if (!back) return;

    further = () => {
      further = null;
      const marked = last.shown > 0;
      cues.clear();
      stage.fan.clear();
      last.shown = kind === 'hopeless' ? 0 : 1;
      paint.grow = crowd.length || kind === 'hopeless' ? 0 : 1;
      if (!marked) marks();
      repaint();
      stage.shoot(survey(line, Math.min(near, hands), Math.max(far, bend), side() * 0.7, stage.size, 0.2), 2.3);
      cues.at(1.5, () => {
        sound.paint();
        tags.add({ s: hands, n: 3.4, text: 'Start here', look: 'hands' });
        tags.add({ s: bend, n: -2.6, text: 'Curve starts', look: 'plain' });
        back();
      });
      cues.slide(1.5, 0.45, (k) => {
        real.shown = starts.shown = soft(k);
        repaint();
      });
      stage.wake();
    };
    // A room looks for as long as its teacher likes.
    if (!crowd.length) cues.at(look + 3.6, () => further?.());
  }

  return {
    car,
    /** Where the car is in its run, seconds. Null when nothing is running. */
    get clock() { return phase === 'run' ? t : null; },
    get rewinding() { return phase === 'rewind'; },
    get round() { return round; },
    run, reveal, cues,
    /** Goes back to where real hands start right now. False when that's been seen already. */
    goBack(): boolean {
      const go = further;
      go?.();
      return !!go;
    },
    /** The view from behind the car, without starting it. */
    stand() { stage.shoot(follow(ready().line, car, round!.curve.view, stage.size)); },
    /** Stop everything where it is, at once. */
    freeze() {
      phase = 'still';
      sound.road(0, 0);
      stage.hold(true);
    },
    /** Stands still while somebody reads or looks at a map. */
    pause(on: boolean) {
      paused = on;
      sound.road(0, 0);
      stage.wake();
    },
    brake: (down: boolean) => wheel.brake(down),
    skipBack() { if (phase === 'rewind') t = 0; },
    /** Puts the car at a moment of its run and leaves it there. */
    wait(next: Round, at = 0) {
      load(next);
      phase = 'still';
      t = at;
      place(next.drive, at);
    },
    /** The reason why, once everything else on the road is cleared away. */
    explain(why: Why) {
      cues.clear();
      tags.clear();
      further = null;
      phase = 'still';
      sound.road(0, 0);
      hands.stop();
      stage.fan.clear();
      ready().surface.paint();
      stage.setDrive(null, round!.curve.road, icy());
      draw(why, round!, side() * 0.45);
      stage.hold(false);
      stage.wake();
    },
    /** Hand over the car a little before real hands have to start, with the marks on the road or without. */
    takeWheel(truth: Truth, painted: boolean, told: Told) {
      load(round!);
      phase = 'wheel';
      stage.hold(false);
      hands.start(round!, truth, painted, told);
    },
    /** Their braking spot next to the bar they couldn't see. */
    compare(drove: Drove) {
      phase = 'still';
      hands.compare(drove);
    },
    /** Leave the wheel half way. */
    letGo() {
      hands.stop();
      further = null;
      phase = 'still';
      sound.road(0, 0);
    },
  };
}
export type Show = ReturnType<typeof makeShow>;
