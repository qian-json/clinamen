import { BufferAttribute, BufferGeometry } from 'three';
import { overdue, type Work } from '../pieces';
import type { Ground } from './heights';
import { pastEdge, wideAt } from './path';
import { bareAt, sink, TIGHT, widthAt } from './ribbon';

const SMALLEST = 4;
/** Cells on steep slopes go on splitting down to this. The real land only needs it where a slope begins or ends. */
const FINEST = 1, REAL_FINEST = 2;
/** The real land needs smaller cells far away too, or its ridges would come out blunt. */
const REAL_DETAIL = 0.6;
const MARGIN = 900;

/** Farther out than this, in metres past the road, the real land is measured once for each corner and not three times. */
const BY_FACES = 22;

interface Cell { x: number; y: number; size: number; kids: Cell[] | null }

/**
 * The fields around the road. Square cells, small near the road and large far away. Neighbours
 * differ by one step at most, and each cell is a fan that meets every neighbour's corner, so there
 * are no cracks.
 */
export function* makeTerrain(ground: Ground, width: { left: Float32Array; right: Float32Array }, detail: number): Work<BufferGeometry> {
  const { path } = ground;
  if (ground.real) detail *= REAL_DETAIL;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = -path.first; i < path.count + path.first; i++) {
    x0 = Math.min(x0, path.x[i]); x1 = Math.max(x1, path.x[i]);
    y0 = Math.min(y0, path.y[i]); y1 = Math.max(y1, path.y[i]);
  }
  const span = Math.max(x1 - x0, y1 - y0) + 2 * MARGIN;
  const size = SMALLEST * 2 ** Math.ceil(Math.log2(span / SMALLEST));
  const root: Cell = { x: (x0 + x1 - size) / 2, y: (y0 + y1 - size) / 2, size, kids: null };
  /** Cells share their corners, so what was measured once is kept. */
  const keyOf = (x: number, y: number) => Math.round((x - root.x) * 2) * 100003 + Math.round((y - root.y) * 2);
  const measured = new Map<number, number>();
  const heightAt = (x: number, y: number, s: number) => {
    const key = keyOf(x, y);
    let h = measured.get(key);
    if (h === undefined) measured.set(key, (h = ground.at(x, y, s, 1)));
    return h;
  };
  const steep = ({ x, y, size }: Cell) => {
    const { s, n, dist } = ground.locate(x + size / 2, y + size / 2);
    if (dist > 60) return false;
    const past = pastEdge(path, s, n), room = ground.real ? widthAt(path, width, s, n) : 0;
    if (ground.real && past < 3 + size && dist < wideAt(path, s) + 4 + size && room < TIGHT) return true;
    // Here the fields and the strip lie on top of each other, so they have to agree closely.
    const shared = ground.real && Math.abs(past - room + 2.5) < 3 + size;
    if (size <= REAL_FINEST && ground.real && !shared) return false;
    const h = [heightAt(x, y, s), heightAt(x + size, y, s), heightAt(x, y + size, s), heightAt(x + size, y + size, s)];
    if (ground.real) return Math.abs(heightAt(x + size / 2, y + size / 2, s) - (h[0] + h[1] + h[2] + h[3]) / 4) > (shared ? 0.12 : 0.3);
    return Math.max(...h) - Math.min(...h) > size * 0.55;
  };

  const split = (cell: Cell) => {
    const h = cell.size / 2;
    cell.kids = [0, 1, 2, 3].map((k) => ({ x: cell.x + (k & 1) * h, y: cell.y + (k >> 1) * h, size: h, kids: null }));
  };
  const grow = function* (cell: Cell): Work {
    if (overdue()) yield;
    if (cell.size <= SMALLEST) {
      if (!ground.hilly || cell.size <= FINEST || !steep(cell)) return;
      split(cell);
      for (const kid of cell.kids!) yield* grow(kid);
      return;
    }
    const { dist } = ground.locate(cell.x + cell.size / 2, cell.y + cell.size / 2);
    const gap = Math.max(0, dist - cell.size * 0.72);
    if (cell.size <= Math.max(SMALLEST, (gap - 8) * detail)) return;
    split(cell);
    for (const kid of cell.kids!) yield* grow(kid);
  };
  yield* grow(root);

  const leafAt = (x: number, y: number): Cell | null => {
    if (x < root.x || y < root.y || x >= root.x + root.size || y >= root.y + root.size) return null;
    let cell = root;
    while (cell.kids) {
      const h = cell.size / 2;
      cell = cell.kids[(x >= cell.x + h ? 1 : 0) + (y >= cell.y + h ? 2 : 0)];
    }
    return cell;
  };
  /** The cells that aren't split, in the same order as always: each one's kids in turn, all the way down. */
  const leaves = function* (): Work<Cell[]> {
    const out: Cell[] = [], stack = [root];
    while (stack.length) {
      const cell = stack.pop()!;
      if (cell.kids) for (let k = 3; k >= 0; k--) stack.push(cell.kids[k]);
      else if (out.push(cell) % 500 === 0 && overdue()) yield;
    }
    return out;
  };
  const sides = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const across = (c: Cell, k: number, t: number) => {
    const [dx, dy] = sides[k];
    const px = dx ? c.x + (dx > 0 ? c.size + 0.01 : -0.01) : c.x + c.size * t;
    const py = dy ? c.y + (dy > 0 ? c.size + 0.01 : -0.01) : c.y + c.size * t;
    return leafAt(px, py);
  };
  for (let changed = true; changed;) {
    changed = false;
    yield;
    for (const c of yield* leaves()) {
      if (overdue()) yield;
      if (c.kids || c.size <= FINEST) continue;
      const tooFine = [0, 1, 2, 3].some((k) => [0.1, 0.9].some((t) => (across(c, k, t)?.size ?? c.size) < c.size / 2));
      if (tooFine) { split(c); changed = true; }
    }
  }

  const seen = new Map<number, number>();
  const position: number[] = [], normal: number[] = [], bare: number[] = [], road: number[] = [], index: number[] = [];
  const vertex = (x: number, y: number): number => {
    const key = keyOf(x, y);
    const known = seen.get(key);
    if (known !== undefined) return known;
    const { s, n, dist } = ground.locate(x, y);
    const past = Math.max(pastEdge(path, s, n), dist - wideAt(path, s));
    const e = past > 100 ? 4 : 1;
    const id = position.length / 3, room = widthAt(path, width, s, n);
    let down = sink(past, room, ground.real);
    if (ground.real && room < TIGHT && past < room + 2) {
      // At the top of a wall between two stretches of road it stays below, or its triangles would stick out of that wall.
      const here = ground.at(x, y, s, 1), low = Math.min(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ground.at(x + dx, y + dy, undefined, 1)));
      if (here - low > (room < 3 ? 0.7 : 1.5)) down = Math.max(down, here - low + 0.5);
    }
    // Past the strip only "how far from the road" matters, and it must not flip sides between corners. Between tight bends
    // the strip can end halfway across a pavement, and then the rest of it is drawn here.
    road.push(s, path.wide + Math.max(past, path.wider ? Math.min(2, room - 0.5) : 2), ground.town(s, n));
    bare.push(0, 0, 0, 0);
    seen.set(key, id);
    if (ground.real && past > BY_FACES) {
      // Which way it faces follows from the triangles around it, see below.
      position.push(x, heightAt(x, y, s) - down, -y);
      normal.push(0, 0, 0);
      return id;
    }
    const lie = (deep: number) => {
      const h = deep === 1 ? heightAt(x, y, s) : ground.at(x, y, s, deep);
      const nx = (h - ground.at(x + e, y, s, deep)) / e, ny = (h - ground.at(x, y + e, s, deep)) / e, l = Math.hypot(nx, ny, 1);
      return { h, nx: nx / l, up: 1 / l, nz: -ny / l };
    };
    const snowy = lie(1);
    position.push(x, snowy.h - down, -y);
    normal.push(snowy.nx, snowy.up, snowy.nz);
    if (past > -1 && past < 7) {
      const under = lie(0);
      bareAt(bare, id * 4, snowy.h, under.h - down, under.nx, under.nz);
    }
    return id;
  };
  yield;
  for (const c of yield* leaves()) {
    if (overdue()) yield;
    const { x, y, size: z } = c;
    const corners = [[x, y], [x + z, y], [x + z, y + z], [x, y + z]];
    const ring: number[] = [];
    for (let k = 0; k < 4; k++) {
      ring.push(vertex(corners[k][0], corners[k][1]));
      if ((across(c, k, 0.1)?.size ?? z) < z) {
        const next = corners[(k + 1) % 4];
        ring.push(vertex((corners[k][0] + next[0]) / 2, (corners[k][1] + next[1]) / 2));
      }
    }
    const middle = vertex(x + z / 2, y + z / 2);
    for (let k = 0; k < ring.length; k++) index.push(middle, ring[k], ring[(k + 1) % ring.length]);
  }

  yield;
  if (ground.real) yield* faceOut(position, normal, index);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('bare', new BufferAttribute(new Float32Array(bare), 4));
  g.setAttribute('road', new BufferAttribute(new Float32Array(road), 3));
  g.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  return g;
}

/** Fills in the directions that are still missing: the average of the triangles around a corner, big ones counting more. */
function* faceOut(position: number[], normal: number[], index: number[]): Work {
  const sum = new Float64Array(normal.length);
  for (let i = 0; i < index.length; i += 3) {
    if (i % 300 === 0 && overdue()) yield;
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, up = ny < 0 ? -1 : 1;
    for (const o of [a, b, c]) {
      sum[o] += nx * up;
      sum[o + 1] += ny * up;
      sum[o + 2] += nz * up;
    }
  }
  yield;
  for (let o = 0; o < normal.length; o += 3) {
    if (normal[o + 1]) continue;
    const l = Math.hypot(sum[o], sum[o + 1], sum[o + 2]) || 1;
    for (let k = 0; k < 3; k++) normal[o + k] = sum[o + k] / l;
  }
}
