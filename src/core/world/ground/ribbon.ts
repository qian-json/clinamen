import { BufferAttribute, BufferGeometry, DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';
import { overdue, type Work } from '../pieces';
import { smoothstep } from '../random';
import type { Ground } from './heights';
import { acrossRoad, asUsual, edgeAt, locate, pastEdge, roadHeight, type Path, type Spot } from './path';

/** Sideways rows of the strip, in metres past the paved edge. Tight where the bank curls up. */
const ROWS = [0, 0.18, 0.4, 0.65, 0.9, 1.15, 1.4, 1.7, 2.1, 2.6, 3.2, 4, 5.2, 7, 9.5, 12.5, 16];
const KEEP = 4;
export const REACH = ROWS[ROWS.length - 1];
/** How far the outermost points go under the terrain, so the two never leave a gap. */
const TUCK = 0.5;

/**
 * How far the strip may spread to each side before another part of the road is closer. Keeps
 * hairpins and roads that pass near themselves from overlapping.
 */
export function* freeWidth(path: Path): Work<{ left: Float32Array; right: Float32Array }> {
  const spot: Spot = { s: 0, n: 0, dist: 0 };
  const widths = { left: new Float32Array(path.count), right: new Float32Array(path.count) };
  for (const side of ['left', 'right'] as const) {
    const raw = new Float32Array(path.count);
    const sign = side === 'left' ? 1 : -1;
    for (let i = 0; i < path.count; i++) {
      if (overdue()) yield;
      const edge = sign * edgeAt(path, path.first + i, sign), tight = path.kappa[i] * sign > 0 ? 0.72 / (path.kappa[i] * sign) - edge : Infinity;
      let w = Math.max(1.5, Math.min(REACH, tight));
      for (; w > 1.5; w -= 2.5) {
        const n = edge + w;
        const x = path.x[i] - Math.sin(path.psi[i]) * n * sign;
        const y = path.y[i] + Math.cos(path.psi[i]) * n * sign;
        if (locate(path, x, y, spot).dist >= n - 0.4) break;
      }
      raw[i] = Math.max(1.5, w);
    }
    yield;
    // Narrow early and gradually rather than in steps.
    const out = widths[side];
    for (let i = 0; i < path.count; i++) {
      if (i % 64 === 0 && overdue()) yield;
      let low = Infinity;
      for (let j = Math.max(0, i - 24); j <= Math.min(path.count - 1, i + 24); j++) low = Math.min(low, raw[j] + Math.max(0, Math.abs(i - j) - 6) * 0.9);
      out[i] = low;
    }
  }
  return widths;
}

/** Points across the road between its edges. */
const INNER = 4;
export const COLUMNS = ROWS.length * 2 + INNER;

/** The map goes on into the field with these rows, in metres past the edge, so grass can stand there too. */
const FIELD = [21, 27, 35, 46];
const MAP_ROWS = [...ROWS, ...FIELD];
export const MAP_COLUMNS = COLUMNS + FIELD.length * 2;
/** The field is measured every so many metres along the road, and drawn straight in between. */
const APART = 4;
/** Sideways distance that means: nothing grows here. */
export const NOWHERE = 1e4;
/** The map has no room for another number, so how much of a town it is rides along with the sideways distance, in eighths. */
export const TOWN_STEP = 256;
const townCode = (town: number) => Math.round(town * 8) * TOWN_STEP;

/** Which column of the map lies this many metres past the edge, between two columns as a fraction. */
export function columnAt(past: number, side: number): number {
  let i = 0;
  while (i < MAP_ROWS.length - 2 && MAP_ROWS[i + 1] < past) i++;
  const row = i + Math.min(1, (past - MAP_ROWS[i]) / (MAP_ROWS[i + 1] - MAP_ROWS[i]));
  return side < 0 ? MAP_ROWS.length - 1 - row : MAP_ROWS.length + INNER + row;
}

/**
 * The land beside the road without its snow, as a picture: x, height and z of every point, and metres left of the
 * lane's middle. Grass and splashes look up where they stand in it, so thousands of them cost the processor nothing.
 */
export function* stripMap(strip: BufferGeometry, ground: Ground): Work<DataTexture> {
  const position = strip.getAttribute('position').array, bare = strip.getAttribute('bare').array, road = strip.getAttribute('road').array;
  const { path } = ground, data = new Float32Array(path.count * MAP_COLUMNS * 4);
  for (let i = 0; i < path.count; i++) for (let k = 0; k < COLUMNS; k++) {
    if (!k && i % 64 === 0 && overdue()) yield;
    const from = i * COLUMNS + k, to = (i * MAP_COLUMNS + FIELD.length + k) * 4;
    data[to] = position[from * 3];
    // The outermost points are tucked under the field. Here they lie on it.
    data[to + 1] = (bare[from * 4] ? bare[from * 4 + 1] : position[from * 3 + 1]) + (k === 0 || k === COLUMNS - 1 ? TUCK : 0);
    data[to + 2] = position[from * 3 + 2];
    data[to + 3] = road[from * 3 + 1] + townCode(road[from * 3 + 2] % 2);
  }
  const at = new Float64Array(3), before = new Float64Array(3);
  for (const side of [-1, 1]) for (const [f, past] of FIELD.entries()) {
    yield;
    let open = true;
    const column = side < 0 ? FIELD.length - 1 - f : FIELD.length + COLUMNS + f, told = side < 0 ? path.right - past : path.left + past;
    for (let i = 0; i < path.count; i += APART) {
      if (overdue()) yield;
      const n = edgeAt(path, path.first + i, side) + side * past;
      const x = path.x[i] - Math.sin(path.psi[i]) * n, y = path.y[i] + Math.cos(path.psi[i]) * n;
      // Where another stretch of road is closer, this spot isn't ours to plant.
      const free = ground.locate(x, y).dist > Math.abs(n) - 1;
      at.set([x, free ? ground.at(x, y, path.first + i, 0) : 0, -y]);
      for (let j = i ? 1 : APART; j <= APART; j++) {
        const to = ((i - APART + j) * MAP_COLUMNS + column) * 4;
        for (let c = 0; c < 3; c++) data[to + c] = before[c] + (at[c] - before[c]) * (j / APART);
        data[to + 3] = free && open ? told + townCode(ground.town(path.first + i, side)) : NOWHERE;
      }
      open = free;
      before.set(at);
    }
    // The last rows past the final measurement.
    for (let i = path.count - ((path.count - 1) % APART); i < path.count; i++) data[(i * MAP_COLUMNS + column) * 4 + 3] = NOWHERE;
  }
  const map = new DataTexture(data, MAP_COLUMNS, path.count, RGBAFormat, FloatType);
  map.minFilter = map.magFilter = NearestFilter;
  map.needsUpdate = true;
  return map;
}

/**
 * What a corner needs to know about the ground under the snow: 1 where it's any lower, its height, and which way it
 * faces (x and z). All zeros means it's the same.
 */
export function bareAt(out: Float32Array | number[], at: number, deep: number, bare: number, nx: number, nz: number) {
  out[at] = deep - bare > 0.001 ? 1 : 0;
  out[at + 1] = out[at] && bare;
  out[at + 2] = out[at] && nx;
  out[at + 3] = out[at] && nz;
}

/** Sideways distances from the lane's middle beyond which another stretch of road is nearer, for each side. Only looked for where the strip has no room. */
interface Halfway { left: Float32Array; right: Float32Array }

/**
 * Real hairpins can lie closer together than our road is wide. There each stretch ends halfway to the other one, with a
 * wall between them when one is higher.
 */
function* halfway(ground: Ground, width: { left: Float32Array; right: Float32Array }): Work<Halfway> {
  const { path } = ground, out = { left: new Float32Array(path.count).fill(Infinity), right: new Float32Array(path.count).fill(Infinity) };
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1, raw = out[side].slice();
    for (let i = 0; i < path.count; i++) {
      if (width[side][i] > 3) continue;
      if (overdue()) yield;
      const edge = sign * edgeAt(path, path.first + i, sign);
      for (let n = 1.5; n < edge + 1.6; n += 0.2) {
        const x = path.x[i] - Math.sin(path.psi[i]) * n * sign, y = path.y[i] + Math.cos(path.psi[i]) * n * sign, near = ground.locate(x, y);
        // Closer to the middle of another stretch, counted from its edges.
        if (Math.abs(near.s - path.first - i) > 12 && pastEdge(path, near.s, near.n) < n - edge - 0.05) {
          raw[i] = n - 0.1;
          break;
        }
      }
    }
    // The narrowest place nearby counts, so the edge runs smoothly.
    for (let i = 0; i < path.count; i++) {
      if (i % 256 === 0 && overdue()) yield;
      for (let j = Math.max(0, i - 6); j <= Math.min(path.count - 1, i + 6); j++) out[side][i] = Math.min(out[side][i], raw[j] + Math.abs(i - j) * 0.15);
    }
  }
  return out;
}

