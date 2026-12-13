import type { IUniform, Mesh, ShaderMaterial } from 'three';
import { driveWith, F, ordinaryDriver, STRIDE, type CarState, type Road, type Setup } from '../../core/sim';
import type { PlacedSign, Stage } from '../../core/world';
import { DONE, HOME, makeBoard, makeDiamond, MARKER, NAME, PUNCH, RHYME, type Board } from './roadside/boards';
import { makeFlags } from './roadside/flags';
import { makeMarks, type Marked, type Marks } from './roadside/marks';
import { ENDING, far, PUNCHLINE, rhyme } from './words';

/** Seconds of road before the curve where each board of the rhyme stands. */
const VERSE = [10.6, 8.25, 5.9, 3.55];
/** How far in front of your eyes the last board is when time stops, in metres. */
const inFront = () => (innerHeight > innerWidth ? 10 : innerHeight < 520 ? 17 : 9);
/** To the left a little, so the mirror doesn't cover a corner of it. In radians. */
const aside = () => (innerHeight > innerWidth ? 0.02 : 0.1);
/** Once off the road, time takes this long to run out, and this much of the drive goes by meanwhile. */
export const STOPPING = { seconds: 1.15, drive: 0.5 };

/** Everything along the road that belongs to the story: the rhyme, the punch line, the yellow signs and the marks. */
export interface Place {
  readonly road: Road;
  /** The world's shared light, for things that want to look like they belong. */
  readonly world: Record<string, IUniform>;
  use(road: Road): void;
  /** The same road, but the story is now about another of its curves. */
  about(road: Road): void;
  /** Puts the rhyme up along the road, and the road's name before it when it's a real one. */
  verse(setup: Setup, start: number, named?: string): void;
  /** The same boards with the words for another speed or surface. */
  reword(setup: Setup): void;
  hideVerse(): void;
  /** Stands the last board where this car is about to end up. */
  aimPunch(state: CarState, setup: Setup): void;
  /** Keeps it in front of the driver while time runs out, `left` seconds of driving from the end. */
  holdPunch(state: CarState, left: number): void;
  /** They got through: another board waits a little further on. */
  homeAhead(s: number): void;
  /** Where everything is. Signs already up slide along the road to their new spots. */
  mark(marked: Marked, friend?: string): void;
  showMarks(on: boolean): void;
  /** A flag where someone started braking. */
  flag(s: number, made: boolean): void;
  unflag(): void;
  update(dt: number): void;
}

/** True once a car that left its lane is off the road too, or has been out long enough to make the point. */
export const isOff = (road: Road, n: number, u: number, sinceLeft: number): boolean =>
  n < -(road.lane / 2 + 1) || n > road.lane * 1.5 + 1 || sinceLeft > 1.5 || u < 2.5;

/** A board along the road. `s` is where it is now, and it slides from there to `goal`. */
interface Post { board: Board; now: number; on: boolean; s: number; goal: number; out: number; across: boolean }

