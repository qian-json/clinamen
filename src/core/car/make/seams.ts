/** Panel lines for the far-away car: thin strips laid on the body, because real gaps would cost too many triangles. */
import { swatchIndex } from '../swatches';
import { bspline, type P2 } from './curves';
import { Part } from './part';
import { onBody } from './place';
import { DOOR_FOOT, frontEdge, gateLine, hoodLine, middleEdge, rearEdge } from './regions';

const HALF = 0.003;

export function seams() {
  const part = new Part(), kind = swatchIndex('gap');
  /** A strip through some guesses, each pulled onto the body. */
  const strip = (guesses: number[][]) => {
    const line = guesses.map((g) => onBody(g, 0.006));
    line.forEach(({ at, up }, i) => {
      const a = line[Math.max(0, i - 1)].at, b = line[Math.min(line.length - 1, i + 1)].at, t = b.map((v, c) => v - a[c]);
      const side = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]], l = Math.hypot(...side) || 1;
      for (const s of [-1, 1]) part.point(at.map((v, c) => v + (side[c] / l) * HALF * s), up, kind, 0.3);
      if (i === 0) return;
      const q = part.count - 4;
      part.face(q, q + 1, q + 2);
      part.face(q + 1, q + 3, q + 2);
    });
  };
  const upright = (edge: (z: number) => number, low: number, high: number) =>
    strip(Array.from({ length: 7 }, (_, i) => { const z = low + ((high - low) * i) / 6; return [edge(z), 0.9, z]; }));
  upright(frontEdge, DOOR_FOOT, 1.03);
  upright(middleEdge, DOOR_FOOT, 1.06);
  upright(rearEdge, DOOR_FOOT, 1.1);
  strip([frontEdge(DOOR_FOOT), 0.2, -0.4, rearEdge(DOOR_FOOT)].map((x) => [x, 0.9, DOOR_FOOT]));
  const thin = (points: P2[]) => bspline(points, false, 2);
  strip(thin(hoodLine).map(([y, x]) => [x - 0.07 * (y / 0.8) ** 2, y, 1]));
  strip(thin(gateLine).map(([y, z]) => [-2.36, y, z]));
  return part;
}
