/** How hilly the land around a curve really is, so flat towns stay flat and mountain roads get their hills. */
import type { LatLon } from '../../../core/road';
import { metresPerUnit, TILE_UNITS, toUnits } from '../../../core/road/geo';
import { DEEPEST, loadHeights, SIDE } from '../../map/heights';

/** Share of the toy's full hills while nobody knows better. */
export const GENTLE = 0.35;
/** How far around the curve to look, in metres, and how much the land rises there when it counts as flat and as mountains. */
const LOOK = 420;
const [FLAT, STEEP] = [6, 90];

export interface Relief {
  /** From nearly nothing in Katy, Texas, to more than 1 on a mountain pass. */
  hills: number;
  /** Metres above the sea. */
  altitude: number;
}

/** Null when the heights can't be had. */
export async function reliefAt(at: LatLon): Promise<Relief | null> {
  const home = toUnits(at);
  const size = TILE_UNITS * 2 ** (14 - DEEPEST);
  const [column, row] = [Math.floor(home.x / size), Math.floor(home.y / size)];
  const heights = await loadHeights(DEEPEST, column, row).catch(() => null);
  if (!heights) return null;
  const point = (size / SIDE) * metresPerUnit(at.lat);
  const reach = Math.max(2, Math.round(LOOK / point));
  const [x, y] = [Math.floor((home.x / size - column) * SIDE), Math.floor((home.y / size - row) * SIDE)];
  const near: number[] = [];
  for (let j = Math.max(0, y - reach); j <= Math.min(SIDE - 1, y + reach); j++) {
    for (let i = Math.max(0, x - reach); i <= Math.min(SIDE - 1, x + reach); i++) near.push(heights[j * SIDE + i]);
  }
  near.sort((a, b) => a - b);
  // The very lowest and highest are bridges, quarries and mistakes.
  const rise = near[Math.floor(near.length * 0.95)] - near[Math.floor(near.length * 0.05)];
  const part = Math.min(1, Math.max(0, (rise - FLAT) / (STEEP - FLAT)));
  return { hills: 0.05 + 1.2 * Math.sqrt(part), altitude: near[near.length >> 1] };
}
