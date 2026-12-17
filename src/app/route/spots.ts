/**
 * Where to start slowing down for every curve on the map, on each of the five roads at once, so turning the dial only
 * looks an answer up. It's the same instant answer the table gives while its knob turns. Where that says a speed is only
 * just fine, the simulated car gets to check. A curve takes a few milliseconds, so they're worked out a few at a time.
 */
import type { OwnCar } from '../../core/cars';
import { cutCurve, onMap, type RealCurve } from '../../core/road';
import { gradeRoad } from '../../core/road/elevation';
import type { LatLon } from '../../core/road/geo';
import { lengthOf } from '../../core/road/realCurve';
import type { RoadCurve } from '../../core/road/pick';
import { roughInSteps, slowDownInSteps, SURFACES, type Road, type Setup, type SlowDown, type SurfaceId, type TyreId } from '../../core/sim';
import { questionOf, settleRoad, wholeRoad } from '../drive/course';
import { letPageDraw } from '../../core/pace';
import { parked, someone } from '../ui/parked';
import { units } from '../units';
import { usualSpeed, type WholeRoad } from './wholeRoad';

export interface Driving {
  /** Metres a second. */
  speed: number;
  car: OwnCar;
  tyres: TyreId;
}

/** One curve, as you meet it driving one way. */
export interface Bend {
  road: WholeRoad;
  curve: RoadCurve;
}

/** A curve with its answers. */
export interface Spot extends Bend {
  /** How fast you'd come to it, in metres a second. */
  speed: number;
  /** Metres before the curve to start slowing down, as the table will say. 0 where that speed is already right. */
  back: Record<SurfaceId, number>;
  /**
   * Where the sign stands on the map. When another bend on the way is the reason to start so early, that bend has a sign of
   * its own here, and this one stands after it.
   */
  stand: Record<SurfaceId, number>;
  /** Metres before the curve from which slowing down is too late. 0 where holding that speed would work out, and on ice until the simulated car has had a look. */
  late: Record<SurfaceId, number>;
  /** Whether the table has a full answer for it, once the simulated car has had a look. */
  sure: Partial<Record<SurfaceId, boolean>>;
  /** The hills under its road are in the answer. */
  grounded: boolean;
}

/** How high the land is at a place, in metres, or null where that isn't known yet. */
export type Ground = (at: LatLon) => number | null;

/** As fast as asked, but no faster than people drive that kind of road. */
export const speedOn = (road: WholeRoad, speed: number): number => Math.min(speed, usualSpeed(road.kind));

/** Stands for "too slippery": no spot is early enough. The road is red for a good way before such a curve, in metres. */
export const NOWHERE = 900;
const RED = 200;
/** A curve that's fine with less room to spare than this gets the full answer, which can say otherwise. 1 is none to spare. */
const EDGE = 1.25;
/** How long the map's own land gets to come in before asking for more, in ms, and for how many curves at most. */
const UNSETTLED = 2500;
const MOST = 20;
/** Longest to keep the page busy in one go, in ms. */
const SLICE = 5;

/** Would the hills under this one be known now? */
const hasGround = (bend: Bend, ground: Ground) => ground(bend.curve.at) !== null;

/** A way down this steep is assumed where the hills aren't known yet, so a sign only ever moves closer to its curve once they are. */
const CAREFUL = 0.03;

interface Cut {
  real: RealCurve;
  /** Its road has its hills, so the answer won't change any more. */
  grounded: boolean;
  /** Someone has opened it, so from now on it stays the very same one. */
  opened: boolean;
}
const cuts = new WeakMap<RoadCurve, Cut>();

function cut({ road, curve }: Bend): Cut {
  let made = cuts.get(curve);
  if (!made) cuts.set(curve, (made = { real: cutCurve(road, curve, { place: road.place }), grounded: false, opened: false }));
  return made;
}

/** The curve by itself, for the table. */
export const realCurve = (bend: Bend): RealCurve => cut(bend).real;

/** The same, for good. */
export function openCurve(bend: Bend): RealCurve {
  const made = cut(bend);
  made.opened = true;
  return made.real;
}

/** Takes the hills from the map's own land. They stay with the curve, so the table and the drive ask about the very same road. */
function addGround(made: Cut, ground: Ground): void {
  const spots = !made.grounded && !made.opened && onMap(made.real);
  if (!spots) return;
  const heights = spots.map(ground);
  if (heights.some((height) => height === null)) return;
  made.real = { ...made.real, heights: gradeRoad(heights as number[], lengthOf(made.real.points) / (made.real.points.length - 1)) };
  made.grounded = true;
}

function roadFor({ real, grounded }: Cut): Road {
  if (grounded) return wholeRoad(real);
  const spacing = lengthOf(real.points) / (real.points.length - 1);
  return wholeRoad({ ...real, heights: real.points.map((_, i) => -i * spacing * CAREFUL) });
}

