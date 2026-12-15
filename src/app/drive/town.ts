/** Draws the neighbourhood of a curve: side streets as openings in the ploughed bank, and buildings. The snow on their roofs goes when the winter does. */
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferAttribute, BufferGeometry, Group, Mesh, ShaderMaterial, ShapeUtils, Vector2, type Scene } from 'three';
import { nearestOf } from '../../core/nearest';
import type { Point } from '../../core/road';
import { looksOf } from '../table/model/homes';
import { project, type Road } from '../../core/sim';
import type { Work } from '../../core/world/pieces';
import { Solid, solidMaterial, solidShadow, type Finish } from '../../core/world/props/solid';
import { groundIn, stageLight } from './light';
import type { Building, Neighbourhood, SideStreet } from './neighbourhood';
import { pavedOn, pointOn, type Paved } from './path';

/** The layer only the sun's camera looks at (shadows.ts). */
const SUN_LAYER = 1;
/** Nothing solid stands closer to the road than this. A car that slides off needs the room. */
const CLEAR = 9;
/** Buildings stay under this slope from the road, so the camera can always see the road over them. */
const OVERLOOK = 0.2;
const GLASS: Finish = { color: '#1d242b', snow: 0 };
/** Somebody's home. How bright it is follows the time of day. */
const LAMPLIT: Finish = { color: '#5f452b', snow: 0, glow: 1 };
/** Snow lies thick on a roof, and hardly any sticks to a wall. */
const THICK = 1.6, THIN = 0.2;
/** The edge of the snow on a roof, and the edge of the roof itself when there is none. */
const EAVES: Finish = { color: '#dfe6ee', bare: '#4f565c' };

/** Room kept free on both sides of a side street where it comes in, in metres. */
const MOUTH = 1.6;

type HeightAt = (x: number, y: number, near?: number) => number;

/** The main road, as everything beside it needs to know it. The edges are the usual ones, which is how the ground counts them in wider bends too. */
interface Main extends Paved {
  road: Road;
  /** Metres past the paved edge for a spot near the road, and how far along it that is. Negative on the road. */
  beside(p: Point): { past: number; s: number };
}

/** Keeps trees out of a round spot. */
type Take = (x: number, y: number, r: number) => void;

export interface Town {
  /** Builds it on the road that's in the scene, a house and a street at a time. It replaces the last one. */
  build(around: Neighbourhood | null, road: Road, leftHand: boolean, heightAt: HeightAt): Work;
  clear(): void;
  /** True where a street or a building is, so no tree may stand there. */
  covers(x: number, y: number): boolean;
}

/** Says where the side streets are, before any of it is built, with a little room on both sides. */
export function streetsAt({ streets }: Neighbourhood): (x: number, y: number) => boolean {
  const pieces = new Map<number, { a: Point; b: Point; reach: number }[]>();
  for (const { line, width } of streets) line.forEach((b, i) => {
    const a = line[Math.max(0, i - 1)], key = squareOf(b.x, b.y);
    (pieces.get(key) ?? pieces.set(key, []).get(key)!).push({ a, b, reach: width / 2 + MOUTH });
  });
  return (x, y) => [-16, 0, 16].some((dx) => [-16, 0, 16].some((dy) => pieces.get(squareOf(x + dx, y + dy))?.some(({ a, b, reach }) => {
    const [ex, ey] = [b.x - a.x, b.y - a.y], t = clamp(((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey || 1));
    return Math.hypot(x - a.x - ex * t, y - a.y - ey * t) < reach;
  })));
}

/** A spot is in a town with about this many houses around it, in metres, and not with fewer than the first. */
const AROUND = 75, SOME = [1.5, 4.5] as const;

/** How much of a town it is at a spot, 0 to 1, going by the buildings around. It changes slowly, so one empty lot doesn't show. */
export function townAt({ buildings }: Neighbourhood): (x: number, y: number) => number {
  const squares = new Map<string, { x: number; y: number; counts: number }[]>();
  for (const { corners: [p], area } of buildings) {
    const key = `${Math.floor(p.x / AROUND)},${Math.floor(p.y / AROUND)}`;
    // A shed isn't a house, and a supermarket is more than one.
    (squares.get(key) ?? squares.set(key, []).get(key)!).push({ ...p, counts: Math.min(2.5, Math.sqrt(area / 150)) * (area < 45 ? 0.5 : 1) });
  }
  return (x, y) => {
    const [cx, cy] = [Math.floor(x / AROUND), Math.floor(y / AROUND)];
    let sum = 0;
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const house of squares.get(`${cx + dx},${cy + dy}`) ?? []) {
      sum += house.counts * Math.max(0, 1 - ((house.x - x) ** 2 + (house.y - y) ** 2) / AROUND ** 2);
    }
    return ease(clamp((sum - SOME[0]) / (SOME[1] - SOME[0])));
  };
}

