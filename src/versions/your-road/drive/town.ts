/** Draws the neighbourhood of a curve: side streets as openings in the ploughed bank, and buildings with snow on their roofs. */
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BufferAttribute, BufferGeometry, Group, Mesh, ShaderMaterial, ShapeUtils, Vector2, type IUniform, type Scene } from 'three';
import type { Point } from '../../../core/road';
import { project, type Road } from '../../../core/sim';
import { Solid, solidMaterial, solidShadow, type Finish } from '../../../core/world/props/solid';
import { LIGHTING, type Shade } from '../../../core/world/shade';
import { blocker, eyeOf, type Place, type Stand } from './framing';
import type { Building, Neighbourhood, SideStreet } from './neighbourhood';

/** The layer only the sun's camera looks at (shadows.ts). */
const SUN_LAYER = 1;
/** The paved edges of the main road, right and left of your lane's middle, in metres. */
const [RIGHT, LEFT] = [-2.35, 5.95];
/** Nothing solid stands closer to the road than this. A car that slides off needs the room. */
const CLEAR = 9;
/** Buildings stay under this slope from the road, so the camera can always see the road over them. */
const OVERLOOK = 0.2;
/** A building closer to the camera than this share of the way to the road is only a big roof in the way. */
const CLOSE = 0.5;
const WALLS: readonly Finish[] = ['#c9c4b8', '#a8533f', '#7f9fb5', '#d8c48f', '#8fa98c', '#b5735a', '#dfe3e6', '#5f7f99'].map((color) => ({ color, snow: 0.2 }));
const GLASS: Finish = { color: '#1d242b', snow: 0 };
const ROOF: Finish = { color: '#6a6f74', snow: 1.6 };

type HeightAt = (x: number, y: number) => number;
interface House extends Place {
  radius: number;
  /** From the road up to its ridge, in metres. */
  tall: number;
  /** Its part of the list of faces. */
  first: number;
  count: number;
}

/** Keeps trees out of a round spot. */
type Take = (x: number, y: number, r: number) => void;

export interface Town {
  /** Builds it on the road that's in the scene. It replaces the last one. */
  build(around: Neighbourhood | null, road: Road, heightAt: HeightAt): void;
  /** Takes away the buildings that hide these spots on the road from there, or that fill the picture up close. Null brings them all back. */
  open(view: { stand: Stand; spots: readonly Place[] } | null): void;
  /** True where a street or a building is, so no tree may stand there. */
  covers(x: number, y: number): boolean;
}

/** The stage's own light rules, so what's built here sits in the same morning. Any of the ground's materials knows them. */
function shadeOf(ground: ShaderMaterial, low: boolean): Shade {
  return {
    uniforms: ground.uniforms as Record<string, IUniform>,
    apply() {},
    material: ({ own, lightOnce: _, vertexShader, fragmentShader, ...rest }) => new ShaderMaterial({
      ...rest, vertexShader, fragmentShader: `${low ? '#define LOW\n' : ''}${LIGHTING}\n${fragmentShader}`, uniforms: { ...ground.uniforms, ...own },
    }),
  };
}

/** The road strip and the fields around it. They wear one material, and it's the only one with a mirror in it. */
const groundIn = (scene: Scene) => scene.children.filter((part): part is Mesh<BufferGeometry, ShaderMaterial> => {
  const material = (part as Mesh).material as ShaderMaterial | undefined;
  return !!material?.uniforms?.uMirrorMatrix;
});

