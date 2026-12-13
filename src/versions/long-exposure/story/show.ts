/**
 * What's on the wall right now: which photograph, how far time is lifted out of it, where it's cut, and from
 * where it's seen. The rest of the story only changes these few numbers.
 */
import { stateAt, type CarState } from '../../../core/sim';
import { ahead, askAbout, factsOf, mixFacts, passed, type Asked, type Facts } from '../exposure/facts';
import { ordinaryOf, type Exposure, type Scene } from '../exposure/types';
import { copyView, mixViews, type View } from '../picture/eye';
import { fit, type Corner, type Frame } from '../picture/fit';
import { climbFor, outline, photoView, sculptureView, type Shape } from '../picture/framing';
import type { Slide, Studio } from '../picture/studio';
import { makeMotion, type Motion } from './motion';

export interface Knobs {
  /** 0 is the flat photograph, 1 the sculpture. */
  lift: number;
  /** How long the shutter has been open, as a share of the whole exposure. */
  open: number;
  /** Strength of the tries, the car's own lights, and your line. */
  tries: number;
  drive: number;
  yours: number;
  flash: number;
  /** How strongly the stretch only perfect hands could save is marked, from 0 to 1. */
  band: number;
  /** How bright the last line burns, how much of time above the cut is dimmed, and how much one fan stands out. */
  thread: number;
  sliced: number;
  focus: number;
  /** The snow, the road and the sky. */
  place: number;
  /** The moment the car stands at, in seconds. */
  t: number;
}

export interface Show {
  readonly knobs: Knobs;
  readonly motion: Motion<Knobs>;
  /** False until there's a first photograph. */
  readonly ready: boolean;
  /** The photograph on show, or the nearer of the two it lies between. */
  readonly exposure: Exposure;
  /** How far someone has turned and tipped the sculpture, and how close they've come. */
  readonly turned: { turn: number; tilt: number; near: number };
  /** The flat photo is taken from far enough back to show this place, in metres along the road, also when there are strips in front of it. Null leaves the tripod where it is. */
  reach: { s: number; strips: boolean } | null;
  /** Which side the words are on while the sculpture stands. */
  readonly wordsLeft: boolean;
  /** Spots the light passes through, for keeping names off it. */
  readonly light: readonly Corner[];
  /** The last chance and the end of the story, read between two photographs if need be. */
  readonly edge: number;
  readonly end: number;
  readonly facts: Facts;
  /** The drive a strip is asking for, so the part of the answer that needs no search is right at once. `exact` when the lines on show already belong to it. Null when there's nothing to catch up with. */
  ask(scene: Scene | null, exact?: boolean): void;
  /** Puts another photograph up at once, with the camera where it belongs. */
  cutTo(slide: Slide): void;
  /** Melts whatever is on show into this one. */
  melt(slide: Slide, seconds: number): Promise<void>;
  /** Shows two photographs at once, without waiting. */
  between(from: Slide, to: Slide, mix: number): void;
  /** The car at a moment, read between two photographs if need be. */
  carAt(t: number): CarState;
  /** The car where it passes a place, given in metres before the curve, and when it does. */
  placeAt(before: number): CarState;
  /** Which fan starts at a moment, counted in fans. */
  fanAt(t: number): number;
  /** The fan nearest to a moment: when it starts, and how many of its lines stay. */
  nearest(t: number): Standing;
  /** How high a moment is in the sculpture, in metres. */
  height(t: number): number;
  /** The view that belongs to the present lift. */
  rest(): View;
  shape(): Shape;
  /** True in a window so low that only the essentials fit, like a phone on its side. */
  readonly low: boolean;
  /** Puts the numbers into the picture. `camera` is false while something else holds it. */
  apply(dt: number, camera: boolean): boolean;
}

/** Who makes it from one moment, out of how many that tried. */
export interface Standing {
  t: number;
  ordinary: number;
  ordinaries: number;
  perfect: number;
  perfects: number;
}

/** How much brighter the last line burns than the others, once it's been found. */
export const THREAD = 5;

const blendCars = (a: CarState, b: CarState, mix: number): CarState => {
  const out = { ...a };
  for (const key of Object.keys(a) as (keyof CarState)[]) out[key] = a[key] + (b[key] - a[key]) * mix;
  return out;
};
/** The camera looks down at a slant, so the nearest bit of road it sees is farther away the higher it stands. This share of its distance is in view and clear of the buttons. */
const CLEAR: Record<Shape, number> = { wide: 0.6, tall: 0.5 };
/** The same once the strips are there too, and in a low window, where they take up more of it. */
const CLEAR_OF_STRIPS: Record<Shape, number> = { wide: 0.5, tall: 0.42 }, CLEAR_WHEN_LOW = 0.34, LOW = 460;

