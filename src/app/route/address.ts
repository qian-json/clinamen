/**
 * The page's address: which curve is open, what's set, and whether it's being driven. It holds the curve's shape, so the link
 * opens anywhere without a map. Like the share code inside it, it doesn't say where the road is.
 */
import type { OwnCar } from '../../core/cars';
import { builtInCurve, decodeShare, encodeShare, type RealCurve } from '../../core/road';
import { gripOn, SURFACES } from '../../core/sim';
import type { TableVisit } from '../table/table';
import { aCar, aSurface, aTyre, SPEC_KEYS, starter } from '../ui/choices';

export interface Address {
  visit: TableVisit;
  driving: boolean;
}

/** A starter is just its shape. A real car is its shape, its numbers and its name. */
const writeCar = ({ name, shape, spec }: OwnCar): string =>
  (starter(shape)?.name === name ? shape : [shape, ...SPEC_KEYS.map((key) => `${Math.round(spec[key] * 1000) / 1000}`), name].join('~'));

function readCar(text: string | null): OwnCar | null {
  const [shape, ...rest] = (text ?? '').split('~');
  if (!rest.length) return starter(shape);
  return aCar({ shape, name: rest.slice(SPEC_KEYS.length).join('~'), spec: Object.fromEntries(SPEC_KEYS.map((key, i) => [key, Number(rest[i])])) });
}

export function writeAddress({ curve, name, speed, surface, car, tyres }: TableVisit, driving: boolean): string {
  const code = encodeShare({ road: { ...curve, name }, speed, grip: gripOn(surface, tyres) });
  const rest = new URLSearchParams({ road: surface, tires: tyres, car: writeCar(car), ...(driving ? { drive: '' } : {}) });
  return `#${code}&${rest}`;
}

/** Null for an address without a curve, and for one that's damaged. `fallback` fills in what an older link doesn't say. */
export function readAddress(hash: string, fallback: Pick<TableVisit, 'car' | 'tyres'>, at?: RealCurve['at']): Address | null {
  const [code, ...rest] = hash.replace(/^#/, '').split('&');
  const shared = decodeShare(code);
  const road = shared && (typeof shared.road === 'string' ? builtInCurve(shared.road) : shared.road);
  if (!shared || !road) return null;
  const said = new URLSearchParams(rest.join('&'));
  const curve: RealCurve = at ? { ...road, at } : road;
  return {
    visit: {
      curve, name: curve.name, place: curve.place, speed: shared.speed,
      surface: aSurface(said.get('road')) ?? [...SURFACES].sort((a, b) => Math.abs(a.grip - shared.grip) - Math.abs(b.grip - shared.grip))[0].id,
      car: readCar(said.get('car')) ?? fallback.car, tyres: aTyre(said.get('tires')) ?? fallback.tyres,
    },
    driving: said.has('drive'),
  };
}