export function createTown(scene: Scene, low: boolean): Town {
  const group = new Group();
  scene.add(group);
  let houses: House[] = [];
  /** Which corners make up every face, and the same list as it was with every building there. */
  let index: BufferAttribute | null = null;
  let whole: ArrayLike<number> = [];
  /** Round spots no tree may stand in, by 16 m squares. */
  const taken = new Map<string, { x: number; y: number; r: number }[]>();
  const take: Take = (x, y, r) => {
    const key = `${Math.floor(x / 16)},${Math.floor(y / 16)}`;
    (taken.get(key) ?? taken.set(key, []).get(key)!).push({ x, y, r });
  };

  function clear(): void {
    for (const part of [...group.children] as Mesh<BufferGeometry, ShaderMaterial>[]) {
      part.geometry.dispose();
      part.material.dispose();
      group.remove(part);
    }
    taken.clear();
    [houses, index] = [[], null];
  }

  return {
    build(around, road, heightAt) {
      clear();
      const ground = groundIn(scene);
      if (!around || !ground.length) return;
      const shade = shadeOf(ground[0].material, low);

      const raised = around.buildings.flatMap((building) => raise(building, road, heightAt, take) ?? []);
      if (raised.length) {
        const shape = mergeGeometries(raised.map((one) => one.shape));
        let first = 0;
        houses = raised.map(({ shape: own, ...about }) => {
          const count = own.index!.count;
          first += count;
          return { ...about, first: first - count, count };
        });
        index = shape.index;
        whole = index!.array.slice();
        const shadow = new Mesh(shape, solidShadow(shade));
        shadow.layers.set(SUN_LAYER);
        group.add(new Mesh(shape, solidMaterial(shade)), shadow);
      }

      const paving: Paving = { position: [], normal: [], road: [], index: [], digs: new Map() };
      for (const street of around.streets) pave(paving, street, road, heightAt, take);
      for (const part of ground) open(part.geometry, paving.digs);
      if (paving.index.length) {
        const shape = new BufferGeometry();
        shape.setAttribute('position', new BufferAttribute(new Float32Array(paving.position), 3));
        shape.setAttribute('normal', new BufferAttribute(new Float32Array(paving.normal), 3));
        shape.setAttribute('road', new BufferAttribute(new Float32Array(paving.road), 2));
        shape.setIndex(paving.index);
        const { vertexShader, fragmentShader, uniforms } = ground[0].material;
        // The stage's mirror is level with the main road and would show nonsense here.
        group.add(new Mesh(shape, new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...uniforms, uMirrorOn: { value: 0 }, uGrip: { value: SALTED } }, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -30 })));
      }
      for (const part of group.children) part.frustumCulled = false;
    },
    open(view) {
      if (!index) return;
      (index.array as Uint32Array).set(whole);
      if (view) {
        const [hides, eye] = [blocker(view.stand, view.spots), eyeOf(view.stand)];
        for (const { x, y, radius, tall, first, count } of houses) {
          if (Math.hypot(x - eye.x, y - eye.y) < view.stand.distance * CLOSE + radius || hides(x, y, radius + 2, tall)) (index.array as Uint32Array).fill(0, first, first + count);
        }
      }
      index.needsUpdate = true;
    },
    covers(x, y) {
      const [cx, cy] = [Math.floor(x / 16), Math.floor(y / 16)];
      for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
        if (taken.get(`${cx + dx},${cy + dy}`)?.some((spot) => (spot.x - x) ** 2 + (spot.y - y) ** 2 < spot.r ** 2)) return true;
      }
      return false;
    },
  };
}

/** Metres past the paved edge of the road, for a spot near it. */
function past(road: Road, { x, y }: Point): number {
  let [near, least] = [0, Infinity];
  for (let i = 0; i < road.n; i += 6) {
    const gap = (road.x[i] - x) ** 2 + (road.y[i] - y) ** 2;
    if (gap < least) [near, least] = [i, gap];
  }
  const { n } = project(road, x, y, near * road.ds);
  return Math.max(n < 0 ? RIGHT - n : n - LEFT, Math.sqrt(least) - LEFT - 3);
}

/** The same pick for the same house every time. */
const pickFrom = ({ x, y }: Point) => Math.abs(Math.sin(Math.round(x) * 12.9898 + Math.round(y) * 78.233) * 43758.5453) % 1;

