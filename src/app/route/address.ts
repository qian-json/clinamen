/**
 * The page's address: which curve is open and what's set. It's also the link people share, so it holds everything the answer
 * depends on: the curve's shape, its hills and its place. It always opens on the table, also when it was copied on a drive.
 */
import type { OwnCar } from '../../core/cars';
import { addHeights, builtInCurve, decodeShare, encodeShare, type RealCurve } from '../../core/road';
import { tidyName } from '../../core/road/share';
import { gripOn, kmhToMps, mphToMps, mpsToKmh, mpsToMph, SURFACES } from '../../core/sim';
import { settleRoad } from '../drive/course';
import type { TableVisit } from '../table/table';
import { aCar, aSurface, aTyre, SPEC_KEYS, starter } from '../ui/choices';

/** A starter is just its shape. A real car is its shape, its numbers and its name. */
const writeCar = ({ name, shape, spec }: OwnCar): string =>
  (starter(shape)?.name === name ? shape : [shape, ...SPEC_KEYS.map((key) => `${Math.round(spec[key] * 1000) / 1000}`), name].join('~'));

function readCar(text: string | null): OwnCar | null {
  const [shape, ...rest] = (text ?? '').split('~');
  if (!rest.length) return starter(shape);
  return aCar({ shape, name: rest.slice(SPEC_KEYS.length).join('~'), spec: Object.fromEntries(SPEC_KEYS.map((key, i) => [key, Number(rest[i])])) });
}

/** The hills each road was answered with, for curves that don't hold them themselves. */
const hills = new WeakMap<RealCurve, number[]>();

/** Waits until a curve's road is settled and keeps its hills for the address. Flat ones too, when that's what the answer went by. */
export async function keepHills(curve: RealCurve): Promise<void> {
  if (curve.heights || !curve.at || hills.has(curve)) return;
  const flat = (await settleRoad(curve)).z.every((z) => z === 0);
  const { heights } = flat ? { heights: curve.points.map(() => 0) } : await addHeights(curve);
  if (heights) hills.set(curve, heights);
}

/** The longest place a link carries, in letters. */
const LONGEST_PLACE = 80;

export function writeAddress({ curve, name, place, speed, surface, car, tyres }: TableVisit): string {
  const code = encodeShare({ road: { ...curve, name, heights: curve.heights ?? hills.get(curve) }, speed, grip: gripOn(surface, tyres) });
  const rest = new URLSearchParams({ road: surface, tires: tyres, car: writeCar(car) });
  // The county and state under the name, which the curve's own code doesn't hold.
  if (place) rest.set('in', tidyName(place, LONGEST_PLACE));
  return `#${code}&${rest}`;
}

/** Links round speeds to a hundredth, and 35 mph a hair too fast can need a sign where 35 doesn't. So back to the whole number it was. */
function wholeSpeed(speed: number): number {
  const near = [mphToMps(Math.round(mpsToMph(speed))), kmhToMps(Math.round(mpsToKmh(speed)))].sort((a, b) => Math.abs(a - speed) - Math.abs(b - speed))[0];
  return Math.abs(near - speed) < 0.006 ? near : speed;
}

/** Null for an address without a curve, and for one that's damaged. `fallback` fills in what a short link doesn't say. */
export function readAddress(hash: string, fallback: Pick<TableVisit, 'car' | 'tyres'>): TableVisit | null {
  const [code, ...rest] = hash.replace(/^#/, '').split('&');
  const shared = decodeShare(code);
  const curve = shared && (typeof shared.road === 'string' ? builtInCurve(shared.road) : shared.road);
  if (!shared || !curve) return null;
  const said = new URLSearchParams(rest.join('&'));
  return {
    curve, name: curve.name, place: curve.place || tidyName(said.get('in') ?? '', LONGEST_PLACE), speed: wholeSpeed(shared.speed),
    surface: aSurface(said.get('road')) ?? [...SURFACES].sort((a, b) => Math.abs(a.grip - shared.grip) - Math.abs(b.grip - shared.grip))[0].id,
    car: readCar(said.get('car')) ?? fallback.car, tyres: aTyre(said.get('tires')) ?? fallback.tyres,
  };
}
