/** Cars people own, as the numbers the simulation and the 3D model need. */
import type { CarSpec } from '../sim/types';

export type BodyShape = 'hatch' | 'sedan' | 'suv' | 'pickup' | 'van';

export interface OwnCar {
  /** "2019 Honda Civic", or "SUV" for one of the five to start from. */
  name: string;
  shape: BodyShape;
  spec: CarSpec;
}

const car = (name: string, shape: BodyShape, length: number, width: number, tall: number, wheelbase: number, mass: number, frontShare: number, height: number): OwnCar =>
  ({ name, shape, spec: { length, width, tall, wheelbase, mass, frontShare, height } });

/** One of each shape, for anyone who doesn't look theirs up. */
export const STARTERS: readonly OwnCar[] = [
  car('Small car', 'hatch', 4.1, 1.74, 1.5, 2.55, 1200, 0.62, 0.53),
  car('Sedan', 'sedan', 4.75, 1.83, 1.44, 2.75, 1450, 0.6, 0.53),
  car('SUV', 'suv', 4.6, 1.86, 1.68, 2.69, 1600, 0.58, 0.64),
  car('Pickup', 'pickup', 5.85, 2.03, 1.94, 3.68, 2250, 0.58, 0.73),
  car('Van', 'van', 5.15, 2.0, 1.75, 3.05, 2000, 0.56, 0.69),
];