// ---- buildings ----
function raise({ corners, area }: Building, road: Road, heightAt: HeightAt, take: Take): (Omit<House, 'first' | 'count'> & { shape: BufferGeometry }) | null {
  const gap = Math.min(...corners.map((p) => past(road, p)));
  if (gap < CLEAR || area < 12) return null;
  const dice = pickFrom(corners[0]);
  const wanted = area < 45 ? 2.5 : area < 320 ? 4.4 + dice * 1.6 : area < 1500 ? 6.5 + dice * 3 : 8 + dice * 5;
  const tall = Math.min(wanted, 1.5 + gap * OVERLOOK);
  if (tall < 2) return null;
  const foot = Math.min(...corners.map((p) => heightAt(p.x, p.y))) - 0.4;
  const top = Math.max(...corners.map((p) => heightAt(p.x, p.y))) + tall;
  const wall = WALLS[Math.floor(dice * 997) % WALLS.length];
  const solid = new Solid();
  for (const { x, y } of corners) take(x, y, 4);
  const centre = { x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length, y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length };
  take(centre.x, centre.y, 4 + Math.sqrt(area) / 2);

  const plain = area < 320 ? boxAround(corners) : corners;
  plain.forEach((a, i) => {
    const b = plain[(i + 1) % plain.length];
    solid.face([[a.x, a.y, foot], [b.x, b.y, foot], [b.x, b.y, top], [a.x, a.y, top]], wall);
    windows(solid, a, b, top - tall, tall);
  });
  if (area < 320) gable(solid, plain, top, wall);
  else {
    const flat = ShapeUtils.triangulateShape(plain.map((p) => new Vector2(p.x, p.y)), []);
    for (const three of flat) solid.face(three.map((i) => [plain[i].x, plain[i].y, top + 0.25]), ROOF);
    plain.forEach((a, i) => {
      const b = plain[(i + 1) % plain.length];
      solid.face([[a.x, a.y, top], [b.x, b.y, top], [b.x, b.y, top + 0.25], [a.x, a.y, top + 0.25]], { color: '#e6ebf1' });
    });
  }
  return { ...centre, radius: Math.max(...corners.map((p) => Math.hypot(p.x - centre.x, p.y - centre.y))), tall: top + (area < 320 ? 2.6 : 0.3), shape: solid.build() };
}

