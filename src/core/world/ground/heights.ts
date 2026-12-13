import { mix, noise2, smoothstep } from '../random';
import { locate, roadHeight, type Path, type Spot } from './path';
import { makeValley, type Valley } from './valley';

/**
 * One formula for the height of the ground everywhere: flat road, ploughed bank, deep snow beyond,
 * and hills far off. The road strip, the wide terrain, the props and the camera all read it, which
 * is why nothing floats and nothing pokes through.
 */
export interface Ground {
  path: Path;
  /** False when the whole road is at one height. */
  hilly: boolean;
  /** Height anywhere. Pass `near`, a distance along the road, when you know it. */
  at(x: number, y: number, near?: number): number;
  /** Height when the spot along the road is already known. Cheap enough for every frame. */
  on(s: number, n: number, x: number, y: number): number;
  locate(x: number, y: number, near?: number): Spot;
}

const BANK = 0.62;
const FIELD = 0.34;

/** Metres past the paved edge. Negative on the road. */
export const pastEdge = (path: Path, n: number) => (n < 0 ? path.right - n : n - path.left);

export function makeGround(path: Path, seed: number): Ground {
  const spot: Spot = { s: 0, n: 0, dist: 0 };

  const hilly = path.z.some((z) => Math.abs(z - path.z[0]) > 0.01);
  const valley: Valley = hilly ? makeValley(path) : (_x, _y, s) => roadHeight(path, s);

  function rolling(x: number, y: number, dist: number): number {
    const near = smoothstep(7, 70, dist);
    const far = smoothstep(130, 620, dist);
    const dunes = noise2(x / 13, y / 13, seed + 1) * 0.12 * smoothstep(4, 14, dist);
    if (near === 0) return dunes;
    const gentle = noise2(x / 74, y / 74, seed + 2) * 2.6 + noise2(x / 31, y / 31, seed + 3) * 0.7;
    if (far === 0) return dunes + gentle * near;
    const hills = (noise2(x / 420, y / 420, seed + 4) * 0.6 + 0.62) * 58 + noise2(x / 170, y / 170, seed + 5) * 13;
    return dunes + gentle * near + hills * far;
  }

  /** The ploughed ridge beside the road, uneven along its length. */
  function bank(past: number, s: number, side: number): number {
    if (past <= 0) return 0;
    const lumps = noise2(s / 5.5, side * 7 + past * 0.35, seed + 6) * 0.5 + noise2(s / 1.7, side * 3 + past * 0.9, seed + 7) * 0.2;
    const top = BANK * (1 + lumps);
    const reach = 1.35 + noise2(s / 9, side * 11, seed + 8) * 0.3;
    return mix(top * smoothstep(0, reach, past), FIELD, smoothstep(reach * 0.95, reach + 3.4, past));
  }

  function on(s: number, n: number, x: number, y: number): number {
    const past = pastEdge(path, n);
    return valley(x, y, s, past) + bank(past, s, n < 0 ? -1 : 1) + (past > 0 ? rolling(x, y, past) : 0);
  }

  return {
    path,
    hilly,
    on,
    at(x, y, near) {
      locate(path, x, y, spot, near);
      const beyond = Math.max(pastEdge(path, spot.n), spot.dist - path.left);
      return valley(x, y, spot.s, beyond) + bank(beyond, spot.s, spot.n < 0 ? -1 : 1) + (beyond > 0 ? rolling(x, y, beyond) : 0);
    },
    locate: (x, y, near) => locate(path, x, y, spot, near),
  };
}
