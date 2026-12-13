/** Whole distances, the way road signs give them. No page needed, so the worker and the tests can use it too. */
import { feetToMetres, metresToFeet, type UnitSystem } from '../../../core/sim';

/** Steps a distance goes in: 10 ft or 5 m, and 5 ft when it's short. */
export const stepFor = (value: number, units: UnitSystem): number => (units === 'us' && value >= 100 ? 10 : 5);

/** The next whole distance that's at least this long, in metres. Never 0, so no sign can say so. */
export function wholeDistance(metres: number, units: UnitSystem): number {
  const value = units === 'us' ? metresToFeet(metres) : metres;
  const step = stepFor(value, units);
  const whole = Math.max(1, Math.ceil(value / step - 0.02)) * step;
  return units === 'us' ? feetToMetres(whole) : whole;
}