/** Moving the words to the other side of the sculpture has to bring the camera this much closer to be worth it. */
const WORTH = 1.12;

/** `frame` is the room the page leaves for the sculpture, with the words on the left or on the right of it. */
export function makeShow(studio: Pick<Studio, 'view' | 'dials' | 'width' | 'height' | 'redraw' | 'show' | 'blend'>, calm: () => boolean, frame: (wordsLeft: boolean) => Frame): Show {
  const knobs: Knobs = { lift: 0, open: 0, tries: 0, drive: 1, yours: 0, flash: 0, band: 0, thread: 0, sliced: 0, focus: 0, place: 1, t: 0 };
  const motion = makeMotion(knobs, studio.view, calm, studio.redraw);
  const turned = { turn: 0, tilt: 0, near: 1 };
  let a!: Slide, b!: Slide, mix = 0;
  let melting: { passed: number; seconds: number; done(): void } | null = null;
  /** The two home views, followed softly so a changed photograph never makes the camera jump. */
  let home: { photo: View; sculpture: View; climb: number } | null = null;
  let wordsLeft = true, light: Corner[] = [], asked: Asked | null = null, caughtUp = false;
  const out: View = copyView(studio.view);

  const between = (read: (exposure: Exposure) => number): number => read(a.exposure) + (read(b.exposure) - read(a.exposure)) * mix;
  const shape = (): Shape => (studio.width < studio.height * 0.9 ? 'tall' : 'wide');

  /** The sculpture as it's turned right now, from where all of it can be seen. */
  function standing(climb: number): View {
    const view = mixViews(sculptureView(a.exposure, shape()), sculptureView(b.exposure, shape()), mix, copyView(out));
    view.turn += turned.turn;
    view.tilt = Math.min(1.35, Math.max(0.06, view.tilt + turned.tilt));
    const [p, q] = [a, b].map(({ exposure }) => outline(exposure, show.low ? 'tall' : shape(), climb));
    light = p.map((one, i) => ({
      x: one.x + (q[i].x - one.x) * mix, y: one.y + (q[i].y - one.y) * mix, high: one.high + (q[i].high - one.high) * mix, free: one.free,
    }));
    // The words go on the side that lets the sculpture be bigger.
    const here = fit(copyView(view), light, studio, frame(wordsLeft), wordsLeft);
    if (shape() === 'tall' || show.low) return here;
    const there = fit(view, light, studio, frame(!wordsLeft), !wordsLeft);
    if (there.far * WORTH > here.far) return here;
    wordsLeft = !wordsLeft;
    return there;
  }

  function follow(dt: number): boolean {
    const photo = mixViews(photoView(a.exposure, shape()), photoView(b.exposure, shape()), mix, copyView(out));
    const climb = between((exposure) => climbFor(exposure, shape())), sculpture = standing(climb);
    if (!home) {
      home = { photo, sculpture, climb };
      return false;
    }
    const was = home.sculpture, pull = calm() ? 1 : 1 - Math.exp(-dt * 6);
    const gap = was.at.distanceTo(sculpture.at) + Math.abs(home.climb - climb) + Math.abs(was.far - sculpture.far) * 0.1 + 30 * (Math.abs(was.aside - sculpture.aside) + Math.abs(was.above - sculpture.above));
    mixViews(home.photo, photo, pull, home.photo);
    // A turn follows the finger at once. Only the camera's distance takes its time.
    const { turn, tilt } = sculpture;
    mixViews(was, sculpture, pull, was);
    was.turn = turn;
    was.tilt = tilt;
    home.climb += (climb - home.climb) * pull;
    return gap > 0.02;
  }

  const show: Show = {
    knobs, motion, turned, shape, reach: null,
    get wordsLeft() { return wordsLeft; },
    get light() { return light; },
    get low() { return studio.height < LOW; },
    get ready() { return Boolean(a); },
    get exposure() { return (mix < 0.5 ? a : b).exposure; },
    get edge() { return between(({ chance, timing }) => (chance.leavesAt === null ? timing.end : (chance.t ?? 0))); },
    get end() { return between(({ timing }) => timing.end); },
    get facts() {
      const shown = mix <= 0 ? factsOf(a.exposure) : mix >= 1 ? factsOf(b.exposure) : mixFacts(factsOf(a.exposure), factsOf(b.exposure), mix);
      return asked ? ahead(shown, asked, caughtUp) : shown;
    },
    ask(scene, exact = false) {
      [asked, caughtUp] = [scene && askAbout(scene), exact];
    },

    cutTo(slide) {
      home = null;
      show.ask(null);
      show.between(slide, slide, 0);
    },
    melt(slide, seconds) {
      const from = a ? (mix <= 0 ? a : mix >= 1 ? b : studio.blend(a, b, mix)) : slide;
      const instant = calm() || seconds <= 0 || from === slide;
      [a, b, mix] = [from, slide, instant ? 1 : 0];
      studio.show(a, b, mix);
      melting?.done();
      melting = null;
      if (instant) return Promise.resolve();
      return new Promise((done) => (melting = { passed: 0, seconds, done }));
    },
    between(from, to, share) {
      melting?.done();
      melting = null;
      [a, b, mix] = [from, to, share];
      studio.show(a, b, mix);
    },
    carAt(t) {
      const read = ({ drive }: Exposure, at: number) => stateAt(drive, at / drive.dt);
      if (mix <= 0) return read(a.exposure, t);
      if (mix >= 1) return read(b.exposure, t);
      // The same share of both stories, not the same second, so a car on the edge stays on the edge.
      const share = (e: Exposure): number => {
        const edge = e.chance.leavesAt === null ? e.timing.end : (e.chance.t ?? 0), here = show.edge;
        return t <= here ? (here > 0.01 ? (t / here) * edge : edge) : edge + ((t - here) / Math.max(0.01, show.end - here)) * (e.timing.end - edge);
      };
      return blendCars(read(a.exposure, share(a.exposure)), read(b.exposure, share(b.exposure)), mix);
    },
    placeAt(metres) {
      const read = ({ drive, road }: Exposure): CarState => {
        const t = passed(drive, road.curve.start - metres);
        return { ...stateAt(drive, t / drive.dt), t };
      };
      return mix <= 0 ? read(a.exposure) : mix >= 1 ? read(b.exposure) : blendCars(read(a.exposure), read(b.exposure), mix);
    },
    fanAt(t) {
      const { moments } = show.exposure.timing;
      let k = 0;
      while (k < moments.length - 2 && moments[k + 1] <= t) k++;
      const gap = moments[k + 1] - moments[k];
      return k + (gap > 1e-4 ? Math.max(0, Math.min(1, (t - moments[k]) / gap)) : 0);
    },
    nearest(t) {
      const { timing, ordinary, perfect, grid } = show.exposure, k = Math.round(show.fanAt(t)), people = ordinaryOf(grid.tries);
      return { t: timing.moments[k], ordinary: ordinary[k], ordinaries: people, perfect: perfect[k], perfects: grid.tries - people };
    },
    height: (t) => studio.dials.climb * studio.dials.lift * t,
    rest() {
      if (!home) follow(0);
      const { photo, sculpture } = home!, near = photo.far;
      if (show.reach !== null) {
        const { road } = show.exposure, { s, strips } = show.reach, i = Math.max(0, Math.min(road.n - 1, Math.round(s / road.ds)));
        const behind = (photo.at.x - road.x[i]) * Math.cos(photo.turn) - (photo.at.z + road.y[i]) * Math.sin(photo.turn);
        photo.far = Math.max(near, (behind + 6) / (strips && show.low ? CLEAR_WHEN_LOW : (strips ? CLEAR_OF_STRIPS : CLEAR)[shape()]));
      }
      mixViews(photo, sculpture, knobs.lift, out);
      photo.far = near;
      out.far *= 1 + (turned.near - 1) * knobs.lift;
      return out;
    },

    apply(dt, camera) {
      let busy = motion.update(dt);
      if (melting) {
        melting.passed += dt;
        const x = Math.min(1, melting.passed / melting.seconds);
        mix = x * x * (3 - 2 * x);
        studio.show(a, b, mix);
        busy = true;
        if (x === 1) {
          const { done } = melting;
          melting = null;
          done();
        }
      }
      if (follow(dt)) busy = true;
      const { dials } = studio, { lift } = knobs;
      dials.lift = lift;
      dials.climb = home!.climb;
      dials.shutter = knobs.open * between(({ timing }) => timing.shutter) + 0.16 * knobs.open;
      dials.ceiling = show.end + 0.5;
      dials.slice = knobs.t;
      dials.fan = show.fanAt(knobs.t);
      dials.sliced = knobs.sliced;
      dials.focus = knobs.focus;
      dials.thread = knobs.thread;
      dials.band = knobs.band;
      dials.stay = knobs.tries * (0.12 + 0.2 * lift);
      dials.lost = knobs.tries * (0.34 - 0.29 * lift);
      dials.drive = knobs.drive * 0.5;
      dials.yours = knobs.yours;
      dials.spill = 0.032 + 1.1 * lift;
      dials.world = knobs.place;
      dials.flash = knobs.flash;
      // From farther away less light arrives, so the shutter stays open longer.
      dials.exposure = 1.2 + (1 - lift) * Math.max(0, Math.min(0.5, (studio.view.far - 55) * 0.008)) + 0.1 * lift;
      if (camera && !motion.travelling) Object.assign(studio.view, { ...show.rest(), at: studio.view.at.copy(out.at) });
      return busy;
    },
  };
  return show;
}
