import { BufferAttribute, BufferGeometry, ExtrudeGeometry, Shape, Vector2 } from 'three';

type Point = [number, number, number];

/**
 * A smooth sheet from a formula: `at(u, v)` gives the point for u and v from 0 to 1. Faces the side from
 * which u runs right and v runs down. Texture coordinates are in metres, so the grain is the same size everywhere.
 */
export function sheet(columns: number, rows: number, at: (u: number, v: number) => Point): BufferGeometry {
  const count = (columns + 1) * (rows + 1);
  const position = new Float32Array(count * 3), uv = new Float32Array(count * 2), index: number[] = [];
  const last: Point = [0, 0, 0];
  let along = 0;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const k = j * (columns + 1) + i, p = at(i / columns, j / rows);
      if (i === 0) {
        if (j) along += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]);
        last.splice(0, 3, ...p);
      }
      position.set(p, k * 3);
      uv.set([p[0], along], k * 2);
      if (i < columns && j < rows) index.push(k, k + columns + 1, k + 1, k + 1, k + columns + 1, k + columns + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Darkens a sheet by a share from 0 to 1 at each u and v, for soft shade nothing in the scene would cast. */
export function tinted(geometry: BufferGeometry, shade: (u: number, v: number) => number): BufferGeometry {
  const { count } = geometry.getAttribute('position'), colour = new Float32Array(count * 3);
  let columns = 1;
  const index = geometry.getIndex()!;
  // The second number of the first triangle is the start of the second row.
  columns = index.getX(1);
  for (let i = 0; i < count; i++) colour.fill(shade((i % columns) / (columns - 1), Math.floor(i / columns) / (count / columns - 1)), i * 3, i * 3 + 3);
  geometry.setAttribute('color', new BufferAttribute(colour, 3));
  return geometry;
}

/** A smooth line through points, sampled at t from 0 to 1 (Catmull-Rom). */
export function through(points: readonly [number, number][]): (t: number) => [number, number] {
  const last = points.length - 1;
  return (t) => {
    const x = Math.min(last - 1e-6, Math.max(0, t * last)), i = Math.floor(x), f = x - i;
    const p = (k: number) => points[Math.min(last, Math.max(0, i + k))];
    const [a, b, c, d] = [p(-1), p(0), p(1), p(2)];
    const one = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3);
    return [one(0), one(1)];
  };
}

/** A flat plate with rounded corners and a soft edge, facing you. */
export function plate(width: number, height: number, round: number, thick: number): BufferGeometry {
  const s = new Shape(), x = width / 2, y = height / 2, r = Math.min(round, x, y);
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false).lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false).lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return soft(s, thick);
}

/** Thickens an outline and rounds its edge. */
export function soft(shape: Shape, thick: number, bevel = thick * 0.4): BufferGeometry {
  return new ExtrudeGeometry(shape, { depth: thick - bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 12 });
}

/** A round part from its outline: pairs of radius and height towards you. */
export const outline = (pairs: [number, number][]): Vector2[] => pairs.map(([r, h]) => new Vector2(r, h));
