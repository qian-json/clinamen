/**
 * What the thermometer means. Ice gets slipperier as it warms towards melting: in 1940 tests cars took about
 * twice as far to stop at 32°F as at 0°F. Then it melts and the road is back. In between we join the dots.
 */
export const COLDEST = 0;
export const WARMEST = 50;
const FREEZING = 32;
const COLD_ICE = 0.15;
const WET_ICE = 0.075;
const WET_ROAD = 0.6;
const DRY_ROAD = 0.8;

const between = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Grip we give the tyres at a temperature in °F. */
export function gripAt(degrees: number): number {
  if (degrees <= FREEZING) return between(COLD_ICE, WET_ICE, Math.max(0, degrees) / FREEZING);
  if (degrees <= 40) return between(WET_ICE, WET_ROAD, ((degrees - FREEZING) / 8) ** 1.6);
  return between(WET_ROAD, DRY_ROAD, Math.min(1, (degrees - 40) / 8));
}

/** The other way round, for links that only carry the grip. */
export function degreesFor(grip: number): number {
  if (grip <= COLD_ICE) return Math.max(0, Math.min(FREEZING, (FREEZING * (COLD_ICE - grip)) / (COLD_ICE - WET_ICE)));
  for (let degrees = FREEZING; degrees < WARMEST; degrees += 0.25) if (gripAt(degrees) >= grip) return degrees;
  return WARMEST;
}

export function roadName(degrees: number): string {
  if (degrees < 29) return 'Cold ice';
  if (degrees < 34) return 'Melting ice';
  if (degrees < 38) return 'Slush';
  if (degrees < 46) return 'Wet road';
  return 'Dry road';
}