/** The road, its banks and the first metres of field as one smooth strip. */
export function* makeRibbon(ground: Ground, width: { left: Float32Array; right: Float32Array }): Work<BufferGeometry> {
  const { path } = ground;
  const columns = COLUMNS;
  const total = path.count * columns;
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const bare = new Float32Array(total * 4);
  const road = new Float32Array(total * 3), mirrored = path.leftHand ? 2 : 0;
  const ends = ground.real || path.wider ? yield* halfway(ground, width) : null;

  let surface: number[] = [], edges = [0, 0];
  const offset = (c: number, i: number) => {
    if (c >= ROWS.length && c < ROWS.length + INNER) return surface[c - ROWS.length];
    const right = c < ROWS.length;
    const row = ROWS[right ? ROWS.length - 1 - c : c - ROWS.length - INNER];
    const free = (right ? width.right : width.left)[i];
    const past = row <= KEEP ? Math.min(row, free) : KEEP + ((row - KEEP) * Math.max(0, free - KEEP)) / (REACH - KEEP);
    return right ? edges[0] - past : edges[1] + past;
  };

  for (let i = 0; i < path.count; i++) {
    if (overdue()) yield;
    const c = Math.cos(path.psi[i]), q = Math.sin(path.psi[i]), s = path.first + i;
    surface = acrossRoad(path, s);
    edges = [edgeAt(path, s, -1), edgeAt(path, s, 1)];
    const height = (along: number, n: number, deep: number) => {
      const x = path.x[i] + c * along - q * n, y = path.y[i] + q * along + c * n;
      return ground.on(s + along, n, x, y, deep);
    };
    /** Height, and the x and z of the way it faces. */
    const lie = (n: number, deep: number) => {
      const e = 0.12;
      const along = (height(e, n, deep) - height(-e, n, deep)) / (2 * e);
      const across = (height(0, n + e, deep) - height(0, n - e, deep)) / (2 * e);
      const nx = -along * c + across * q, ny = -along * q - across * c, l = Math.hypot(nx, ny, 1);
      return { h: height(0, n, deep), nx: nx / l, up: 1 / l, nz: -ny / l };
    };
    for (let k = 0; k < columns; k++) {
      let n = offset(k, i);
      const v = i * columns + k, last = ends ? Math.min(ends.left[i], Math.max(-ends.right[i], n)) : n;
      if (last !== n) {
        // This stretch ends here. What's left of the strip is the wall down to the other one.
        const side = Math.sign(n), wall = Math.abs(offset(k - side, i)) >= Math.abs(last), outer = k === 0 || k === columns - 1;
        n = last;
        const x = path.x[i] - q * n, y = path.y[i] + c * n, own = roadHeight(path, s);
        // Down to the lowest ground right behind it. Exactly where that begins depends on the other stretch.
        const beyond = [0.35, 0.9, 1.6, 2.4].map((more) => ground.at(path.x[i] - q * (n + side * more), path.y[i] + c * (n + side * more)));
        const foot = outer ? Math.min(own, ...beyond) - 0.15 : own;
        position.set([x, foot, -y], v * 3);
        normal.set(wall ? [-q * side, 0, -c * side] : [0, 1, 0], v * 3);
        // Far enough from the road to be rock and not asphalt.
        road.set([s, wall ? (side < 0 ? path.right - 6 : path.left + 6) : asUsual(path, s, n), mirrored], v * 3);
        continue;
      }
      const past = n < 0 ? edges[0] - n : n - edges[1];
      const snowy = lie(n, 1);
      const tuck = k === 0 || k === columns - 1 ? TUCK : 0;
      position.set([path.x[i] - q * n, snowy.h - tuck, -(path.y[i] + c * n)], v * 3);
      normal.set([snowy.nx, snowy.up, snowy.nz], v * 3);
      if (past > 0 && past < 6) {
        const under = lie(n, 0);
        bareAt(bare, v * 4, snowy.h, under.h - tuck, under.nx, under.nz);
      }
      road.set([s, asUsual(path, s, n), mirrored + ground.town(s, n)], v * 3);
    }
  }

  const index: number[] = [];
  for (let i = 0; i < path.count - 1;) {
    // Nobody drives past the ends of the real road, so there it's drawn in longer pieces.
    const s = path.first + i, next = Math.min(path.count - 1, i + (s > -20 && s < path.length + 20 ? 1 : 3));
    for (let k = 0; k < columns - 1; k++) {
      const a = i * columns + k, b = next * columns + k;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
    i = next;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3));
  g.setAttribute('bare', new BufferAttribute(bare, 4));
  g.setAttribute('road', new BufferAttribute(road, 3));
  g.setIndex(new BufferAttribute(new Uint32Array(index), 1));
  return g;
}

