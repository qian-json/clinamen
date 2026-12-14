import { BufferAttribute, BufferGeometry, DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';
import { smoothstep } from '../random';
import type { Ground } from './heights';
import { locate, type Path, type Spot } from './path';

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
export function freeWidth(path: Path): { left: Float32Array; right: Float32Array } {
  const spot: Spot = { s: 0, n: 0, dist: 0 };
  const widths = { left: new Float32Array(path.count), right: new Float32Array(path.count) };
  for (const side of ['left', 'right'] as const) {
    const raw = new Float32Array(path.count);
    const sign = side === 'left' ? 1 : -1;
    const edge = side === 'left' ? path.left : -path.right;
    for (let i = 0; i < path.count; i++) {
      const tight = path.kappa[i] * sign > 0 ? 0.72 / (path.kappa[i] * sign) - edge : Infinity;
      let w = Math.max(1.5, Math.min(REACH, tight));
      for (; w > 1.5; w -= 2.5) {
        const n = edge + w;
        const x = path.x[i] - Math.sin(path.psi[i]) * n * sign;
        const y = path.y[i] + Math.cos(path.psi[i]) * n * sign;
        if (locate(path, x, y, spot).dist >= n - 0.4) break;
      }
      raw[i] = Math.max(1.5, w);
    }
    // Narrow early and gradually rather than in steps.
    const out = widths[side];
    for (let i = 0; i < path.count; i++) {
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
export function stripMap(strip: BufferGeometry, ground: Ground): DataTexture {
  const position = strip.getAttribute('position').array, bare = strip.getAttribute('bare').array, road = strip.getAttribute('road').array;
  const { path } = ground, data = new Float32Array(path.count * MAP_COLUMNS * 4);
  for (let i = 0; i < path.count; i++) for (let k = 0; k < COLUMNS; k++) {
    const from = i * COLUMNS + k, to = (i * MAP_COLUMNS + FIELD.length + k) * 4;
    data[to] = position[from * 3];
    // The outermost points are tucked under the field. Here they lie on it.
    data[to + 1] = (bare[from * 4] ? bare[from * 4 + 1] : position[from * 3 + 1]) + (k === 0 || k === COLUMNS - 1 ? TUCK : 0);
    data[to + 2] = position[from * 3 + 2];
    data[to + 3] = road[from * 3 + 1];
  }
  const at = new Float64Array(4), before = new Float64Array(4);
  for (const side of [-1, 1]) FIELD.forEach((past, f) => {
    const column = side < 0 ? FIELD.length - 1 - f : FIELD.length + COLUMNS + f, n = side < 0 ? path.right - past : path.left + past;
    for (let i = 0; i < path.count; i += APART) {
      const x = path.x[i] - Math.sin(path.psi[i]) * n, y = path.y[i] + Math.cos(path.psi[i]) * n;
      // Where another stretch of road is closer, this spot isn't ours to plant.
      const free = ground.locate(x, y).dist > Math.abs(n) - 1;
      at.set([x, free ? ground.at(x, y, path.first + i, 0) : 0, -y, free ? n : NOWHERE]);
      for (let j = i ? 1 : APART; j <= APART; j++) {
        for (let c = 0; c < 4; c++) data[((i - APART + j) * MAP_COLUMNS + column) * 4 + c] = before[c] + (at[c] - before[c]) * (j / APART);
      }
      before.set(at);
    }
    // The last rows past the final measurement.
    for (let i = path.count - ((path.count - 1) % APART); i < path.count; i++) data[(i * MAP_COLUMNS + column) * 4 + 3] = NOWHERE;
  });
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

/** The road, its banks and the first metres of field as one smooth strip. */
export function makeRibbon(ground: Ground, width: { left: Float32Array; right: Float32Array }): BufferGeometry {
  const { path } = ground;
  const inner = INNER, columns = COLUMNS;
  const total = path.count * columns;
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const bare = new Float32Array(total * 4);
  const road = new Float32Array(total * 3), mirrored = path.leftHand ? 1 : 0;
  const span = path.left - path.right;

  const offset = (c: number, i: number) => {
    if (c >= ROWS.length && c < ROWS.length + inner) return path.right + (span * (c - ROWS.length + 1)) / (inner + 1);
    const right = c < ROWS.length;
    const row = ROWS[right ? ROWS.length - 1 - c : c - ROWS.length - inner];
    const free = (right ? width.right : width.left)[i];
    const past = row <= KEEP ? Math.min(row, free) : KEEP + ((row - KEEP) * Math.max(0, free - KEEP)) / (REACH - KEEP);
    return right ? path.right - past : path.left + past;
  };

  for (let i = 0; i < path.count; i++) {
    const c = Math.cos(path.psi[i]), q = Math.sin(path.psi[i]), s = path.first + i;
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
      const n = offset(k, i), v = i * columns + k, past = n < 0 ? path.right - n : n - path.left;
      const snowy = lie(n, 1);
      const tuck = k === 0 || k === columns - 1 ? TUCK : 0;
      position.set([path.x[i] - q * n, snowy.h - tuck, -(path.y[i] + c * n)], v * 3);
      normal.set([snowy.nx, snowy.up, snowy.nz], v * 3);
      if (past > 0 && past < 6) {
        const under = lie(n, 0);
        bareAt(bare, v * 4, snowy.h, under.h - tuck, under.nx, under.nz);
      }
      road.set([s, n, mirrored], v * 3);
    }
  }

  const index = new Uint32Array((path.count - 1) * (columns - 1) * 6);
  let at = 0;
  for (let i = 0; i < path.count - 1; i++) {
    for (let k = 0; k < columns - 1; k++) {
      const a = i * columns + k, b = a + columns;
      index.set([a, b, a + 1, b, b + 1, a + 1], at);
      at += 6;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3));
  g.setAttribute('bare', new BufferAttribute(bare, 4));
  g.setAttribute('road', new BufferAttribute(road, 3));
  g.setIndex(new BufferAttribute(index, 1));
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
export const sink = (past: number, room: number) => Math.max(2.6 * (1 - smoothstep(room - 5.6, room - 5.2, past)), 0.7 * (1 - smoothstep(-0.5, 2.5, past)));
