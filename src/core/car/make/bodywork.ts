/** The outer body, left half: one surface cut into paint, trim, glass and lamps, then given depth. */
import { swatchIndex } from '../swatches';
import { cutList, PAINT, type Cut, type Look } from './cuts';
import { cut, gradient, polygonise, refine, settle, type Field, type Mesh } from './mesh';
import { Part, simplify } from './part';
import type { Model } from './model';

export interface Bodywork { paint: Part; solid: Part; lamps: Part; glass: Part; lens: Part }

/** Grid size, and how much error the thinning may add, in metres. */
interface Budget { cell: number; body: number; glass: number; lens: number; turn: number; /** Radians between fixed points round the wheel openings. */ stride: number }
const FINE: Budget = { cell: 0.0125, body: 0.0007, glass: 0.0008, lens: 0.0006, turn: 0.35, stride: 0.075 };
const ROUGH: Budget = { cell: 0.02, body: 0.005, glass: 0.008, lens: 0, turn: 0.02, stride: 0.16 };

/** Where details are smaller than the grid. */
function busy({ regions: R }: Model): [Field, number][] {
  const spots: [Field | undefined, number][] = [
    [R.headlamp, 0.005], [R.taillamp, 0.005], [R.grille, 0.006], [R.intake, 0.006], [R.handles, 0.007],
    [R.vent && ((x, y, z) => R.vent!(x, y, z) - 0.03), 0.004], [R.plateHollow, 0.006], ...R.patches.flatMap((p): [Field, number][] => (p.fine ? [[p.g, p.fine]] : [])),
  ];
  return spots.filter((s): s is [Field, number] => !!s[0]);
}

type Spots = number[][];
/** Room for the number of a region in a point's key. */
const GROUPS = 256;

export async function buildBody(model: Model, fine: boolean): Promise<Bodywork> {
  const { regions: R, body, shadeAt } = model, budget = fine ? FINE : ROUGH, list = cutList(model, fine);
  const m = cutBody(model, list, budget.cell, fine), normals = surfaceNormals(m, body), kept = archPoints(m, model, budget.stride);
  const out: Bodywork = { paint: new Part(), solid: new Part(), lamps: new Part(), glass: new Part(), lens: new Part() };

  const lookOf = (group: number): Look => (group === 0 ? PAINT : (list[group - 1].look as Look));
  const isGlass = (group: number) => list[group - 1]?.look === 'glass', isOpen = (group: number) => list[group - 1]?.look === 'open';
  const facing = (v: number) => normals.slice(v * 3, v * 3 + 3);
  const spot = (v: number, depth: number) => [0, 1, 2].map((c) => m.pos[v * 3 + c] - normals[v * 3 + c] * depth);
  const shades = new Map<number, number>();
  const shade = (v: number) => shades.get(v) ?? (shades.set(v, shadeAt(spot(v, 0), facing(v))), shades.get(v)!);

  /** How much reflections matter: paint most, dull dark plastic hardly at all. */
  const bright = (['gloss', 'satin'] as const).map(swatchIndex);
  const shine = (group: number) => {
    if (isGlass(group) || isOpen(group)) return 1;
    const l = lookOf(group);
    return l.home === 'paint' ? 2.3 : l.home === 'solid' && bright.includes(l.kind) && l.depth < 0.01 ? 0.3 : 0.01;
  };
  /** Triangles of the wanted regions, thinned. A point on a border gets one copy per region. */
  const reduce = async (groupOf: (tag: number) => number, error: number) => {
    const made = new Map<number, number>(), from: number[] = [], pos: number[] = [], nor: number[] = [], group: number[] = [], tri: number[] = [];
    m.tag.forEach((tag, t) => {
      const g = groupOf(tag);
      if (g < 0) return;
      for (const v of m.tri.slice(t * 3, t * 3 + 3)) {
        let q = made.get(v * GROUPS + g);
        if (q === undefined) {
          made.set(v * GROUPS + g, (q = from.length));
          from.push(v);
          group.push(g);
          pos.push(...spot(v, 0));
          nor.push(...facing(v));
        }
        tri.push(q);
      }
    });
    return { from, group, tri: await simplify({ pos, nor, group, tri, from, error, turn: budget.turn, shine, keep: (v) => kept.has(v) }) };
  };

  // The skin you cannot see through.
  const skin = await reduce((t) => (isOpen(t) || isGlass(t) ? -1 : t), budget.body);
  const placed = new Map<number, number>();
  const put = (q: number) => {
    let i = placed.get(q);
    if (i === undefined) {
      const l = lookOf(skin.group[q]), v = skin.from[q];
      placed.set(q, (i = out[l.home].point(spot(v, l.depth), facing(v), l.kind, shade(v) * l.light)));
    }
    return i;
  };
  const borders = new Map<string, [number, number, number]>();
  for (let t = 0; t < skin.tri.length; t += 3) {
    const c = skin.tri.slice(t, t + 3), group = skin.group[c[0]];
    out[lookOf(group).home].face(put(c[0]), put(c[1]), put(c[2]));
    for (let k = 0; k < 3; k++) {
      const a = skin.from[c[k]], b = skin.from[c[(k + 1) % 3]];
      borders.set(`${a},${b}`, [a, b, group]);
    }
  }

  // Walls wherever the depth changes or the skin ends.
  for (const [a, b, group] of borders.values()) {
    const other = borders.get(`${b},${a}`), mine = lookOf(group), face = sideways(spot(a, 0), spot(b, 0), facing(a), facing(b));
    if (!face) continue;
    if (!other) edgeWall(out.solid, model, spot(a, mine.depth), spot(b, mine.depth), [spot(a, 0.027), spot(b, 0.027)], face);
    else if (other[2] !== group) {
      const top = lookOf(other[2]).depth;
      if (mine.depth < top + 0.0015) continue;
      const lit = mine.depth < 0.0045 ? [0.8, 0.8, 0.6, 0.6] : [0.7, 0.7, 0.3, 0.3];
      out.solid.quad([spot(a, top), spot(b, top), spot(a, mine.depth), spot(b, mine.depth)], face, swatchIndex(mine.wall), lit);
    }
  }
  closeWheelOpenings(out.solid, model, fine);

  // Glass and lamp covers are single sheets.
  const sheet = async (into: Part, wanted: (tag: number) => number, error: number, depth: number, tuck: number) => {
    const r = await reduce(wanted, error), base = into.count;
    r.from.forEach((v, q) => into.point(spot(v, depth), facing(v), r.group[q], shade(v)));
    for (const q of r.tri) into.tri.push(base + q);
    if (tuck > 0) widen(into, base, tuck);
  };
  await sheet(out.glass, (t) => (isGlass(t) ? t : -1), budget.glass, 0.006, 0.007);
  out.glass.kind.fill(0);
  if (fine) {
    // Clear over the headlamps, red over the tail lamps: the order the lens material has them in.
    const covers = [R.headlamp, R.taillamp].map((g) => list.findIndex((c) => c.g === g));
    const coverOf = (tag: number) => covers.findIndex((c) => tag - 1 === c || list[tag - 1]?.inside === c);
    await sheet(out.lens, coverOf, budget.lens, 0.0015, 0);
  }
  for (const part of Object.values(out)) (part as Part).tidy();
  return out;
}

