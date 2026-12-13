/** Growing lists of finished triangles, one list per material. */
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

export class Part {
  pos: number[] = [];
  nor: number[] = [];
  /** Light reaching each point, 0 to 1. */
  ao: number[] = [];
  /** Which surface kind or lamp each point belongs to. */
  kind: number[] = [];
  tri: number[] = [];

  get count() { return this.pos.length / 3; }

  point(p: ArrayLike<number>, n: ArrayLike<number>, kind: number, ao = 1) {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.kind.push(kind);
    this.ao.push(ao);
    return this.count - 1;
  }

  face(a: number, b: number, c: number) { this.tri.push(a, b, c); }

  add(o: Part) {
    const base = this.count;
    for (const key of ['pos', 'nor', 'ao', 'kind'] as const) for (const v of o[key]) this[key].push(v);
    for (const i of o.tri) this.tri.push(base + i);
    return this;
  }

  /** Four corners in two rows, turned so the visible side agrees with `face`. */
  quad(p: number[][], face: number[], kind: number, ao: number[]) {
    const u = p[1].map((v, i) => v - p[0][i]), w = p[2].map((v, i) => v - p[0][i]);
    const c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const [a, b, d, e] = p.map((q, k) => this.point(q, face, kind, ao[k]));
    if (c[0] * face[0] + c[1] * face[1] + c[2] * face[2] > 0) { this.face(a, b, d); this.face(b, e, d); }
    else { this.face(a, d, b); this.face(b, d, e); }
  }

  /** Drop unused points and flat triangles, and put the rest in the order the triangles meet them. */
  tidy() {
    const map = new Map<number, number>(), o = new Part();
    const at = (i: number) => {
      let q = map.get(i);
      if (q === undefined) map.set(i, (q = o.point(this.pos.slice(i * 3, i * 3 + 3), this.nor.slice(i * 3, i * 3 + 3), this.kind[i], this.ao[i])));
      return q;
    };
    const same = (a: number, b: number) => a === b || [0, 1, 2].every((c) => Math.abs(this.pos[a * 3 + c] - this.pos[b * 3 + c]) < 1e-7);
    for (let t = 0; t < this.tri.length; t += 3) {
      const [a, b, c] = this.tri.slice(t, t + 3);
      if (!same(a, b) && !same(b, c) && !same(c, a)) o.face(at(a), at(b), at(c));
    }
    return Object.assign(this, { pos: o.pos, nor: o.nor, ao: o.ao, kind: o.kind, tri: o.tri });
  }
}

/** Neighbouring triangles next to each other: quicker to draw, and the file gets smaller. */
export async function inOrder(part: Part) {
  await MeshoptEncoder.ready;
  const tri = new Uint32Array(part.tidy().tri);
  // It also renumbers the points. `tidy` does that too, so go back to the old numbers.
  const [renumbered] = MeshoptEncoder.reorderMesh(tri, true, true), old: number[] = [];
  renumbered.forEach((now, was) => (old[now] = was));
  part.tri = [...tri].map((i) => old[i]);
  return part.tidy();
}

export interface Thin {
  pos: number[];
  nor: number[];
  group: number[];
  tri: number[];
  /** Point each entry came from: copies of one point share a number. */
  from: number[];
  /** Allowed error in metres. */
  error: number;
  /** Metres of error per unit of normal change. */
  turn: number;
  /** How much each group's reflections matter: 1 for paint, near 0 for dull dark parts. */
  shine?: (group: number) => number;
  /** Points that must survive. */
  keep?: (from: number) => boolean;
}

/**
 * Fewer triangles for the same shape. Points carry their normal and group, so reflections and the
 * borders between groups survive. Works block by block around each block's own middle, because the
 * simplifier runs out of number precision on sub-millimetre errors across a whole car. Block edges
 * stay fixed, so a few passes use different blocks.
 */
export async function simplify(thin: Thin): Promise<number[]> {
  await MeshoptSimplifier.ready;
  let tri = thin.tri;
  for (const [size, shift] of [[0.5, 0], [0.62, 0.31], [0.8, 0.13], [0.7, 0.45]]) tri = simplifyBlocks(thin, tri, size, shift);
  return tri;
}

function simplifyBlocks({ pos, nor, group, from, error, turn, shine, keep }: Thin, tri: number[], size: number, shift: number) {
  const blocks = new Map<number, number[]>(), seen = new Map<number, number>(), shared = new Set<number>();
  for (let t = 0; t < tri.length; t += 3) {
    const at = (c: number) => Math.floor((pos[tri[t] * 3 + c] + pos[tri[t + 1] * 3 + c] + pos[tri[t + 2] * 3 + c]) / 3 / size + shift) + 16;
    const key = (at(0) * 64 + at(1)) * 64 + at(2);
    blocks.set(key, blocks.get(key) ?? []);
    blocks.get(key)!.push(tri[t], tri[t + 1], tri[t + 2]);
    for (let k = 0; k < 3; k++) {
      const f = from[tri[t + k]];
      if ((seen.get(f) ?? key) !== key) shared.add(f);
      else seen.set(f, key);
    }
  }
  const next: number[] = [];
  for (const list of blocks.values()) {
    const local = new Map<number, number>(), index = list.map((v) => local.get(v) ?? (local.set(v, local.size), local.size - 1)), back = [...local.keys()];
    const middle = [0, 1, 2].map((c) => back.reduce((s, v) => s + pos[v * 3 + c], 0) / back.length);
    const places = new Float32Array(back.length * 3), looks = new Float32Array(back.length * 4), lock = new Uint8Array(back.length);
    back.forEach((v, i) => {
      for (let c = 0; c < 3; c++) {
        places[i * 3 + c] = pos[v * 3 + c] - middle[c];
        looks[i * 4 + c] = nor[v * 3 + c] * (shine?.(group[v]) ?? 1);
      }
      looks[i * 4 + 3] = group[v];
      lock[i] = shared.has(from[v]) || keep?.(from[v]) ? 1 : 0;
    });
    const [out] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(index), places, 3, looks, 4, [turn, turn, turn, 0.5], lock, 0, error, ['ErrorAbsolute']);
    for (const i of out) next.push(back[i]);
  }
  return next;
}