/** A row of windows for every floor, on walls long enough to have some. */
function windows(solid: Solid, a: Point, b: Point, floor: number, tall: number): void {
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  const count = Math.min(14, Math.floor((long - 1) / 2.9));
  if (count < 1) return;
  const [ux, uy] = [(b.x - a.x) / long, (b.y - a.y) / long];
  const at = (along: number, up: number) => [a.x + ux * along + uy * 0.04, a.y + uy * along - ux * 0.04, up];
  for (let up = floor + 1; up + 1.6 < floor + tall; up += 3) {
    for (let i = 0; i < count; i++) {
      const middle = (long * (i + 0.5)) / count;
      solid.face([at(middle - 0.55, up), at(middle + 0.55, up), at(middle + 0.55, up + 1.35), at(middle - 0.55, up + 1.35)], GLASS);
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
function gable(solid: Solid, [a, b, c, d]: readonly Point[], top: number, wall: Finish): void {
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
    solid.face(order([eave(left, snow), eave(right, snow), peak(right, snow), peak(left, snow)]), ROOF);
    solid.face(order([eave(left, 0), eave(right, 0), eave(right, snow), eave(left, snow)]), { color: '#dfe6ee' });
    solid.face([eave(right, 0), peak(right, 0), peak(right, snow), eave(right, snow)], { color: '#dfe6ee' });
    solid.face([peak(left, 0), eave(left, 0), eave(left, snow), peak(left, snow)], { color: '#dfe6ee' });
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
  [-1, 1, RIGHT], [-1, 0.82, RIGHT + 0.5], [-1, 0.82, -1.5], [0, 0, 0], [1, 0.82, 1.5], [1, 0.82, RIGHT + 0.5], [1, 1, RIGHT],
];
/** Side streets start this far past the edge of the main road, so a little on it, in metres. */
const EDGE = -0.5;
/** Grip of what the side streets are covered in, only for its looks: salted tar, with no ice for the sun to glare on. */
const SALTED = 0.75;
const squareOf = (x: number, y: number) => Math.floor(x / 16) * 73856093 + Math.floor(y / 16);

function pave({ position, normal, road: copy, index, digs }: Paving, { line, width }: SideStreet, road: Road, heightAt: HeightAt, take: Take): void {
  const half = width / 2;
  const spots = line.flatMap((p, i) => {
    const spot = { ...p, past: past(road, p) };
    if (!i) return [spot];
    // One more right at the edge of the main road, so the two surfaces meet.
    const before = { ...line[i - 1], past: past(road, line[i - 1]) };
    if (before.past < EDGE === spot.past < EDGE) return [spot];
    const part = (EDGE - before.past) / (spot.past - before.past);
    return [{ x: before.x + (p.x - before.x) * part, y: before.y + (p.y - before.y) * part, past: EDGE }, spot];
  });
  const sides = spots.map((_, i) => {
    const [a, b] = [spots[Math.max(0, i - 1)], spots[Math.min(spots.length - 1, i + 1)]];
    const way = Math.atan2(b.y - a.y, b.x - a.x);
    return { x: -Math.sin(way), y: Math.cos(way) };
  });
  // Level with the road where they meet, and lying on the snow farther out.
  const levels = spots.map(({ past: away }, i) => {
    // The highest ground around, because the snow between two of these spots can bulge.
    let lie = -Infinity;
    for (const k of [i - 1, i, i + 1]) {
      const at = spots[Math.max(0, Math.min(spots.length - 1, k))];
      for (const n of [-half, 0, half]) lie = Math.max(lie, heightAt(at.x + sides[i].x * n, at.y + sides[i].y * n));
    }
    lie += 0.12 + Math.min(0.9, away * 0.008);
    const part = Math.max(0, Math.min(1, (away - 4) / 22));
    return 0.03 + (lie - 0.03) * part * part * (3 - 2 * part);
  });
  let along = 0;
  let before = -1;
  spots.forEach((spot, i) => {
    if (i) along += Math.hypot(spot.x - spots[i - 1].x, spot.y - spots[i - 1].y);
    if (spot.past < EDGE) {
      before = -1;
      return;
    }
    take(spot.x, spot.y, half + 3);
    const first = position.length / 3;
    for (const [side, share, copies] of ROWS) {
      const n = side * share * half;
      position.push(spot.x + sides[i].x * n, levels[i], -(spot.y + sides[i].y * n));
      normal.push(0, 1, 0);
      copy.push(along, copies);
    }
    if (before >= 0) for (let k = 0; k < ROWS.length - 1; k++) index.push(before + k, first + k, before + k + 1, first + k, first + k + 1, before + k + 1);
    before = first;
    if (!spots[i + 1]) return;
    const dig: Dig = { a: spot, b: spots[i + 1], half, level: Math.min(levels[i], levels[i + 1]) - 0.1 };
    for (const dx of [-16, 0, 16]) for (const dy of [-16, 0, 16]) {
      const key = squareOf(spot.x + dx, spot.y + dy);
      (digs.get(key) ?? digs.set(key, []).get(key)!).push(dig);
    }
  });
}

/** Lowers the ground under the streets, so the bank beside the road has an opening and no snow comes through. */
function open(ground: BufferGeometry, digs: Paving['digs']): void {
  if (!digs.size) return;
  const [position, normal] = [ground.getAttribute('position') as BufferAttribute, ground.getAttribute('normal') as BufferAttribute];
  const p = position.array as Float32Array;
  for (let i = 0; i < p.length; i += 3) {
    const [x, y] = [p[i], -p[i + 2]];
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
