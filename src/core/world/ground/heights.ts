import { mix, noise2, smoothstep } from '../random';
import { locate, roadHeight, type Path, type Spot } from './path';
import { makeValley, type Valley } from './valley';

/**
 * One formula for the height of the ground everywhere: flat road, then a ploughed bank of snow or a worn
 * verge with a shallow ditch, the field beyond, and hills far off. The road strip, the wide terrain, the props and the camera all read it, which
 * is why nothing floats and nothing pokes through.
 */
export interface Ground {
  path: Path;
  /** False when the whole road is at one height. */
  hilly: boolean;
  /** How much of the snow lies there now, 0 to 1. Only the first few metres beside the road change height with it. */
  deep: number;
  /** Height anywhere. Pass `near`, a distance along the road, when you know it. */
  at(x: number, y: number, near?: number, deep?: number): number;
  /** Height when the spot along the road is already known. Cheap enough for every frame. */
  on(s: number, n: number, x: number, y: number, deep?: number): number;
  locate(x: number, y: number, near?: number): Spot;
}

const BANK = 0.62;
const FIELD = 0.34;
const DITCH = 0.17;

/** Metres past the paved edge. Negative on the road. */
export const pastEdge = (path: Path, n: number) => (n < 0 ? path.right - n : n - path.left);

/** `hills` is how much the land away from the road rises and falls, 0 to 1. */
export function makeGround(path: Path, seed: number, hills = 1): Ground {
  const spot: Spot = { s: 0, n: 0, dist: 0 };

  const hilly = path.z.some((z) => Math.abs(z - path.z[0]) > 0.01);
  const valley: Valley = hilly ? makeValley(path) : (_x, _y, s) => roadHeight(path, s);

  function rolling(x: number, y: number, dist: number): number {
    const near = smoothstep(7, 70, dist);
    const far = smoothstep(130, 620, dist);
    const dunes = noise2(x / 13, y / 13, seed + 1) * (0.04 + 0.08 * hills) * smoothstep(4, 14, dist);
    if (near === 0 || hills === 0) return dunes;
    const gentle = noise2(x / 74, y / 74, seed + 2) * 2.6 + noise2(x / 31, y / 31, seed + 3) * 0.7;
    const high = hills * hills;
    if (far === 0) return dunes + gentle * near * hills;
    const ranges = (noise2(x / 420, y / 420, seed + 4) * 0.6 + 0.62) * 58 + noise2(x / 170, y / 170, seed + 5) * 13;
    return dunes + gentle * near * hills + ranges * far * high;
  }

  /** The ploughed ridge beside the road, uneven along its length. */
  function bank(past: number, s: number, side: number): number {
    if (past <= 0) return 0;
    const lumps = noise2(s / 5.5, side * 7 + past * 0.35, seed + 6) * 0.5 + noise2(s / 1.7, side * 3 + past * 0.9, seed + 7) * 0.2;
    const top = BANK * (1 + lumps);
    const reach = 1.35 + noise2(s / 9, side * 11, seed + 8) * 0.3;
    return mix(top * smoothstep(0, reach, past), FIELD, smoothstep(reach * 0.95, reach + 3.4, past));
  }

  /** The same strip without snow: a level shoulder, a shallow ditch, and up to the field. */
  function verge(past: number, s: number, side: number): number {
    if (past <= 0) return 0;
    const uneven = noise2(s / 7, side * 5 + past * 0.4, seed + 9);
    return mix(-0.035 * smoothstep(0, 0.5, past) - DITCH * (1 + uneven * 0.5) * smoothstep(0.5, 1.9, past), FIELD, smoothstep(2.2, 5 + uneven * 0.4, past));
  }

  const beside = (past: number, s: number, side: number, deep: number) =>
    deep === 1 ? bank(past, s, side) : deep === 0 ? verge(past, s, side) : mix(verge(past, s, side), bank(past, s, side), deep);

  const ground: Ground = {
    path,
    hilly,
    deep: 1,
    on(s, n, x, y, deep = ground.deep) {
      const past = pastEdge(path, n);
      return valley(x, y, s, past) + beside(past, s, n < 0 ? -1 : 1, deep) + (past > 0 ? rolling(x, y, past) : 0);
    },
    at(x, y, near, deep = ground.deep) {
      locate(path, x, y, spot, near);
      const beyond = Math.max(pastEdge(path, spot.n), spot.dist - path.wide);
      return valley(x, y, spot.s, beyond) + beside(beyond, spot.s, spot.n < 0 ? -1 : 1, deep) + (beyond > 0 ? rolling(x, y, beyond) : 0);
    },
    locate: (x, y, near) => locate(path, x, y, spot, near),
  };
  return ground;
}

/** How far down the ground goes here when the snow melts. Things that stand on it go down with it. */
export const melts = (ground: Ground, s: number, n: number, x: number, y: number) => ground.on(s, n, x, y, 1) - ground.on(s, n, x, y, 0);
