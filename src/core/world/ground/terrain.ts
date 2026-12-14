import { BufferAttribute, BufferGeometry } from 'three';
import { pastEdge, type Ground } from './heights';
import { bareAt, sink, widthAt } from './ribbon';

const SMALLEST = 4;
/** Cells on steep slopes go on splitting down to this. */
const FINEST = 1;
const MARGIN = 900;

interface Cell { x: number; y: number; size: number; kids: Cell[] | null }

/**
 * The fields around the road. Square cells, small near the road and large far away. Neighbours
 * differ by one step at most, and each cell is a fan that meets every neighbour's corner, so there
 * are no cracks.
 */
export function makeTerrain(ground: Ground, width: { left: Float32Array; right: Float32Array }, detail: number): BufferGeometry {
  const { path } = ground;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = -path.first; i < path.count + path.first; i++) {
    x0 = Math.min(x0, path.x[i]); x1 = Math.max(x1, path.x[i]);
    y0 = Math.min(y0, path.y[i]); y1 = Math.max(y1, path.y[i]);
  }
  const span = Math.max(x1 - x0, y1 - y0) + 2 * MARGIN;
  const steep = ({ x, y, size }: Cell) => {
    const { s, dist } = ground.locate(x + size / 2, y + size / 2);
    if (dist > 60) return false;
    const h = [ground.at(x, y, s, 1), ground.at(x + size, y, s, 1), ground.at(x, y + size, s, 1), ground.at(x + size, y + size, s, 1)];
    return Math.max(...h) - Math.min(...h) > size * 0.55;
  };
  const size = SMALLEST * 2 ** Math.ceil(Math.log2(span / SMALLEST));
  const root: Cell = { x: (x0 + x1 - size) / 2, y: (y0 + y1 - size) / 2, size, kids: null };

  const split = (cell: Cell) => {
    const h = cell.size / 2;
    cell.kids = [0, 1, 2, 3].map((k) => ({ x: cell.x + (k & 1) * h, y: cell.y + (k >> 1) * h, size: h, kids: null }));
  };
  const grow = (cell: Cell) => {
    if (cell.size <= SMALLEST) {
      if (!ground.hilly || cell.size <= FINEST || !steep(cell)) return;
      split(cell);
      cell.kids!.forEach(grow);
      return;
    }
    const { dist } = ground.locate(cell.x + cell.size / 2, cell.y + cell.size / 2);
    const gap = Math.max(0, dist - cell.size * 0.72);
    if (cell.size <= Math.max(SMALLEST, (gap - 8) * detail)) return;
    split(cell);
    cell.kids!.forEach(grow);
  };
  grow(root);

  const leafAt = (x: number, y: number): Cell | null => {
    if (x < root.x || y < root.y || x >= root.x + root.size || y >= root.y + root.size) return null;
    let cell = root;
    while (cell.kids) {
      const h = cell.size / 2;
      cell = cell.kids[(x >= cell.x + h ? 1 : 0) + (y >= cell.y + h ? 2 : 0)];
    }
    return cell;
  };
  const leaves = (cell: Cell, out: Cell[] = []): Cell[] => {
    if (cell.kids) cell.kids.forEach((k) => leaves(k, out));
    else out.push(cell);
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
    for (const c of leaves(root)) {
      if (c.kids || c.size <= FINEST) continue;
      const tooFine = [0, 1, 2, 3].some((k) => [0.1, 0.9].some((t) => (across(c, k, t)?.size ?? c.size) < c.size / 2));
      if (tooFine) { split(c); changed = true; }
    }
  }

  const seen = new Map<number, number>();
  const position: number[] = [], normal: number[] = [], bare: number[] = [], road: number[] = [], index: number[] = [];
  const vertex = (x: number, y: number): number => {
    const key = Math.round((x - root.x) * 2) * 100003 + Math.round((y - root.y) * 2);
    const known = seen.get(key);
    if (known !== undefined) return known;
    const { s, n, dist } = ground.locate(x, y);
    const past = Math.max(pastEdge(path, n), dist - path.wide);
    const e = past > 100 ? 4 : 1;
    const lie = (deep: number) => {
      const h = ground.at(x, y, s, deep);
      const nx = (h - ground.at(x + e, y, s, deep)) / e, ny = (h - ground.at(x, y + e, s, deep)) / e, l = Math.hypot(nx, ny, 1);
      return { h, nx: nx / l, up: 1 / l, nz: -ny / l };
    };
    const id = position.length / 3, snowy = lie(1), down = sink(past, widthAt(path, width, s, n));
    position.push(x, snowy.h - down, -y);
    normal.push(snowy.nx, snowy.up, snowy.nz);
    bare.push(0, 0, 0, 0);
    if (past > -1 && past < 7) {
      const under = lie(0);
      bareAt(bare, id * 4, snowy.h, under.h - down, under.nx, under.nz);
    }
    // Past the strip only "how far from the road" matters, and it must not flip sides between corners.
    road.push(s, path.wide + Math.max(past, 2), 0);
    seen.set(key, id);
    return id;
  };
  for (const c of leaves(root)) {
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

  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('bare', new BufferAttribute(new Float32Array(bare), 4));
  g.setAttribute('road', new BufferAttribute(new Float32Array(road), 3));
  g.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  return g;
}
