/** Everything the parts of a car need to know about the car they belong to. */
import type { Design } from './design';
import { regionsOf } from './regions';
import { shadeOf } from './shade';
import { shapeOf } from './shape';

export type Model = ReturnType<typeof modelOf>;

export function modelOf(design: Design) {
  const shape = shapeOf(design), regions = regionsOf(shape);
  return { ...shape, regions, shadeAt: shadeOf(shape, regions) };
}