/** The whole left half as one skin. Each triangle's tag is the place of its region in the list plus one, or 0 for paint. */
function cutBody(model: Model, list: Cut[], cell: number, fine: boolean): Mesh {
  const { body } = model, m = polygonise(body, model.design.box, cell);
  settle(m, body);
  if (fine) for (const [g, size] of busy(model)) refine(m, body, g, size);
  const flag = 1024, beyond = 2048, at = (v: number) => m.pos.slice(v * 3, v * 3 + 3) as [number, number, number];
  list.forEach(({ g, half, on, inside }, i) => {
    // Every cut only touches triangles that no earlier region has claimed.
    const free = (t: number) => t === 0;
    if (half) {
      const reachable = (place: number) => m.tri.slice(place, place + 3).every((v) => on!(...at(v)));
      cut(m, body, (x, y, z) => g(x, y, z) - half, flag, (t, place) => t === 0 && reachable(place));
      cut(m, body, (x, y, z) => g(x, y, z) + half, beyond, (t) => t === flag);
    } else if (inside !== undefined) {
      const outer = list[inside].g;
      cut(m, body, (x, y, z) => Math.max(g(x, y, z), outer(x, y, z)), flag, free);
    } else cut(m, body, g, flag, free);
    m.tag = m.tag.map((t) => (t & beyond ? 0 : t & flag ? i + 1 : t));
  });
  return m;
}

function surfaceNormals(m: Mesh, body: Field) {
  const normals: number[] = [], n = [0, 0, 0];
  for (let i = 0; i < m.pos.length; i += 3) {
    gradient(body, m.pos[i], m.pos[i + 1], m.pos[i + 2], n);
    normals.push(n[0], Math.abs(m.pos[i + 1]) < 1e-7 ? 0 : n[1], n[2]);
  }
  return normals;
}