export function createTown(scene: Scene, low: boolean): Town {
  const group = new Group();
  scene.add(group);
  /** Round spots no tree may stand in, by 16 m squares, and the box they all lie in. Asked about every blade of grass, so it has to be quick. */
  const taken = new Map<number, { x: number; y: number; r: number }[]>();
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const take: Take = (x, y, r) => {
    const key = squareOf(x, y);
    (taken.get(key) ?? taken.set(key, []).get(key)!).push({ x, y, r });
    [box.x0, box.y0, box.x1, box.y1] = [Math.min(box.x0, x - r), Math.min(box.y0, y - r), Math.max(box.x1, x + r), Math.max(box.y1, y + r)];
  };

  function clear(): void {
    for (const part of [...group.children] as Mesh<BufferGeometry, ShaderMaterial>[]) {
      part.geometry.dispose();
      part.material.dispose();
      group.remove(part);
    }
    taken.clear();
    Object.assign(box, { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
  }

  return {
    clear,
    *build(around, road, leftHand, heightAt) {
      const ground = groundIn(scene);
      if (!around || !ground.length) return clear();
      const shade = stageLight(scene, low), main = mainRoad(road, leftHand);
      // The old town stays until the new one is all there, for a road that grows under a car that's driving on it.
      const fresh: Mesh[] = [], spots: Parameters<Take>[] = [];
      const later: Take = (...spot) => void spots.push(spot);

      const raised: BufferGeometry[] = [];
      for (const building of around.buildings) {
        const made = raise(building, main, heightAt, later);
        if (made) raised.push(made);
        yield;
      }
      if (raised.length) {
        const shape = mergeGeometries(raised);
        const shadow = new Mesh(shape, solidShadow(shade));
        shadow.layers.set(SUN_LAYER);
        fresh.push(new Mesh(shape, solidMaterial(shade)), shadow);
      }

      const paving: Paving = { position: [], normal: [], road: [], index: [], digs: new Map() };
      const joined = meetings(around.streets, main);
      for (const street of around.streets) {
        pave(paving, street, main, joined, heightAt, later);
        yield;
      }
      for (const part of ground) yield* open(part.geometry, paving.digs, main);
      if (paving.index.length) {
        const shape = new BufferGeometry();
        shape.setAttribute('position', new BufferAttribute(new Float32Array(paving.position), 3));
        shape.setAttribute('normal', new BufferAttribute(new Float32Array(paving.normal), 3));
        shape.setAttribute('road', new BufferAttribute(new Float32Array(paving.road), 2));
        shape.setIndex(paving.index);
        const { vertexShader, fragmentShader, uniforms } = ground[0].material;
        // The stage's mirror is level with the main road and would show nonsense here.
        fresh.push(new Mesh(shape, new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...uniforms, uMirrorOn: { value: 0 }, uGrip: { value: SALTED } }, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -30 })));
      }
      clear();
      for (const spot of spots) take(...spot);
      for (const part of fresh) part.frustumCulled = false;
      if (fresh.length) group.add(...fresh);
    },
    covers(x, y) {
      if (x < box.x0 || x > box.x1 || y < box.y0 || y > box.y1) return false;
      for (let dx = -16; dx <= 16; dx += 16) for (let dy = -16; dy <= 16; dy += 16) {
        const spots = taken.get(squareOf(x + dx, y + dy));
        if (spots) for (const spot of spots) if ((spot.x - x) ** 2 + (spot.y - y) ** 2 < spot.r ** 2) return true;
      }
      return false;
    },
  };
}

function mainRoad(road: Road, leftHand: boolean): Main {
  const nearest = nearestOf(road.x, road.y, road.n, 6);
  return {
    road, ...pavedOn(road, leftHand),
    beside({ x, y }) {
      const { i: near, d2: least } = nearest(x, y);
      const { s, n } = project(road, x, y, near * road.ds);
      // Tight bends are wider.
      const { right, left } = pavedOn(road, leftHand, s), wide = Math.max(left, -right);
      return { past: Math.max(n < 0 ? right - n : n - left, Math.sqrt(least) - wide - 3), s };
    },
  };
}

/** The same pick for the same house every time. */
const pickFrom = ({ x, y }: Point) => Math.abs(Math.sin(Math.round(x) * 12.9898 + Math.round(y) * 78.233) * 43758.5453) % 1;

