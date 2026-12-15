/**
 * What the road is probably like somewhere right now, from Open-Meteo. It's free without a key for sites that don't make money,
 * asks for a credit next to the weather, and gets no more than a spot rounded to about 10 km. If it's slow or silent, nothing happens.
 */
import type { LatLon } from '../../core/road/geo';
import { fetchJson } from '../../core/road/net';
import type { SurfaceId } from '../../core/sim/surfaces';

export interface Weather {
  surface: SurfaceId;
  /** "Raining there now". Empty when it's dry: the dial already says so. */
  line: string;
}

export const WEATHER_CREDIT = { text: 'Weather: Open-Meteo', url: 'https://open-meteo.com/' } as const;
const PATIENCE = 5000;

/** Weather codes as the World Meteorological Organization numbers them. Depth is metres of snow lying there, heat is in Celsius. */
export function roadIn(code: number, heat: number, depth: number): Weather {
  if ([56, 57, 66, 67].includes(code)) return { surface: 'ice', line: 'Freezing rain there now' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { surface: 'snow', line: 'Snowing there now' };
  if ((code >= 51 && code <= 65) || (code >= 80 && code <= 82) || code >= 95) return { surface: 'rain', line: code < 60 ? 'Drizzle there now' : 'Raining there now' };
  if (depth >= 0.03 && heat < 2) return { surface: 'snow', line: 'Snow on the ground there now' };
  return { surface: 'dry', line: '' };
}

export async function weatherAt({ lat, lon }: LatLon, signal: AbortSignal): Promise<Weather | null> {
  const asked = new URLSearchParams({ latitude: lat.toFixed(1), longitude: lon.toFixed(1), current: 'weather_code,temperature_2m,snow_depth' });
  const answer = await fetchJson(`https://api.open-meteo.com/v1/forecast?${asked}`, { signal, timeout: PATIENCE, tries: 1 }).catch(() => null);
  const now = (answer as { current?: Record<string, unknown> } | null)?.current;
  if (typeof now?.weather_code !== 'number' || typeof now.temperature_2m !== 'number') return null;
  return roadIn(now.weather_code, now.temperature_2m, typeof now.snow_depth === 'number' ? now.snow_depth : 0);
}