/** Wheel openings show every corner, so they keep a point at even steps all the way round. */
function archPoints(m: Mesh, { design: d }: Model, stride: number) {
  const nearest = new Map<string, [number, number]>();
  for (let v = 0; v < m.pos.length / 3; v++) {
    const [x, y, z] = m.pos.slice(v * 3, v * 3 + 3);
    if (y < 0.5 || z < 0.2) continue;
    for (const axle of d.axles) for (const r of [d.arch, d.arch + d.trim.arch]) {
      if (Math.abs(Math.hypot(x - axle, z - d.tyre) - r) > 2e-4) continue;
      const a = Math.atan2(z - d.tyre, x - axle) / stride, step = Math.round(a), key = `${axle},${r},${step}`, off = Math.abs(a - step);
      if (off < (nearest.get(key)?.[1] ?? Infinity)) nearest.set(key, [v, off]);
    }
  }
  return new Set([...nearest.values()].map(([v]) => v));
}

/** The direction into a region across one of its border edges, along the surface. */
function sideways(a: number[], b: number[], na: number[], nb: number[]) {
  const e = b.map((v, c) => v - a[c]), up = na.map((v, c) => v + nb[c]);
  const out = [up[1] * e[2] - up[2] * e[1], up[2] * e[0] - up[0] * e[2], up[0] * e[1] - up[1] * e[0]], l = Math.hypot(...out);
  return l < 1e-9 ? null : out.map((v) => v / l);
}

/** Push the rim of a sheet outwards, so glass reaches under its frame and no daylight shows between them. */
function widen(part: Part, base: number, by: number) {
  const open = new Map<string, [number, number]>();
  for (let t = 0; t < part.tri.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = part.tri[t + k], b = part.tri[t + ((k + 1) % 3)];
    if (!open.delete(`${b},${a}`)) open.set(`${a},${b}`, [a, b]);
  }
  const at = (v: number) => part.pos.slice(v * 3, v * 3 + 3), up = (v: number) => part.nor.slice(v * 3, v * 3 + 3), push = new Map<number, number[]>();
  for (const [a, b] of open.values()) {
    // The middle of the car is not a rim: the other half carries on from there.
    if (a < base || (Math.abs(at(a)[1]) < 1e-6 && Math.abs(at(b)[1]) < 1e-6)) continue;
    const out = sideways(at(a), at(b), up(a), up(b));
    for (const v of out ? [a, b] : []) push.set(v, (push.get(v) ?? [0, 0, 0]).map((s, c) => s + out![c]));
  }
  for (const [v, way] of push) {
    const middle = Math.abs(part.pos[v * 3 + 1]) < 1e-6, l = Math.hypot(...way) || 1;
    way.forEach((w, c) => { if (!(middle && c === 1)) part.pos[v * 3 + c] -= (w / l) * by; });
  }
}

const INNER = 0.5;

/** Where the skin ends: window frames turn inwards a little, wheel openings reach all the way to the inner wall. */
function edgeWall(into: Part, { design: d }: Model, a: number[], b: number[], inner: Spots, face: number[]) {
  if (a[2] > d.tyre + d.arch + 0.06) {
    if (Math.abs(a[1]) > 1e-6 || Math.abs(b[1]) > 1e-6) into.quad([a, b, ...inner], face, swatchIndex('trim'), [0.5, 0.5, 0.2, 0.2]);
    return;
  }
  const [front, rear] = d.axles, axle = Math.abs(a[0] - front) < Math.abs(a[0] - rear) ? front : rear;
  if (Math.min(a[1], b[1]) < INNER + 0.02 || Math.hypot(a[0] - axle, a[2] - d.tyre) > d.arch + 0.03) return;
  const out = [(a[0] + b[0]) / 2 - axle, 0, (a[2] + b[2]) / 2 - d.tyre], l = Math.hypot(...out);
  into.quad([a, b, [a[0], INNER, a[2]], [b[0], INNER, b[2]]], out.map((v) => -v / l), swatchIndex('under'), [0.45, 0.45, 0.08, 0.08]);
}

function closeWheelOpenings(into: Part, { design: d }: Model, fine: boolean) {
  const steps = fine ? 24 : 12, wide = d.arch * 1.05, low = Math.min(d.floor - 0.022, d.tyre - 0.05), kind = swatchIndex('under');
  for (const axle of d.axles) {
    const centre = into.point([axle, INNER, d.tyre], [0, 1, 0], kind, 0.08);
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const q = into.point([axle + Math.cos(a) * wide, INNER, Math.max(low, d.tyre + Math.sin(a) * wide)], [0, 1, 0], kind, 0.1);
      if (i > 0) into.face(centre, q, q - 1);
    }
  }
}