// ---- buildings ----
function raise({ corners, area }: Building, main: Main, heightAt: HeightAt, take: Take): BufferGeometry | null {
  const gap = Math.min(...corners.map((p) => main.beside(p).past));
  if (gap < CLEAR || area < 12) return null;
  // It looks like the little one on the board.
  const looks = looksOf({ corners, area }), dice = pickFrom(corners[0]);
  const tall = Math.min(looks.tall, 1.5 + gap * OVERLOOK);
  if (tall < 2) return null;
  const foot = Math.min(...corners.map((p) => heightAt(p.x, p.y))) - 0.4;
  const top = Math.max(...corners.map((p) => heightAt(p.x, p.y))) + tall;
  const wall: Finish = { color: looks.wall, snow: THIN }, roof: Finish = { color: looks.roof, snow: THICK };
  const solid = new Solid();
  for (const { x, y } of corners) take(x, y, 4);
  const centre = { x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length, y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length };
  take(centre.x, centre.y, 4 + Math.sqrt(area) / 2);

  const plain = looks.flat ? corners : boxAround(corners);
  plain.forEach((a, i) => {
    const b = plain[(i + 1) % plain.length];
    solid.face([[a.x, a.y, foot], [b.x, b.y, foot], [b.x, b.y, top], [a.x, a.y, top]], wall);
    windows(solid, a, b, top - tall, tall, dice + i * 0.37);
  });
  if (!looks.flat) gable(solid, plain, top, wall, roof);
  else {
    const flat = ShapeUtils.triangulateShape(plain.map((p) => new Vector2(p.x, p.y)), []);
    for (const three of flat) solid.face(three.map((i) => [plain[i].x, plain[i].y, top + 0.25]), roof);
    plain.forEach((a, i) => {
      const b = plain[(i + 1) % plain.length];
      solid.face([[a.x, a.y, top], [b.x, b.y, top], [b.x, b.y, top + 0.25], [a.x, a.y, top + 0.25]], EAVES);
    });
  }
  return solid.build();
}

/** A row of windows for every floor, on walls long enough to have some. */
function windows(solid: Solid, a: Point, b: Point, floor: number, tall: number, dice: number): void {
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  const count = Math.min(14, Math.floor((long - 1) / 2.9));
  if (count < 1) return;
  const [ux, uy] = [(b.x - a.x) / long, (b.y - a.y) / long];
  const at = (along: number, up: number) => [a.x + ux * along + uy * 0.04, a.y + uy * along - ux * 0.04, up];
  for (let up = floor + 1; up + 1.6 < floor + tall; up += 3) {
    for (let i = 0; i < count; i++) {
      const middle = (long * (i + 0.5)) / count;
      solid.face([at(middle - 0.55, up), at(middle + 0.55, up), at(middle + 0.55, up + 1.35), at(middle - 0.55, up + 1.35)], (dice * 7.3 + i * 0.618 + up) % 1 < 0.4 ? LAMPLIT : GLASS);
    }
  }
}

/** The smallest box around an outline, lined up with its longest wall. Counter-clockwise, starting with a long side. */
function boxAround(corners: readonly Point[]): Point[] {
  let [turn, longest] = [0, 0];
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long > longest) [longest, turn] = [long, Math.atan2(b.y - a.y, b.x - a.x)];
  });
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [us, vs] = [corners.map((p) => p.x * c + p.y * s), corners.map((p) => p.y * c - p.x * s)];
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const box = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => ({ x: u * c - v * s, y: u * s + v * c }));
  return u1 - u0 >= v1 - v0 ? box : [box[1], box[2], box[3], box[0]];
}

