/** What someone picked last time: speed, road, car, tyres and units. Kept in this browser and nowhere else. */
import { STARTERS, type BodyShape, type OwnCar } from '../../core/cars';
import { mphToMps, SURFACES, type CarSpec, type SurfaceId, type TyreId } from '../../core/sim';
import { roundSpeed, units } from '../units';

export interface Choices {
  /** The fastest they go, in metres a second. Many roads are slower. */
  speed: number;
  surface: SurfaceId;
  car: OwnCar;
  tyres: TyreId;
  /** They've opened a sign before, so nobody has to tell them how. */
  tapped: boolean;
  /** The same for the toy car on the board, which opens tires and car. */
  carTapped: boolean;
  /** Their last drive was a free one, so that's the kind got ready next time. */
  freeLast: boolean;
  /** In free drive, leaving the road ends the run. Off, they drive on. */
  crashes: boolean;
}

const KEY = 'already-crashed';
const FIRST: Choices = { speed: mphToMps(40), surface: 'dry', car: STARTERS[2], tyres: 'allSeason', tapped: false, carTapped: false, freeLast: false, crashes: true };
/** 10 to 120 miles an hour. */
const [SLOWEST, FASTEST] = [4.4, 54];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The least and most each number of a real car can be, so nothing odd from a link or an old visit gets driven. */
const CARS: Record<keyof CarSpec, [number, number]> = {
  length: [2.4, 7.5], width: [1.3, 2.6], tall: [1, 3.2], wheelbase: [1.6, 5], mass: [500, 5000], frontShare: [0.3, 0.75], height: [0.3, 1.3],
};
export const SPEC_KEYS = Object.keys(CARS) as (keyof CarSpec)[];

export const aSurface = (value: unknown): SurfaceId | null => SURFACES.find(({ id }) => id === value)?.id ?? null;
export const aTyre = (value: unknown): TyreId | null => (value === 'allSeason' || value === 'winter' || value === 'worn' ? value : null);
export const aSpeed = (value: unknown): number | null => (typeof value === 'number' && value >= SLOWEST && value <= FASTEST ? value : null);
export const starter = (shape: unknown): OwnCar | null => STARTERS.find((car) => car.shape === shape) ?? null;

export function aCar(value: unknown): OwnCar | null {
  if (!isObject(value) || typeof value.name !== 'string' || !isObject(value.spec)) return null;
  const { name, shape, spec } = value;
  if (!starter(shape) || !SPEC_KEYS.every((key) => typeof spec[key] === 'number' && (spec[key] as number) >= CARS[key][0] && (spec[key] as number) <= CARS[key][1])) return null;
  return { name: name.slice(0, 80), shape: shape as BodyShape, spec: Object.fromEntries(SPEC_KEYS.map((key) => [key, spec[key]])) as unknown as CarSpec };
}

export function loadChoices(): Choices {
  let kept: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (isObject(value)) kept = value;
  } catch {
    // A browser that keeps nothing still works, it just starts fresh.
  }
  if (kept.units === 'us' || kept.units === 'metric') [units.now, units.chosen] = [kept.units, true];
  return {
    speed: roundSpeed(aSpeed(kept.speed) ?? FIRST.speed),
    surface: aSurface(kept.surface) ?? FIRST.surface,
    car: aCar(kept.car) ?? FIRST.car,
    tyres: aTyre(kept.tyres) ?? FIRST.tyres,
    tapped: kept.tapped === true,
    carTapped: kept.carTapped === true,
    freeLast: kept.freeLast === true,
    crashes: kept.crashes !== false,
  };
}

export function saveChoices(choices: Choices): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...choices, units: units.chosen ? units.now : undefined }));
  } catch {
    // Full, or not allowed. Nothing to do about it.
  }
}
