/** Ways to make small solid things: mesh a distance field, sweep a bar along a line, turn a profile. */
import { swatchIndex, type Swatch } from '../swatches';
import { clamp, type P2 } from './curves';
import { cut, gradient, polygonise, settle, type Box, type Field } from './mesh';
import { Part, simplify } from './part';

export interface Sculpture {
  field: Field;
  box: Box;
  cell: number;
  error: number;
  turn?: number;
  /** Surface kind everywhere, then exceptions inside curves. */
  kind: Swatch;
  also?: [Field, Swatch][];
  /** Nothing is made where this is negative. */
  holes?: Field;
  shade?: (p: number[], n: number[]) => number;
  /** Replace the true direction of the surface, for faces that should look dead flat. */
  facing?: (p: number[], kind: Swatch) => number[] | undefined;
  /** Show the inside instead of the outside. */
  inside?: boolean;
}

const HOLE = 128;

export async function sculpt(s: Sculpture): Promise<Part> {
  const m = polygonise(s.field, s.box, s.cell);
  settle(m, s.field);
  if (s.holes) cut(m, s.field, s.holes, HOLE);
  s.also?.forEach(([g], i) => cut(m, s.field, g, 1 << i, (t) => t === 0));

  const kinds = s.also?.map(([, k]) => k) ?? [], made = new Map<string, number>(), raw = new Part(), from: number[] = [], n = [0, 0, 0];
  m.tag.forEach((tag, t) => {
    if (tag & HOLE) return;
    const kind = tag ? kinds[31 - Math.clz32(tag)] : s.kind;
    for (const v of m.tri.slice(t * 3, t * 3 + 3)) {
      let q = made.get(`${v} ${kind}`);
      if (q === undefined) {
        const p = m.pos.slice(v * 3, v * 3 + 3);
        gradient(s.field, p[0], p[1], p[2], n, s.cell * 0.2);
        q = raw.point(p, s.facing?.(p, kind) ?? n, swatchIndex(kind));
        made.set(`${v} ${kind}`, q);
        from.push(v);
      }
      raw.tri.push(q);
    }
  });
  raw.tri = await simplify({ pos: raw.pos, nor: raw.nor, group: raw.kind, tri: raw.tri, from, error: s.error, turn: s.turn ?? 0.004 });
  if (s.inside) {
    raw.nor = raw.nor.map((v) => -v);
    for (let t = 0; t < raw.tri.length; t += 3) [raw.tri[t], raw.tri[t + 2]] = [raw.tri[t + 2], raw.tri[t]];
  }
  raw.tidy();
  if (s.shade) raw.ao = raw.ao.map((_, i) => clamp(s.shade!(raw.pos.slice(i * 3, i * 3 + 3), raw.nor.slice(i * 3, i * 3 + 3))));
  return raw;
}

/** Distance to a box with rounded edges, half sizes a, b, c. */
export function block(x: number, y: number, z: number, a: number, b: number, c: number, r: number) {
  const u = Math.abs(x) - a + r, v = Math.abs(y) - b + r, w = Math.abs(z) - c + r;
  return Math.hypot(Math.max(u, 0), Math.max(v, 0), Math.max(w, 0)) + Math.min(Math.max(u, v, w), 0) - r;
}

/** Distance from a flat point to a line piece. */
export function stroke(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const ex = bx - ax, ey = by - ay, t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey));
  return Math.hypot(x - ax - ex * t, y - ay - ey * t);
}

/** The same point seen in a frame leaned by `angle` about the left-right axis. */
export const lean = (x: number, z: number, angle: number): P2 =>
  [x * Math.cos(angle) + z * Math.sin(angle), z * Math.cos(angle) - x * Math.sin(angle)];

export interface Bar {
  line: number[][];
  /** The surface direction at each point of the line. */
  up: number[][];
  wide: number;
  tall: number;
  /** Corners around it. */
  round: number;
  kind: Swatch;
  shade: number;
  /** Size along the line, 0 to 1. Without it only the two ends are narrower. */
  taper?: (share: number) => number;
}

/** A thin bar along a line of points. */
export function bar({ line, up, wide, tall, round, kind, shade, taper = (t) => (t === 0 || t === 1 ? 0.35 : 1) }: Bar) {
  const part = new Part(), q = swatchIndex(kind), last = line.length - 1;
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(last, i + 1)], t = b.map((v, c) => v - a[c]), u = up[i], size = taper(i / last);
    const side = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]], l = Math.hypot(...side);
    for (let k = 0; k <= round; k++) {
      const g = (k / round) * Math.PI * 2, c = Math.cos(g), s = Math.sin(g);
      const n = side.map((v, j) => (v / l) * c * tall + u[j] * s * wide), nl = Math.hypot(...n);
      part.point(p.map((v, j) => v + ((side[j] / l) * c * wide + u[j] * s * tall) * size), n.map((v) => v / nl), q, shade);
    }
  });
  for (let i = 0; i < last; i++) for (let k = 0; k < round; k++) {
    const a = i * (round + 1) + k, b = a + round + 1;
    part.face(a, b, a + 1);
    part.face(a + 1, b, b + 1);
  }
  return part;
}

/** One ring of a turned shape: how far from the axis, how far along it, what it is made of, how lit it is. */
export type Ring = [radius: number, along: number, kind: number, shade: number];

/**
 * A profile turned around an axis. `place` says where a point ends up, given its spot across the
 * axis and along it, and `turn` does the same for directions. Corners sharper than about 35 degrees stay sharp.
 */
export function lathe(into: Part, profile: Ring[], steps: number, place = (c: number, along: number, s: number) => [c, along, s], turn = place) {
  const across = (k: number): P2 => {
    const a = profile[k], b = profile[k + 1];
    if (!a || !b) return [0, 0];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  };
  for (let i = 0; i + 1 < profile.length; i++) {
    const own = across(i), base = into.count;
    const blend = (o: P2): P2 => {
      if (own[0] * o[0] + own[1] * o[1] < 0.8) return own;
      const l = Math.hypot(own[0] + o[0], own[1] + o[1]);
      return [(own[0] + o[0]) / l, (own[1] + o[1]) / l];
    };
    const ends: [Ring, P2][] = [[profile[i], blend(across(i - 1))], [profile[i + 1], blend(across(i + 1))]];
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      for (const [[r, y, , shade], n] of ends) into.point(place(c * r, y, s * r), turn(c * n[0], n[1], s * n[0]), profile[i][2], shade);
    }
    for (let k = 0; k < steps; k++) {
      const a = base + k * 2;
      into.face(a, a + 1, a + 2);
      into.face(a + 1, a + 3, a + 2);
    }
  }
}