/** A pitched roof over a box whose first side is a long one, with eaves and a thick layer of snow. */
function gable(solid: Solid, [a, b, c, d]: readonly Point[], top: number, wall: Finish, roof: Finish): void {
  const [long, wide] = [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(c.x - b.x, c.y - b.y)];
  const [ux, uy, vx, vy] = [(b.x - a.x) / long, (b.y - a.y) / long, (c.x - b.x) / wide, (c.y - b.y) / wide];
  const rise = Math.min(2.6, wide * 0.32);
  const ridge = top + rise;
  const at = (u: number, v: number, up: number) => [a.x + ux * u + vx * v, a.y + uy * u + vy * v, up];
  solid.face([[b.x, b.y, top], [c.x, c.y, top], at(long, wide / 2, ridge)], wall).face([[d.x, d.y, top], [a.x, a.y, top], at(0, wide / 2, ridge)], wall);
  const [over, drop, snow] = [0.45, (0.45 * rise) / (wide / 2), 0.22];
  for (const [near, sign] of [[0, 1], [wide, -1]]) {
    const eave = (u: number, up: number) => at(u, near - sign * over, top - drop + up);
    const peak = (u: number, up: number) => at(u, wide / 2, ridge + up);
    const [left, right] = [-over, long + over];
    const order = (points: number[][]) => (sign > 0 ? points : points.reverse());
    solid.face(order([eave(left, snow), eave(right, snow), peak(right, snow), peak(left, snow)]), roof);
    solid.face(order([eave(left, 0), eave(right, 0), eave(right, snow), eave(left, snow)]), EAVES);
    solid.face([eave(right, 0), peak(right, 0), peak(right, snow), eave(right, snow)], EAVES);
    solid.face([peak(left, 0), eave(left, 0), eave(left, snow), peak(left, snow)], EAVES);
  }
}

// ---- side streets ----
interface Paving {
  position: number[];
  normal: number[];
  road: number[];
  index: number[];
  /** Every piece of street, by 16 m squares, for lowering the snow under it. */
  digs: Map<number, Dig[]>;
}
interface Dig { a: Point; b: Point; half: number; level: number }

/**
 * Rows across a side street: on which side, how far out as a share of half its width, and the place on the main road
 * whose surface it copies. Those are picked between the painted lines, because side streets rarely have any.
 */
const ROWS: readonly (readonly [side: number, share: number, copies: number])[] = [
  [-1, 1, -2.35], [-1, 0.82, -1.85], [-1, 0.82, -1.5], [0, 0, 0], [1, 0.82, 1.5], [1, 0.82, -1.85], [1, 1, -2.35],
];
/** Grip of what the side streets are covered in, only for its looks: packed snow with the tar showing in the tracks. */
const SALTED = 0.4;
/** Where a street meets the main road it's cut this finely, and within this many metres of it. */
const FINE = { step: 1.2, near: 12 } as const;
/** An end that meets nothing narrows away over this many metres, and one this close to another street does meet it. */
const NARROW = 28, MEETS = 11;
const squareOf = (x: number, y: number) => Math.floor(x / 16) * 73856093 + Math.floor(y / 16);
const ease = (x: number) => x * x * (3 - 2 * x);
const clamp = (x: number) => Math.max(0, Math.min(1, x));

type Joined = (end: Point, own: SideStreet) => boolean;

/** Says whether the end of a street meets the main road or another street. Where the map stops knowing a street, it doesn't. */
function meetings(streets: readonly SideStreet[], main: Main): Joined {
  const spots = new Map<number, { p: Point; street: SideStreet }[]>();
  for (const street of streets) for (const p of street.line) {
    const key = squareOf(p.x, p.y);
    (spots.get(key) ?? spots.set(key, []).get(key)!).push({ p, street });
  }
  return (end, own) => {
    if (main.beside(end).past < own.width / 2 + 2) return true;
    for (const dx of [-16, 0, 16]) for (const dy of [-16, 0, 16]) {
      if (spots.get(squareOf(end.x + dx, end.y + dy))?.some(({ p, street }) => street !== own && Math.hypot(p.x - end.x, p.y - end.y) < MEETS)) return true;
    }
    return false;
  };
}

