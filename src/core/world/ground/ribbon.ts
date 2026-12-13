import { BufferAttribute, BufferGeometry } from 'three';
import { smoothstep } from '../random';
import type { Ground } from './heights';
import { locate, type Path, type Spot } from './path';

/** Sideways rows of the strip, in metres past the paved edge. Tight where the bank curls up. */
const ROWS = [0, 0.18, 0.4, 0.65, 0.9, 1.15, 1.4, 1.7, 2.1, 2.6, 3.2, 4, 5.2, 7, 9.5, 12.5, 16];
const KEEP = 4;
export const REACH = ROWS[ROWS.length - 1];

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

/** The road, its banks and the first metres of field as one smooth strip. */
export function makeRibbon(ground: Ground, width: { left: Float32Array; right: Float32Array }): BufferGeometry {
  const { path } = ground;
  const inner = 4;
  const columns = ROWS.length * 2 + inner;
  const total = path.count * columns;
  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const road = new Float32Array(total * 2);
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
    const height = (along: number, n: number) => {
      const x = path.x[i] + c * along - q * n, y = path.y[i] + q * along + c * n;
      return ground.on(s + along, n, x, y);
    };
    for (let k = 0; k < columns; k++) {
      const n = offset(k, i), v = i * columns + k;
      const h = height(0, n);
      // The last row tucks under the terrain so the two never leave a gap.
      const tuck = k === 0 || k === columns - 1 ? 0.5 : 0;
      position.set([path.x[i] - q * n, h - tuck, -(path.y[i] + c * n)], v * 3);
      const e = 0.12;
      const along = (height(e, n) - height(-e, n)) / (2 * e);
      const across = (height(0, n + e) - height(0, n - e)) / (2 * e);
      const nx = -along * c + across * q, ny = -along * q - across * c;
      const l = Math.hypot(nx, ny, 1);
      normal.set([nx / l, 1 / l, -ny / l], v * 3);
      road.set([s, n], v * 2);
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
  g.setAttribute('road', new BufferAttribute(road, 2));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

/** Room the strip has at one place, used to hide the terrain underneath it. */
export function widthAt(path: Path, width: { left: Float32Array; right: Float32Array }, s: number, n: number): number {
  const i = Math.min(path.count - 1, Math.max(0, Math.round(s - path.first)));
  return (n < 0 ? width.right : width.left)[i];
}

/** How far the terrain sinks under the strip. Nothing at the strip's edge, well out of sight below the road. */
export const sink = (past: number, room: number) => 2.6 * (1 - smoothstep(room - 5.6, room - 5.2, past));
