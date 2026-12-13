/** Writes parts as one small gzipped file. ../unpack.ts reads it back and describes the layout. */
import { gzipSync } from 'node:zlib';
import { AO_STEPS, NORMAL_STEPS, PLACE_STEPS, type Entry } from '../unpack';
import type { Part } from './part';

/** Low bytes first, then high bytes: each half squeezes better by itself. */
function split(values: number[]) {
  const out = new Uint8Array(values.length * 2);
  values.forEach((v, i) => {
    out[i] = v & 255;
    out[values.length + i] = v >> 8;
  });
  return out;
}
/** Each value as the step from the one before, folded so small steps either way are small numbers. */
const steps = (values: number[], stride: number) => values.map((v, i) => {
  const d = v - (i >= stride ? values[i - stride] : 0);
  return d < 0 ? -d * 2 - 1 : d * 2;
});
/** Values that come in groups of `stride` as one run per place in the group. */
const lanes = (values: number[], stride: number) => Array.from({ length: stride }, (_, c) => values.filter((_v, i) => i % stride === c)).flat();

/** A direction as two numbers: the ball flattened onto a square. */
function fold(x: number, y: number, z: number) {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / s, v = y / s;
  if (z < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
  return [u, v].map((w) => Math.round((w * 0.5 + 0.5) * NORMAL_STEPS));
}

export interface Item { name: string; half: boolean; part: Part }

export function pack(items: Item[]) {
  const head: Entry[] = [], data: Uint8Array[] = [];
  for (const { name, half, part: p } of items) {
    const range = [0, 1, 2].map((c) => {
      let low = Infinity, high = -Infinity;
      for (let i = c; i < p.pos.length; i += 3) {
        low = Math.min(low, p.pos[i]);
        high = Math.max(high, p.pos[i]);
      }
      return [low, high];
    });
    const size = Math.max(...range.map(([a, b]) => b - a)) || 1;
    const pos = p.pos.map((v, i) => Math.round(((v - range[i % 3][0]) / size) * PLACE_STEPS)), nor: number[] = [];
    for (let i = 0; i < p.count; i++) nor.push(...fold(p.nor[i * 3], p.nor[i * 3 + 1], p.nor[i * 3 + 2]));
    let top = 0;
    const index = p.tri.map((i) => {
      const back = top - i;
      if (i === top) top++;
      return back;
    });
    head.push({ name, half, points: p.count, corners: p.tri.length, low: range.map(([a]) => +a.toFixed(5)), size: +size.toFixed(6) });
    data.push(
      split(lanes(steps(pos, 3), 3)), split(lanes(steps(nor, 2), 2)),
      Uint8Array.from(steps(p.ao.map((v) => Math.round(Math.min(1, Math.max(0, v)) * AO_STEPS)), 1)), Uint8Array.from(p.kind), split(index),
    );
  }
  const text = new TextEncoder().encode(JSON.stringify(head));
  return gzipSync(Buffer.concat([new Uint8Array(new Uint32Array([text.length]).buffer), text, ...data]), { level: 9 });
}