/** Room the strip has at one place, used to hide the terrain underneath it. */
export function widthAt(path: Path, width: { left: Float32Array; right: Float32Array }, s: number, n: number): number {
  const i = Math.min(path.count - 1, Math.max(0, Math.round(s - path.first)));
  return (n < 0 ? width.right : width.left)[i];
}

/**
 * How far the terrain sinks under the strip. Nothing at the strip's edge, well out of sight below the road. Where the strip
 * has little room, because the road comes back past itself, it still goes under the road itself, or grass would lie across it.
 */
export function sink(past: number, room: number, real = false): number {
  if (!real) return Math.max(2.6 * (1 - smoothstep(room - 5.6, room - 5.2, past)), 0.7 * (1 - smoothstep(-0.5, 2.5, past)));
  // Real land has hollows that a cell runs straight across, so it stays a little lower all the way to the strip's edge.
  const under = 0.3 * (1 - smoothstep(room - 0.9, room, past));
  if (room >= TIGHT) return Math.max(under, 2.6 * (1 - smoothstep(room - 5.6, room - 5.2, past)), 0.7 * (1 - smoothstep(-0.5, 2.5, past)));
  // Where a wall ends the strip it's hidden right up to that wall, and otherwise it has to be back up before the edge.
  const early = smoothstep(2.4, 3.4, room);
  return Math.max(under, 7 * (1 - smoothstep(room - 1.05 - early * 1.15, room - 0.2 - early, past)));
}
/** With less room than this the fields come right up to the road, and on real land they need small cells there to stay clear of it. */
export const TIGHT = 5.7;