/** `speed` is how fast they come to it, when that's not up to the road. */
export function spotFor(bend: Bend, driving: Driving, ground: Ground = () => null, speed = speedOn(bend.road, driving.speed)): Spot {
  const steps = spotInSteps(bend, driving, ground, speed);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** The same in small pieces: the simulated car's check can take tens of milliseconds. */
function* spotInSteps(bend: Bend, { car, tyres }: Driving, ground: Ground, speed: number): Generator<void, Spot, void> {
  const made = cut(bend);
  addGround(made, ground);
  const road = roadFor(made);
  const spot: Spot = { road: bend.road, curve: bend.curve, speed, grounded: made.grounded, back: none(), stand: none(), late: none(), sure: {} };
  for (const { id } of SURFACES) {
    // Each road's answer is a piece of its own.
    yield;
    const { setup } = questionOf(made.real, { speed, car, tyres }, id);
    let answer: SlowDown = yield* roughInSteps(road, setup);
    if (answer.kind === 'fine' && answer.speed < speed * EDGE) answer = yield* slowDownInSteps(road, setup);
    const before = (s: number) => Math.max(0, road.curve.start - s);
    if (answer.kind === 'fine') continue;
    if (answer.kind !== 'slow') {
      spot.back[id] = NOWHERE;
      spot.stand[id] = spot.late[id] = RED;
      continue;
    }
    spot.back[id] = spot.stand[id] = before(answer.start);
    if (answer.bend) spot.stand[id] = Math.min(spot.back[id], before(answer.bend.end));
    if (id !== 'ice') spot.late[id] = Math.min(spot.stand[id], before(answer.tooLate));
  }
  return spot;
}
const none = (): Record<SurfaceId, number> => ({ dry: 0, rain: 0, gravel: 0, snow: 0, ice: 0 });

/** What the simulated car is asked about a curve, the same as on the table. */
export function fullQuestion(spot: Spot, surface: SurfaceId, { car, tyres }: Driving): { road: Road; setup: Setup } {
  const made = cut(spot);
  return { road: roadFor(made), setup: questionOf(made.real, { speed: spot.speed, car, tyres }, surface).setup };
}

/** Less than this, in metres before the curve, and holding that speed only just goes wrong. */
const BARELY = 3;

/**
 * The ones that matter most first: on a road people really drive that fast, where holding your speed throws you off, and
 * then by how early you'd have to start. Where nothing helps comes after those, then the ones the table has no answer for,
 * and curves that need nothing come last.
 */
export function ranked(spots: readonly Spot[], surface: SurfaceId): Spot[] {
  const fastest = Math.max(...spots.map(({ speed }) => speed));
  // On ice nearly every curve throws you off, so that says nothing there. One behind another bend tells a longer story than most.
  const group = ({ back, stand, late, sure, speed }: Spot) => (!stand[surface] ? 0 : sure[surface] === false ? 0.5 : back[surface] === NOWHERE ? 1 : 1 + (stand[surface] < back[surface] - 1 ? 0 : 0.5) + (late[surface] > BARELY && surface !== 'ice' ? 1 : 0) + (speed > fastest - 0.1 ? 2 : 0));
  return [...spots].sort((a, b) => group(b) - group(a) || b.stand[surface] - a.stand[surface]);
}

export interface SpotFinder {
  /**
   * Work these out. `found` gets them all at once, in the same order, and once more when hills have come in that the map
   * didn't have. Whatever was being worked out before is dropped.
   */
  ask(bends: readonly Bend[], driving: Driving): void;
}

export function createSpotFinder(ground: Ground, found: (spots: readonly Spot[]) => void): SpotFinder {
  let timer = 0;
  let round = 0;
  /** Answers so far, for one speed, car and set of tyres. */
  let known = new Map<RoadCurve, Spot>();
  let knownFor = '';
  return {
    ask(bends, driving) {
      clearTimeout(timer);
      const mine = ++round;
      const asked = JSON.stringify([driving.speed, driving.car.spec, driving.tyres, units.now]);
      if (asked !== knownFor) known = new Map();
      knownFor = asked;
      // Only what's still on the map is worth keeping.
      known = new Map(bends.flatMap(({ curve }) => (known.has(curve) ? [[curve, known.get(curve)!]] : [])));
      const tried = new Set<RoadCurve>();
      /** The curve being worked out, which can take more than one go. */
      let doing: { bend: Bend; steps: Generator<void, Spot, void> } | null = null;
      const work = () => {
        if (someone.driving) return void (timer = setTimeout(work, 250) as unknown as number);
        const until = performance.now() + SLICE;
        const later = () => void (timer = setTimeout(work, 8) as unknown as number);
        for (const bend of bends) {
          if (!doing) {
            const before = known.get(bend.curve);
            if (before && (before.grounded || tried.has(bend.curve))) continue;
            // Worth asking again only when the hills have come in since.
            if (before && !hasGround(bend, ground)) continue;
            if (performance.now() > until) return later();
            tried.add(bend.curve);
            doing = { bend, steps: spotInSteps(bend, driving, ground, speedOn(bend.road, driving.speed)) };
          }
          if (doing.bend !== bend) continue;
          for (;;) {
            const { done, value } = doing.steps.next();
            if (done) {
              known.set(bend.curve, value);
              doing = null;
              break;
            }
            if (performance.now() > until) return later();
          }
        }
        found(bends.map(({ curve }) => known.get(curve)!));
        // Hearing that, they may have asked for others already.
        if (mine !== round) return;
        if (bends.some(({ curve }) => !known.get(curve)!.grounded)) timer = setTimeout(() => void settle(), UNSETTLED) as unknown as number;
      };
      // The map's own land didn't reach all the way back along these, so their hills come from the map server.
      const settle = async () => {
        const missing = [...known.values()].filter(({ grounded }) => !grounded).slice(0, MOST);
        for (const spot of missing) {
          await parked();
          const made = cut(spot);
          const road = await settleRoad(made.real);
          if (mine !== round) return;
          made.grounded = road.z.some((z) => z !== 0);
          if (!made.grounded) continue;
          const steps = spotInSteps(spot, driving, ground, speedOn(spot.road, driving.speed));
          for (let until = performance.now() + SLICE; ;) {
            const { done, value } = steps.next();
            if (done) {
              known.set(spot.curve, value);
              break;
            }
            if (performance.now() < until) continue;
            await letPageDraw();
            if (mine !== round) return;
            until = performance.now() + SLICE;
          }
        }
        found(bends.map(({ curve }) => known.get(curve)!));
      };
      work();
    },
  };
}
