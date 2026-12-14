/**
 * The one way to turn a curve into a question for the simulation, so the map, the table and the drive can't disagree about
 * where to slow down. Below that, the piece of road that one drive needs.
 */
import { addHeights, toRoad, type RealCurve } from '../../core/road';
import { extendBack, gripOn, kmhToMps, moveSpots, mphToMps, paceFor, type CarSpec, type Road, type Setup, type SlowDown, type SurfaceId, type TyreId } from '../../core/sim';
import { units } from '../units';

/** Straight road added in front of what the map knows, in metres. On bare ice the sign can stand more than half a mile back. */
const FARTHER = 1500;
/** Longest to wait for how high the land is, in ms. Without it the road keeps its real shape and lies flat. */
const PATIENCE = 1200;

const roads = new WeakMap<RealCurve, Road>();
const settling = new WeakMap<RealCurve, Promise<Road>>();

/**
 * The road a curve is asked about: its real way in with every bend, and a straight in front of that. Flat until
 * `settleRoad` is done. Spots in an answer are metres along this road, and so is `road.curve.start`.
 */
export function wholeRoad(curve: RealCurve): Road {
  let road = roads.get(curve);
  if (!road) roads.set(curve, (road = extendBack(toRoad(curve), FARTHER)));
  return road;
}

/**
 * Gives a curve's road its real hills, if they come in time, and then never changes it again. Wait for this before showing
 * an answer. Asking twice gives the same road, so the drive gets exactly the one the table showed.
 */
export function settleRoad(curve: RealCurve): Promise<Road> {
  let settled = settling.get(curve);
  if (!settled) {
    const late = new Promise<RealCurve>((done) => setTimeout(() => done(curve), PATIENCE));
    const higher = curve.heights || !curve.at ? Promise.resolve(curve) : Promise.race([addHeights(curve).catch(() => curve), late]);
    settled = higher.then((best) => {
      if (best !== curve) roads.set(curve, extendBack(toRoad(best), FARTHER));
      return wholeRoad(curve);
    });
    settling.set(curve, settled);
  }
  return settled;
}

/** What someone has chosen, as far as the simulation cares. */
export interface Choice {
  /** Metres a second. */
  speed: number;
  car: { spec: CarSpec };
  tyres: TyreId;
}

/** What to hand to `roughSlowDown`, `sim.slowDown`, `sim.ignoring` or `paceFor`. Speeds on signs come in round steps. */
export function questionOf(curve: RealCurve, { speed, car, tyres }: Choice, surface: SurfaceId): { road: Road; setup: Setup } {
  const step = units.now === 'us' ? mphToMps(5) : kmhToMps(10);
  return { road: wholeRoad(curve), setup: { speed, grip: gripOn(surface, tyres), car: car.spec, surface, step } };
}

export interface Course {
  road: Road;
  setup: Setup;
  /** Where to slow down, in metres along `road`. */
  slow: SlowDown;
  /** Where the car starts. */
  from: number;
  /** The most someone should be doing at a spot, m/s: the chosen speed up to the sign, and then what it takes to obey it. */
  most(s: number): number;
}

/** Seconds before the sign where the car starts. With no sign, seconds before the curve. */
const CALM = 3, UNSIGNED = 5.5;
/** Road kept behind the car, in metres, for the camera to stand on. */
const BEHIND = 45;

/** Where the car sets off for a drive, in metres along the road. Below 0 when the road is too short for it. */
export const startOf = (road: Road, { speed }: Setup, slow: SlowDown): number =>
  Math.min(slow.kind === 'slow' ? slow.start - CALM * speed : Infinity, road.curve.start - UNSIGNED * speed);

/** How much of the front of a road nobody will see, in metres, when these are the drives there could be on it. */
export const unseen = (road: Road, drives: readonly { setup: Setup; slow: SlowDown }[]): number =>
  Math.max(0, Math.floor((Math.min(...drives.map(({ setup, slow }) => startOf(road, setup, slow))) - BEHIND) / road.ds) * road.ds);

/** The same road without that part. */
export function cutFrom(road: Road, metres: number): Road {
  const first = Math.round(metres / road.ds), { start, end } = road.curve;
  const [x, y, psi, kappa, z] = [road.x, road.y, road.psi, road.kappa, road.z].map((numbers) => numbers.slice(first));
  return { ...road, n: road.n - first, x, y, psi, kappa, z, curve: { ...road.curve, start: start - metres, end: end - metres } };
}

/** One drive on a road that was cut `metres` short. `slow` still counts along the whole road. */
export function courseOn(road: Road, setup: Setup, slow: SlowDown, metres: number): Course {
  const here = moveSpots(slow, -metres);
  const pace = here.kind === 'slow' ? paceFor(road, setup, here) : null;
  return { road, setup, slow: here, from: Math.max(0, startOf(road, setup, here)), most: (s) => pace?.(s) ?? Infinity };
}
