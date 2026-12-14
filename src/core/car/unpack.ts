/**
 * Turns the bytes of a shape file into three.js geometry. After gzip the layout is: the length of
 * the header, the header as JSON (a list of `Entry`), then for each entry its places, directions,
 * shades, surface kinds and triangles. The file has z up and y to the left; three.js wants y up.
 */
import { BufferAttribute, BufferGeometry } from 'three';
import { LAMPS } from './swatches';

export interface Entry {
  /** Entries with the same name end up in one geometry. */
  name: string;
  /** Only the left side is stored. The right side is its mirror image. */
  half: boolean;
  points: number;
  corners: number;
  low: number[];
  size: number;
}
export type Shapes = Record<string, BufferGeometry>;

/** How finely places, directions and shades are stored. */
export const PLACE_STEPS = 32767, NORMAL_STEPS = 2047, AO_STEPS = 63;
/** Milliseconds of work before letting the page draw. */
const SLICE = 6;
/** Surface kinds are looked up in a texture this many pixels wide. */
export const KINDS = 32;

interface Piece { pos: Float32Array; nor: Float32Array; uv: Float32Array; ao: Uint8Array; index: Uint32Array }

export async function unpack(file: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<Shapes> {
  const bytes = new Uint8Array(await new Response(file.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const length = new DataView(bytes.buffer).getUint32(0, true), entries = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as Entry[];
  const read = reader(bytes, 4 + length), pieces = new Map<string, Piece[]>();
  let since = performance.now();
  for (const entry of entries) {
    // A piece at a time, so the page keeps moving meanwhile.
    if (performance.now() - since > SLICE) {
      await new Promise((go) => setTimeout(go));
      since = performance.now();
    }
    const piece = readPiece(read, entry), list = pieces.get(entry.name) ?? [];
    list.push(piece);
    if (entry.half) list.push(mirrored(piece, entry.name === 'lamps'));
    pieces.set(entry.name, list);
  }
  return Object.fromEntries([...pieces].map(([name, list]) => [name, join(list)]));
}

type Reader = ReturnType<typeof reader>;
function reader(bytes: Uint8Array, at: number) {
  const take = (n: number) => bytes.subarray(at, (at += n));
  const wide = (n: number) => {
    const low = take(n), high = take(n);
    return Uint16Array.from(low, (v, i) => v | (high[i] << 8));
  };
  const unfold = (v: number) => (v & 1 ? -(v + 1) / 2 : v / 2);
  /** `stride` runs of steps, back to groups of `stride` values. */
  const sums = (n: number, stride: number) => {
    const v = wide(n * stride), out = new Int32Array(n * stride);
    for (let c = 0; c < stride; c++) for (let i = 0, sum = 0; i < n; i++) out[i * stride + c] = sum += unfold(v[c * n + i]);
    return out;
  };
  const shades = (n: number) => {
    let sum = 0;
    return Uint8Array.from(take(n), (v) => Math.round(((sum += unfold(v)) / AO_STEPS) * 255));
  };
  return { take, wide, sums, shades };
}

function readPiece(read: Reader, { points, corners, low, size }: Entry): Piece {
  const p = read.sums(points, 3), q = read.sums(points, 2), ao = read.shades(points), kind = read.take(points), back = read.wide(corners);
  const pos = new Float32Array(points * 3), nor = new Float32Array(points * 3), uv = new Float32Array(points * 2);
  for (let i = 0; i < points; i++) {
    const j = i * 3, at = (c: number) => low[c] + (p[j + c] / PLACE_STEPS) * size;
    pos.set([at(0), at(2), -at(1)], j);
    let u = (q[i * 2] / NORMAL_STEPS) * 2 - 1, v = (q[i * 2 + 1] / NORMAL_STEPS) * 2 - 1;
    const w = 1 - Math.abs(u) - Math.abs(v);
    if (w < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
    const l = Math.hypot(u, v, w);
    nor.set([u / l, w / l, -v / l], j);
    uv.set([(kind[i] + 0.5) / KINDS, 0.5], i * 2);
  }
  let top = 0;
  const index = Uint32Array.from(back, (d) => (d === 0 ? top++ : top - d));
  return { pos, nor, uv, ao, index };
}

/** The other side of the car. Its turn signal is the other one. */
function mirrored({ pos, nor, uv, ao, index }: Piece, lamps: boolean): Piece {
  const flip = (v: Float32Array) => v.map((n, i) => (i % 3 === 2 ? -n : n));
  const left = (LAMPS.indexOf('left') + 0.5) / KINDS, right = (LAMPS.indexOf('right') + 0.5) / KINDS;
  const turn = new Uint32Array(index.length);
  for (let t = 0; t < index.length; t += 3) turn.set([index[t], index[t + 2], index[t + 1]], t);
  return { pos: flip(pos), nor: flip(nor), uv: lamps ? uv.map((u) => (Math.abs(u - left) < 1e-6 ? right : u)) : uv, ao, index: turn };
}

function join(pieces: Piece[]) {
  const points = pieces.reduce((n, p) => n + p.ao.length, 0), corners = pieces.reduce((n, p) => n + p.index.length, 0);
  const pos = new Float32Array(points * 3), nor = new Float32Array(points * 3), uv = new Float32Array(points * 2), ao = new Uint8Array(points);
  const index = points > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  let base = 0, at = 0;
  for (const p of pieces) {
    pos.set(p.pos, base * 3);
    nor.set(p.nor, base * 3);
    uv.set(p.uv, base * 2);
    ao.set(p.ao, base);
    for (const i of p.index) index[at++] = base + i;
    base += p.ao.length;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setAttribute('ao', new BufferAttribute(ao, 1, true));
  g.setIndex(new BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}
