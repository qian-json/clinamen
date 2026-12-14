/** Panel lines for the far-away car: thin strips laid on the body, because real gaps would cost too many triangles. */
import { swatchIndex } from '../swatches';
import { bspline, graph, type P2 } from './curves';
import { Part } from './part';
import { onBody } from './place';
import type { Model } from './model';

const HALF = 0.003;

export function seams(model: Model) {
  const { design: d, regions: { frontEdge, middleEdge, rearEdge }, plan, noseBow } = model, { foot } = d.doors, belt = d.glass.belt;
  const part = new Part(), kind = swatchIndex('gap');
  /** A strip through some guesses, each pulled onto the body. */
  const strip = (guesses: number[][]) => {
    const line = guesses.map((g) => onBody(model, g, 0.006));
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
    strip(Array.from({ length: 7 }, (_, i) => { const z = low + ((high - low) * i) / 6; return [edge(z), plan(edge(z)), z]; }));
  for (const edge of [frontEdge, middleEdge, rearEdge]) upright(edge, foot, graph([...belt])(edge(1)) - 0.025);
  strip([0, 1, 2, 3].map((i) => { const x = frontEdge(foot) + ((rearEdge(foot) - frontEdge(foot)) * i) / 3; return [x, plan(x), foot]; }));
  const thin = (points: P2[]) => bspline(points, false, 2);
  strip(thin(d.bonnet.line).map(([y, x]) => [x - noseBow(y), y, belt[belt.length - 1][1]]));
  strip(thin(d.gate.line).map(([y, z]) => (d.gate.lid !== undefined && z > belt[0][1] ? [d.gate.lid + z - belt[0][1], y, belt[0][1]] : [d.tail + 0.01, y, z])));
  return part;
}