function pave({ position, normal, road: copy, index, digs }: Paving, street: SideStreet, main: Main, joined: Joined, heightAt: HeightAt, take: Take): void {
  const { line, width } = street;
  const [first, last] = [joined(line[0], street), joined(line[line.length - 1], street)];
  const spots: (Point & { past: number; s: number; along: number })[] = [];
  let long = 0;
  line.forEach((p, i) => {
    const before = line[i - 1], gap = before ? Math.hypot(p.x - before.x, p.y - before.y) : 0;
    const parts = before && Math.min(main.beside(p).past, main.beside(before).past) < FINE.near ? Math.max(1, Math.ceil(gap / FINE.step)) : 1;
    for (let k = before ? 1 : parts; k <= parts; k++) {
      const q = before ? { x: before.x + ((p.x - before.x) * k) / parts, y: before.y + ((p.y - before.y) * k) / parts } : p;
      spots.push({ ...q, ...main.beside(q), along: (long += gap / parts) });
    }
  });
  // Open at both ends, a short one would only be a smudge.
  if (!first && !last && long < NARROW * 3) return;

  const roadAt = (s: number) => {
    const p = pointOn(main.road, s);
    return heightAt(p.x, p.y, s);
  };
  const rows = spots.map(({ along }, i) => {
    const [a, b] = [spots[Math.max(0, i - 1)], spots[Math.min(spots.length - 1, i + 1)]];
    const way = Math.atan2(b.y - a.y, b.x - a.x);
    const half = (width / 2) * Math.min(1, first ? 1 : along / NARROW, last ? 1 : (long - along) / NARROW);
    return { x: -Math.sin(way), y: Math.cos(way), half };
  });
  // Level with the road where they meet, and lying on the ground farther out.
  const levels = spots.map(({ past, s }, i) => {
    // The highest ground around, because the snow between two of these spots can bulge.
    let lie = -Infinity;
    for (const k of [i - 1, i, i + 1]) {
      const at = spots[Math.max(0, Math.min(spots.length - 1, k))], { x, y, half } = rows[i];
      for (const n of [-half, 0, half]) lie = Math.max(lie, heightAt(at.x + x * n, at.y + y * n));
    }
    // Far from the road the ground is drawn more roughly, so it needs a little more room. An open end goes into the ground.
    lie += (0.12 + Math.min(0.5, past * 0.004)) * clamp(rows[i].half) - 0.15 * (1 - clamp(rows[i].half));
    const level = roadAt(s) + 0.03;
    return level + (lie - level) * ease(clamp((past - 4) / 22));
  });

  let before = -1;
  spots.forEach((spot, i) => {
    const { x, y, half } = rows[i];
    // It goes on a little way under the main road, so there's no gap in a corner when they meet at an angle.
    if (spot.past < -half - 1.5) {
      before = -1;
      return;
    }
    // Not from under the road, or the grass on its far side would go too.
    if (half > 0.5 && spot.past > 0) take(spot.x, spot.y, half + 1.5);
    const start = position.length / 3;
    for (const [side, share, copies] of ROWS) {
      const n = side * share * half, p = { x: spot.x + x * n, y: spot.y + y * n };
      let level = levels[i];
      if (spot.past < FINE.near) {
        const at = main.beside(p);
        if (at.past < 0) level = roadAt(at.s) + 0.03 - 0.16 * clamp(-(at.past + 0.35) / 0.8);
      }
      position.push(p.x, level, -p.y);
      normal.push(0, 1, 0);
      copy.push(spot.along, copies);
    }
    if (before >= 0) for (let k = 0; k < ROWS.length - 1; k++) index.push(before + k, start + k, before + k + 1, start + k, start + k + 1, before + k + 1);
    before = start;
    const next = spots[i + 1];
    if (!next || half < 0.5) return;
    const dig: Dig = { a: spot, b: next, half, level: Math.min(levels[i], levels[i + 1]) - 0.1 };
    for (const dx of [-16, 0, 16]) for (const dy of [-16, 0, 16]) {
      const key = squareOf(spot.x + dx, spot.y + dy);
      (digs.get(key) ?? digs.set(key, []).get(key)!).push(dig);
    }
  });
}

/** Lowers the ground under the streets, so the bank beside the road has an opening and no snow comes through. */
function* open(ground: BufferGeometry, digs: Paving['digs'], { right, left }: Main): Work {
  if (!digs.size) return;
  const [position, normal] = [ground.getAttribute('position') as BufferAttribute, ground.getAttribute('normal') as BufferAttribute];
  const p = position.array as Float32Array, across = ground.getAttribute('road') as BufferAttribute;
  // Most of the ground is nowhere near a street.
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const near of digs.values()) for (const { a, b, half } of near) {
    [x0, x1] = [Math.min(x0, a.x - half - 2, b.x - half - 2), Math.max(x1, a.x + half + 2, b.x + half + 2)];
    [y0, y1] = [Math.min(y0, a.y - half - 2, b.y - half - 2), Math.max(y1, a.y + half + 2, b.y + half + 2)];
  }
  for (let i = 0; i < p.length; i += 3) {
    if (i % 30_000 === 0) yield;
    const [x, y] = [p[i], -p[i + 2]];
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    // The main road itself stays where it is.
    const n = across.getY(i / 3);
    if (n > right - 0.1 && n < left + 0.1) continue;
    const near = digs.get(squareOf(x, y));
    if (!near) continue;
    for (const { a, b, half, level } of near) {
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const aside = Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
      if (aside > half + 2) continue;
      p[i + 1] = Math.min(p[i + 1], level + Math.max(0, aside - half) * 0.28);
      normal.setXYZ(i / 3, 0, 1, 0);
    }
  }
  position.needsUpdate = normal.needsUpdate = true;
}
