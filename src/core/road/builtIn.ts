/** Real curves that load with the page, so there's always a road to drive with no network at all. */
import list from './builtIn.json';
import type { RealCurve } from './realCurve';
import { unpackCurve } from './share';

export interface BuiltInCurve extends RealCurve {
  id: string;
  at: { lat: number; lon: number };
}

/** In the order worth showing them. */
export const builtInCurves: readonly BuiltInCurve[] = list.map(({ id, name, place, lat, lon, shape }) => {
  const curve = unpackCurve(shape);
  if (!curve) throw new Error(`The built-in curve "${id}" is damaged.`);
  return { ...curve, id, name, place, at: { lat, lon } };
});

export const builtInCurve = (id: string): BuiltInCurve | undefined => builtInCurves.find((curve) => curve.id === id);