export function makePlace(stage: Stage, first: Road): Place {
  let road = first, marks: Marks | null = null;
  const bend: PlacedSign = stage.addSign({ s: road.curve.start - 95, out: 3.2, face: { arrow: 'left' } });
  let world: Record<string, IUniform> = {};
  bend.object.traverse((o) => {
    const { uniforms } = ((o as Mesh).material ?? {}) as ShaderMaterial;
    if (uniforms?.uNoise) world = Object.fromEntries(Object.entries(uniforms).filter(([name]) => name !== 'uFace'));
  });

  const post = (board: Board, out: number, across = false): Post => ({ board, now: 0, on: false, s: 0, goal: 0, out, across });
  const verses = VERSE.map(() => post(makeBoard(world, RHYME), 1.7));
  const last = post(makeDiamond(world), 0.5), brakes = post(makeDiamond(world), 0.5);
  const yours = post(makeBoard(world, MARKER), 0.5), theirs = post(makeBoard(world, MARKER), 0.5), done = post(makeBoard(world, DONE), 0.7, true);
  const home = post(makeBoard(world, HOME), 0.9), title = post(makeBoard(world, NAME), 0.5, true), punch = post(makeBoard(world, PUNCH), 0);
  punch.board.say(PUNCHLINE);
  yours.board.say('You\nsaid here');
  home.board.say(ENDING);
  done.board.say('Too late now\nfor any car');
  const along = [...verses, last, brakes, yours, theirs, done, home, title], all = [...along, punch];
  const flags = makeFlags(world);
  stage.scene.add(flags.object, ...all.map((p) => p.board.object));

  let marksNow = 0, up = false, marked: Marked = { last: null, hopeless: null, brakes: null, guess: null, friend: null };
  const at = { x: 0, y: 0, heading: 0 }, goal = { x: 0, y: 0, heading: 0 };

  /** A spot beside the road, `out` metres past its right edge, or past the far side of the other lane. */
  function beside(s: number, out: number, across: boolean): [x: number, y: number, height: number, heading: number] {
    const i = Math.max(0, Math.min(road.n - 1, s / road.ds)), k = Math.min(road.n - 2, Math.floor(i)), f = i - k, psi = road.psi[k];
    const n = across ? road.lane * 1.5 + 0.55 + out : -(road.lane / 2 + 0.55 + out);
    const x = road.x[k] + (road.x[k + 1] - road.x[k]) * f - Math.sin(psi) * n, y = road.y[k] + (road.y[k + 1] - road.y[k]) * f + Math.cos(psi) * n;
    return [x, y, stage.heightAt(x, y, s), psi + (across ? -0.14 : 0.12)];
  }

  /** Puts a board at a spot, or takes it down. One that isn't up yet just appears there. */
  function put(p: Post, s: number | null) {
    p.on = s !== null;
    if (s === null) return;
    p.goal = s;
    if (p.now < 0.02) move(p, s);
  }
  function move(p: Post, s: number) {
    p.s = s;
    p.board.stand(...beside(s, p.out, p.across));
  }

  const before = (s: number) => road.curve.start - s;
  /** Two boards closer than this along the road would cover each other. */
  const CLOSE = 7;
  /** Puts someone's mark on whichever side of the road has room. */
  function mine(p: Post, s: number | null) {
    const near = (other: number | null) => s !== null && other !== null && Math.abs(other - s) < CLOSE;
    const across = near(marked.last) || near(marked.brakes) || (p === theirs && near(marked.guess));
    if (across !== p.across) Object.assign(p, { across, out: across && near(marked.hopeless) ? 3.2 : 0.5, now: 0 });
    put(p, s);
  }

  function dress() {
    const on = up ? marked : null;
    put(last, on?.last ?? null);
    put(brakes, on?.brakes ?? null);
    put(done, on && on.last !== null ? on.hopeless : null);
    mine(yours, on?.guess ?? null);
    mine(theirs, on?.friend ?? null);
    if (!on) return;
    // The rhyme and the bend sign make way when a yellow sign needs their spot.
    const taken = (s: number) => [on.last, on.brakes].some((other) => other !== null && Math.abs(other - s) < 6);
    const others = [on.hopeless, yours.across ? on.guess : null, theirs.across ? on.friend : null];
    for (const p of verses) {
      // Just behind a yellow sign there's only room across the road, unless something stands there too.
      const behind = [on.last, on.brakes].some((other) => other !== null && p.goal > other - CLOSE && p.goal < other + 16);
      if (!p.on || behind === p.across) continue;
      Object.assign(p, { across: behind, now: 0, on: !others.some((other) => other !== null && Math.abs(other - p.goal) < CLOSE) });
      move(p, p.goal);
    }
    bend.object.visible = !taken(before(95)) && before(95) > 5;
  }

  const place: Place = {
    get road() { return road; },
    get world() { return world; },
    about(next) {
      road = next;
      marks?.dispose();
      marks = makeMarks(world, road, (x, y, s) => stage.heightAt(x, y, s));
      stage.scene.add(marks.object);
      flags.clear();
    },
    use(next) {
      place.about(next);
      marksNow = 0;
      up = false;
      for (const p of all) Object.assign(p, { now: 0, on: false });
      bend.object.visible = true;
      bend.set({ arrow: road.curve.left ? 'left' : 'right' });
      bend.moveTo(Math.max(5, before(95)));
    },
    reword(setup) {
      rhyme(setup.speed, setup.grip).forEach((words, i) => verses[i].board.say(words));
    },
    verse(setup, start, named) {
      place.reword(setup);
      if (named) title.board.say(named.replace(/, | (?=\S+$)/, '\n'));
      // Across the road, so it can stand beside the rhyme without covering any of it.
      put(title, named ? start + 2.4 * setup.speed : null);
      verses.forEach((p, i) => {
        const s = before(VERSE[i] * setup.speed);
        if (p.across) Object.assign(p, { across: false, now: 0 });
        put(p, s > start + 8 ? s : null);
      });
    },
    hideVerse() {
      title.on = false;
      for (const p of verses) p.on = false;
    },
    aimPunch(state, setup) {
      const drive = driveWith(road, state, setup, ordinaryDriver, 9);
      if (drive.leftLaneAt === null) return void (punch.on = false);
      let k = Math.round(drive.leftLaneAt / drive.dt);
      for (; k < drive.frames - 1; k++) if (isOff(road, drive.data[k * STRIDE + F.n], drive.data[k * STRIDE + F.u], k * drive.dt - drive.leftLaneAt)) break;
      const o = Math.min(drive.frames - 1, k + Math.round(STOPPING.drive / drive.dt)) * STRIDE, d = drive.data;
      const psi = d[o + F.psi], slide = Math.atan2(d[o + F.v], Math.max(1, d[o + F.u])), way = psi + slide * 0.35 + aside(), far_ = inFront();
      const eye = { x: d[o + F.x] + Math.cos(psi) * 0.35 - Math.sin(psi) * 0.38, y: d[o + F.y] + Math.sin(psi) * 0.35 + Math.cos(psi) * 0.38 };
      Object.assign(goal, { x: eye.x + Math.cos(way) * far_, y: eye.y + Math.sin(way) * far_, heading: way });
      if (punch.now < 0.02) Object.assign(at, goal);
      punch.on = true;
      clearAround();
    },
    holdPunch({ x, y, psi, u, v, r }, left) {
      if (!punch.on) return;
      const c = Math.cos(psi), q = Math.sin(psi), end = psi + r * left, way = end + Math.atan2(v, Math.max(1, u)) * 0.35 + aside(), far_ = inFront();
      const px = x + (c * u - q * v) * left + Math.cos(end) * 0.35 - Math.sin(end) * 0.38, py = y + (q * u + c * v) * left + Math.sin(end) * 0.35 + Math.cos(end) * 0.38;
      Object.assign(goal, { x: px + Math.cos(way) * far_, y: py + Math.sin(way) * far_, heading: way });
      clearAround();
    },
    homeAhead(s) {
      punch.on = false;
      bend.object.visible = false;
      put(home, Math.min(s + 40, (road.n - 12) * road.ds));
    },
    mark(next, friend) {
      marked = next;
      const plate = (s: number) => (before(s) > 1.5 ? `\n${far(before(s))}` : '');
      if (next.last !== null) last.board.say(`Last\nchance${plate(next.last)}`);
      if (next.brakes !== null) brakes.board.say(`Brake\nnow${plate(next.brakes)}`);
      if (friend) theirs.board.say(`${friend}\nsaid here`);
      home.on = false;
      dress();
    },
    showMarks(on) {
      up = on;
      if (on) punch.on = false;
      dress();
    },
    flag(s, made) {
      flags.plant(...beside(s, 0.1, false), made);
    },
    unflag: flags.clear,
    update(dt) {
      const step = 1 - Math.exp(-5 * dt), glide = 1 - Math.exp(-9 * dt);
      for (const p of all) p.board.show((p.now += ((p.on ? 1 : 0) - p.now) * step));
      for (const p of along) if (p.now > 0.01 && Math.abs(p.goal - p.s) > 0.01) move(p, p.s + (p.goal - p.s) * glide);
      marks?.show((marksNow += ((up ? 1 : 0) - marksNow) * step));
      const lit = (p: Post) => (p.on ? p.s : null);
      marks?.set({ last: lit(last), brakes: lit(brakes), hopeless: lit(done), guess: lit(yours), friend: lit(theirs) });
      at.x += (goal.x - at.x) * step;
      at.y += (goal.y - at.y) * step;
      at.heading = goal.heading;
      if (punch.now > 0.01) punch.board.stand(at.x, at.y, stage.heightAt(at.x, at.y), at.heading);
    },
  };

  /** Nothing stands between you and the last board, or right behind it. */
  function clearAround() {
    for (const p of verses) if (p.on) {
      const [x, y] = beside(p.s, p.out, p.across);
      if (Math.hypot(x - goal.x, y - goal.y) < 25) p.on = false;
    }
  }
  return place;
}
