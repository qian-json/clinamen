/** The piece of road one drive needs: from a few calm seconds before the sign to the end of the real road. */
import { toRoad, type RealCurve } from '../../core/road';
import { extendBack, type Road, type Setup, type SlowDown } from '../../core/sim';
import { approachTo } from './approach';

export interface Course {
  road: Road;
  setup: Setup;
  /** Where to slow down, in metres along `road`. */
  slow: SlowDown;
  /** Where the car starts. */
  from: number;
}

/** Straight road added in front, in metres, the same as on the table, so one answer fits both. */
const FARTHER = 1500;
/** Seconds before the sign where the car starts. With no sign, seconds before the curve. */
const CALM = 3, UNSIGNED = 5.5;
/** Road kept behind the car, in metres, for the camera to stand on. */
const BEHIND = 45;

/** The road a curve's answer is worked out on. `SlowDown` spots count from where this one begins. */
export const wholeRoad = (curve: RealCurve): Road => extendBack(approachTo(toRoad(curve)), FARTHER);

export function courseOn(whole: Road, setup: Setup, slow: SlowDown): Course {
  const { start } = whole.curve;
  const wanted = slow.kind === 'slow' ? slow.start - CALM * setup.speed : start - UNSIGNED * setup.speed;
  const first = Math.max(0, Math.floor((Math.min(wanted, start - CALM * setup.speed) - BEHIND) / whole.ds));
  const cut = first * whole.ds;
  return {
    road: cutFrom(whole, first),
    setup,
    slow: slow.kind === 'slow' ? { ...slow, start: slow.start - cut, tooLate: slow.tooLate - cut } : slow,
    from: Math.max(0, wanted - cut),
  };
}

function cutFrom(road: Road, first: number): Road {
  const cut = first * road.ds, { start, end } = road.curve;
  const [x, y, psi, kappa, z] = ([road.x, road.y, road.psi, road.kappa, road.z]).map((numbers) => numbers.slice(first));
  return { ...road, n: road.n - first, x, y, psi, kappa, z, curve: { ...road.curve, start: start - cut, end: end - cut } };
}

/** The most someone should be doing at a spot: the chosen speed up to the sign, then evenly down to the sign's speed. */
export function speedFor({ road, setup, slow }: Course, s: number): number {
  if (slow.kind !== 'slow') return Infinity;
  const left = Math.max(0, Math.min(1, (road.curve.start - s) / Math.max(1, road.curve.start - slow.start)));
  return Math.sqrt(slow.speed ** 2 + (setup.speed ** 2 - slow.speed ** 2) * left);
}
