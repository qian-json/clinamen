/** Turning a distance field into triangles, and cutting those triangles along curves. */
import { edgeTable, triTable } from 'three/examples/jsm/objects/MarchingCubes.js';

export type Field = (x: number, y: number, z: number) => number;
export interface Mesh {
  pos: number[];
  tri: number[];
  tag: number[];
  /** Points that lie on an earlier cut and must not move. */
  hard: Set<number>;
}
/** x0, x1, y0, y1, z0, z1 */
export type Box = [number, number, number, number, number, number];

const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
const EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
const pair = (a: number, b: number) => Math.min(a, b) * 4e6 + Math.max(a, b);

/** Marching cubes that only looks near the surface. */
export function polygonise(f: Field, [x0, x1, y0, y1, z0, z1]: Box, h: number): Mesh {
  const nx = Math.ceil((x1 - x0) / h) + 1, ny = Math.ceil((y1 - y0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1;
  const known = new Float32Array(nx * ny * nz).fill(NaN), id = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const read = (i: number, j: number, k: number) => {
    const o = id(i, j, k);
    if (Number.isNaN(known[o])) {
      const v = f(x0 + i * h, y0 + j * h, z0 + k * h);
      known[o] = Math.abs(v) < 1e-6 ? 1e-6 : v;
    }
    return known[o];
  };
  const mesh: Mesh = { pos: [], tri: [], tag: [], hard: new Set() }, made = new Map<number, number>();
  const v = new Array<number>(8), onEdge = new Array<number>(12);

  const cube = (i: number, j: number, k: number) => {
    let c = 0;
    for (let n = 0; n < 8; n++) {
      v[n] = read(i + CORNERS[n][0], j + CORNERS[n][1], k + CORNERS[n][2]);
      if (v[n] < 0) c |= 1 << n;
    }
    const crossed = edgeTable[c];
    for (let n = 0; n < 12; n++) {
      if (!(crossed & (1 << n))) continue;
      const [a, b] = EDGES[n], ca = CORNERS[a], cb = CORNERS[b];
      const key = Math.min(id(i + ca[0], j + ca[1], k + ca[2]), id(i + cb[0], j + cb[1], k + cb[2])) * 3 + (n >= 8 ? 2 : n % 2);
      let p = made.get(key);
      if (p === undefined) {
        const t = Math.min(0.97, Math.max(0.03, v[a] / (v[a] - v[b])));
        p = mesh.pos.length / 3;
        made.set(key, p);
        mesh.pos.push(x0 + (i + ca[0] + (cb[0] - ca[0]) * t) * h, y0 + (j + ca[1] + (cb[1] - ca[1]) * t) * h, z0 + (k + ca[2] + (cb[2] - ca[2]) * t) * h);
      }
      onEdge[n] = p;
    }
    for (let t = c * 16; triTable[t] !== -1; t += 3) mesh.tri.push(onEdge[triTable[t]], onEdge[triTable[t + 1]], onEdge[triTable[t + 2]]);
  };

  // Skip whole blocks of cubes that are too far from the surface to matter.
  const B = 8, reach = B * h * 1.35;
  for (let bk = 0; bk < nz - 1; bk += B) for (let bj = 0; bj < ny - 1; bj += B) for (let bi = 0; bi < nx - 1; bi += B) {
    if (Math.abs(f(x0 + (bi + B / 2) * h, y0 + (bj + B / 2) * h, z0 + (bk + B / 2) * h)) > reach) continue;
    for (let k = bk; k < Math.min(bk + B, nz - 1); k++) {
      for (let j = bj; j < Math.min(bj + B, ny - 1); j++) for (let i = bi; i < Math.min(bi + B, nx - 1); i++) cube(i, j, k);
    }
  }
  mesh.tag = new Array(mesh.tri.length / 3).fill(0);
  return faceOut(mesh, f);
}

/** Make the winding agree with the field's outward direction, judged from a sample of triangles. */
function faceOut(m: Mesh, f: Field) {
  const p = m.pos, n = [0, 0, 0];
  let sum = 0;
  for (let t = 0; t < m.tri.length; t += 3 * 97) {
    const [a, b, c] = [m.tri[t] * 3, m.tri[t + 1] * 3, m.tri[t + 2] * 3];
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], w = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    gradient(f, p[a], p[a + 1], p[a + 2], n);
    sum += (u[1] * w[2] - u[2] * w[1]) * n[0] + (u[2] * w[0] - u[0] * w[2]) * n[1] + (u[0] * w[1] - u[1] * w[0]) * n[2];
  }
  if (sum < 0) for (let t = 0; t < m.tri.length; t += 3) [m.tri[t], m.tri[t + 1]] = [m.tri[t + 1], m.tri[t]];
  return m;
}

/** Outward unit direction. Returns the slope's length. */
export function gradient(f: Field, x: number, y: number, z: number, out: number[], h = 0.0015) {
  const a = f(x + h, y, z) - f(x - h, y, z), b = f(x, y + h, z) - f(x, y - h, z), c = f(x, y, z + h) - f(x, y, z - h);
  const l = Math.hypot(a, b, c) || 1;
  out[0] = a / l;
  out[1] = b / l;
  out[2] = c / l;
  return l / (2 * h);
}

/** Slide points exactly onto the surface. Points on the middle plane stay on it. */
export function settle(m: Mesh, f: Field, from = 0, rounds = 3) {
  const n = [0, 0, 0], p = m.pos;
  for (let i = from * 3; i < p.length; i += 3) {
    const middle = Math.abs(p[i + 1]) < 1e-7;
    for (let r = 0; r < rounds; r++) {
      const d = f(p[i], p[i + 1], p[i + 2]);
      if (Math.abs(d) < 1e-6) break;
      const s = d / gradient(f, p[i], p[i + 1], p[i + 2], n);
      p[i] -= n[0] * s;
      if (!middle) p[i + 1] -= n[1] * s;
      p[i + 2] -= n[2] * s;
    }
  }
}

type Where = (tag: number, at: number) => boolean;

/**
 * Split every triangle that the curve g = 0 runs through, and mark those where g < 0 with `bit`.
 * `where` limits it to some triangles, given their mark and place in the list.
 */
export function cut(m: Mesh, f: Field, g: Field, bit: number, where: Where = () => true) {
  const p = m.pos, count = p.length / 3, val = new Float64Array(count).fill(NaN);
  // Only the corners of triangles that may be split matter.
  for (let t = 0; t < m.tri.length; t += 3) {
    if (!where(m.tag[t / 3], t)) continue;
    for (const i of [m.tri[t], m.tri[t + 1], m.tri[t + 2]]) if (Number.isNaN(val[i])) val[i] = g(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
  }
  const between = (a: number, b: number, t: number) => [0, 1, 2].map((k) => p[a * 3 + k] + (p[b * 3 + k] - p[a * 3 + k]) * t);

  /** Where along an edge the curve crosses it. */
  const root = (a: number, b: number) => {
    let lo = 0, hi = 1, fl = val[a], fh = val[b], t = 0;
    for (let k = 0; k < 8; k++) {
      t = lo + (hi - lo) * Math.min(0.95, Math.max(0.05, fl / (fl - fh)));
      const [x, y, z] = between(a, b, t), v = g(x, y, z);
      if (Math.abs(v) < 1e-6) break;
      if (v < 0 === fl < 0) [lo, fl] = [t, v];
      else [hi, fh] = [t, v];
    }
    return t;
  };

  const snapped = snapToCurve(m, val, where, root, between);
  const made = new Map<number, number>(), tri: number[] = [], tag: number[] = [], rest: number[] = [];
  const middle = (a: number, b: number) => {
    let q = made.get(pair(a, b));
    if (q === undefined) {
      q = p.length / 3;
      made.set(pair(a, b), q);
      p.push(...between(a, b, root(a, b)));
      m.hard.add(q);
    }
    return q;
  };
  for (let t = 0; t < m.tri.length; t += 3) {
    const old = m.tag[t / 3];
    if (!where(old, t)) { rest.push(t); continue; }
    const v = [m.tri[t], m.tri[t + 1], m.tri[t + 2]], side = v.map((i) => (snapped[i] ? 0 : val[i] < 0 ? -1 : 1));
    const add = (a: number, b: number, c: number, inside: boolean) => {
      tri.push(a, b, c);
      tag.push(inside ? old | bit : old);
    };
    const neg = side.some((s) => s < 0), pos = side.some((s) => s > 0), zero = side.indexOf(0);
    if (!neg || !pos) {
      const centre = [0, 1, 2].map((k) => (p[v[0] * 3 + k] + p[v[1] * 3 + k] + p[v[2] * 3 + k]) / 3);
      add(v[0], v[1], v[2], neg || (!pos && g(centre[0], centre[1], centre[2]) < 0));
    } else if (zero >= 0) {
      const [a, b, c] = [0, 1, 2].map((k) => v[(zero + k) % 3]), q = middle(b, c);
      add(a, b, q, side[(zero + 1) % 3] < 0);
      add(a, q, c, side[(zero + 2) % 3] < 0);
    } else {
      const lone = side[0] === side[1] ? 2 : side[1] === side[2] ? 0 : 1;
      const [a, b, c] = [0, 1, 2].map((k) => v[(lone + k) % 3]), q = middle(a, b), r = middle(a, c), inside = side[lone] < 0;
      add(a, q, r, inside);
      add(q, b, c, !inside);
      add(q, c, r, !inside);
    }
  }
  // Neighbours outside `where` share the split edges, so they get the same points and the skin stays closed.
  for (const t of rest) {
    divide([m.tri[t], m.tri[t + 1], m.tri[t + 2]], (a, b) => made.get(pair(a, b)) ?? -1, (a, b, c) => {
      tri.push(a, b, c);
      tag.push(m.tag[t / 3]);
    });
  }
  m.tri = tri;
  m.tag = tag;
  settle(m, f, count, 2);
}

/** Pull points that almost touch the curve onto it, so the cut leaves no slivers. */
function snapToCurve(m: Mesh, val: Float64Array, where: Where, root: (a: number, b: number) => number, between: (a: number, b: number, t: number) => number[]) {
  const p = m.pos, snapped = new Uint8Array(val.length), close = new Map<number, [number, number][]>();
  for (let t = 0; t < m.tri.length; t += 3) {
    if (!where(m.tag[t / 3], t)) continue;
    for (let k = 0; k < 3; k++) {
      const a = m.tri[t + k], b = m.tri[t + ((k + 1) % 3)];
      if (val[a] < 0 === val[b] < 0) continue;
      const s = root(a, b), near = s < 0.22 ? a : s > 0.78 ? b : -1;
      if (near >= 0) close.set(near, [...(close.get(near) ?? []), [a, b]]);
    }
  }
  for (const [v, edges] of close) {
    if (m.hard.has(v) || edges.some(([a, b]) => snapped[a] || snapped[b])) continue;
    const [a, b] = edges[0], q = between(a, b, root(a, b));
    if (Math.abs(p[v * 3 + 1]) < 1e-7 && Math.abs(q[1]) > 1e-7) continue;
    for (let k = 0; k < 3; k++) p[v * 3 + k] = q[k];
    val[v] = 0;
    snapped[v] = 1;
    m.hard.add(v);
  }
  return snapped;
}

/** Split one triangle at whichever of its edges have a middle point. */
function divide(v: number[], middle: (a: number, b: number) => number, add: (a: number, b: number, c: number) => void) {
  const e = [middle(v[0], v[1]), middle(v[1], v[2]), middle(v[2], v[0])], cuts = e.filter((q) => q >= 0).length;
  if (cuts === 0) add(v[0], v[1], v[2]);
  else if (cuts === 3) {
    add(v[0], e[0], e[2]);
    add(e[0], v[1], e[1]);
    add(e[2], e[1], v[2]);
    add(e[0], e[1], e[2]);
  } else if (cuts === 1) {
    const k = e.findIndex((q) => q >= 0), [a, b, c] = [0, 1, 2].map((i) => v[(k + i) % 3]);
    add(a, e[k], c);
    add(e[k], b, c);
  } else {
    const k = e.indexOf(-1), [a, b, c] = [0, 1, 2].map((i) => v[(k + i) % 3]), q = e[(k + 1) % 3], r = e[(k + 2) % 3];
    add(a, b, q);
    add(a, q, r);
    add(r, q, c);
  }
}

/** Split edges longer than `size` inside a region, so fine details there can be cut cleanly. */
export function refine(m: Mesh, f: Field, g: Field, size: number) {
  for (let round = 0; round < 4; round++) {
    const p = m.pos, start = p.length / 3, made = new Map<number, number>(), near = new Map<number, boolean>(), tri: number[] = [], tag: number[] = [];
    const inside = (v: number) => {
      let q = near.get(v);
      if (q === undefined) near.set(v, (q = g(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]) < size * 2));
      return q;
    };
    const middle = (a: number, b: number) => {
      const length = Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
      if (length < size || !inside(a) || !inside(b)) return -1;
      let q = made.get(pair(a, b));
      if (q === undefined) {
        q = p.length / 3;
        made.set(pair(a, b), q);
        for (let k = 0; k < 3; k++) p.push((p[a * 3 + k] + p[b * 3 + k]) / 2);
        if (m.hard.has(a) && m.hard.has(b)) m.hard.add(q);
      }
      return q;
    };
    for (let t = 0; t < m.tri.length; t += 3) {
      divide([m.tri[t], m.tri[t + 1], m.tri[t + 2]], middle, (a, b, c) => {
        tri.push(a, b, c);
        tag.push(m.tag[t / 3]);
      });
    }
    m.tri = tri;
    m.tag = tag;
    settle(m, f, start, 2);
    if (p.length / 3 === start) break;
  }
}
