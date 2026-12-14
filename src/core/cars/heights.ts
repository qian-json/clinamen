/**
 * How high a car's centre of mass is, worked out from its roof. Canada's data doesn't say, but the US
 * road safety agency measures it: its static stability factor is track / (2 x height of the centre of mass).
 *
 * Source: NHTSA's 5-Star ratings file, column STATIC_STABI_FACTOR, read 13 December 2026
 * (https://static.nhtsa.gov/nhtsa/downloads/Safercar/Safercar_data.csv), model years 2001 to 2026. The formula
 * is in NHTSA report DOT HS 809 868. We matched 1,282 rated cars to their roof height and track in the
 * Canadian data and took the middle ratio for each kind. Nine in ten of those cars come out within the
 * error given here.
 */
import type { BodyShape } from '.';

/** Height of the centre of mass as a share of the height of the roof, and the error in metres. */
export const HEIGHTS: Record<'car' | 'suv' | 'pickup' | 'van' | 'electric', { share: number; error: number; cars: number }> = {
  car: { share: 0.374, error: 0.026, cars: 376 },
  suv: { share: 0.382, error: 0.036, cars: 741 },
  pickup: { share: 0.38, error: 0.044, cars: 98 },
  van: { share: 0.376, error: 0.052, cars: 33 },
  // The battery is under the floor.
  electric: { share: 0.342, error: 0.083, cars: 34 },
};

/** The tallest car any of this was measured on. A cargo van's high roof is mostly air. */
const TALLEST = 2.09;

export function middleHeight(tall: number, shape: BodyShape, electric = false) {
  const kind = electric ? 'electric' : shape === 'hatch' || shape === 'sedan' ? 'car' : shape;
  return Math.round(Math.min(tall, TALLEST) * HEIGHTS[kind].share * 1000) / 1000;
}
