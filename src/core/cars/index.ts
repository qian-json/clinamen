/** Cars people own, as the numbers the simulation and the 3D model need. */
import type { CarSpec } from '../sim/types';
import { middleHeight } from './heights';

export { findCars } from './find';
export { middleHeight } from './heights';

export type BodyShape = 'hatch' | 'sedan' | 'suv' | 'pickup' | 'van';

export interface OwnCar {
  /** "2019 Honda Civic sedan", or "Honda Civic sedan, 2016 to 2021" when nobody said a year, or "SUV" for one of the five to start from. */
  name: string;
  shape: BodyShape;
  spec: CarSpec;
}

/** Has to be shown wherever cars from the list are used. The licence asks for the second sentence word for word. */
export const CAR_CREDIT = {
  text: 'Car sizes and weights: Canadian Vehicle Specifications, Transport Canada. Contains information licensed under the Open Government Licence – Canada.',
  licence: 'https://open.canada.ca/en/open-government-licence-canada',
  data: 'https://open.canada.ca/data/en/dataset/913f8940-036a-45f2-a5f2-19bde76c1252',
} as const;

const car = (name: string, shape: BodyShape, length: number, width: number, tall: number, wheelbase: number, mass: number, frontShare: number): OwnCar =>
  ({ name, shape, spec: { length, width, tall, wheelbase, mass, frontShare, height: middleHeight(tall, shape) } });

/**
 * One of each shape, for anyone who doesn't look theirs up. Each is the middle of the common cars of that
 * kind sold from 2015 on, 10 to 30 entries of the same list.
 */
export const STARTERS: readonly OwnCar[] = [
  car('Small car', 'hatch', 4.06, 1.7, 1.48, 2.53, 1170, 0.61),
  car('Sedan', 'sedan', 4.72, 1.82, 1.45, 2.74, 1460, 0.61),
  car('SUV', 'suv', 4.6, 1.84, 1.68, 2.69, 1610, 0.58),
  car('Pickup', 'pickup', 5.86, 2.03, 1.96, 3.68, 2340, 0.58),
  car('Van', 'van', 5.17, 2.0, 1.77, 3.08, 2050, 0.55),
];
