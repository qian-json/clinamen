/**
 * Makes grid.ts from the Köppen-Geiger climate map of Beck et al. (2023). Only needed when that map or the kinds below
 * change: `npx vite-node src/core/world/climate/make.ts` from the project root. It reads the 20 KB it needs out of the
 * middle of a 130 MB archive and keeps nothing else.
 */
import { writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { KINDS, type Kind } from './index';

const ARCHIVE = 'https://ndownloader.figshare.com/files/61012822', MAP = '1991_2020/koppen_geiger_0p5.tif';
/** The map's own numbers, 1 to 30, in the order of its legend: Af Am Aw, BWh BWk BSh BSk, Csa Csb Csc, Cwa Cwb Cwc, Cfa Cfb Cfc, Dsa to Dsd, Dwa to Dwd, Dfa to Dfd, ET EF. */
const CLASSES: Kind[] = [
  'jungle', 'jungle', 'savannah', 'hotDesert', 'coldDesert', 'hotSteppe', 'coldSteppe', 'olive', 'westCoast', 'westCoast', 'warm', 'mild', 'mild',
  'warm', 'mild', 'boreal', 'dryForest', 'dryForest', 'dryForest', 'boreal', 'plains', 'mixed', 'boreal', 'boreal', 'plains', 'mixed', 'boreal', 'boreal', 'bare', 'bare',
];

async function part(url: string, from: number, to: number): Promise<{ bytes: Buffer; all: number }> {
  const answer = await fetch(url, { headers: { Range: `bytes=${from}-${to}` } });
  if (answer.status !== 206) throw new Error(`Expected a part of the file, got ${answer.status}`);
  return { bytes: Buffer.from(await answer.arrayBuffer()), all: Number(answer.headers.get('content-range')!.split('/')[1]) };
}

/** One file out of a zip on the web, by way of the list at the zip's end. */
async function fileInZip(url: string, name: string): Promise<Buffer> {
  const { all } = await part(url, 0, 0), { bytes: end } = await part(url, all - 66_000, all - 1);
  const mark = end.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const size = end.readUInt32LE(mark + 12), at = end.readUInt32LE(mark + 16), { bytes: list } = await part(url, at, at + size - 1);
  for (let i = 0; i < list.length;) {
    const [packed, named, extra, note, start] = [list.readUInt32LE(i + 20), list.readUInt16LE(i + 28), list.readUInt16LE(i + 30), list.readUInt16LE(i + 32), list.readUInt32LE(i + 42)];
    if (list.toString('utf8', i + 46, i + 46 + named) === name) {
      const { bytes: head } = await part(url, start, start + 29), from = start + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      const { bytes } = await part(url, from, from + packed - 1);
      return head.readUInt16LE(8) ? inflateRawSync(bytes) : bytes;
    }
    i += 46 + named + extra + note;
  }
  throw new Error(`${name} isn't in there`);
}

/** The squeezing TIFF calls LZW: codes of 9 to 12 bits, each standing for a run seen before. */
function unsqueeze(data: Buffer): number[] {
  const out: number[] = [];
  let table: number[][] = [], bits = 0, held = 0, wide = 9, last: number[] | null = null;
  const clear = () => {
    table = Array.from({ length: 258 }, (_, i) => [i]);
    [wide, last] = [9, null];
  };
  clear();
  for (const byte of data) {
    held = ((held << 8) | byte) & 0xffffff;
    bits += 8;
    if (bits < wide) continue;
    const code = (held >> (bits -= wide)) & ((1 << wide) - 1);
    if (code === 257) break;
    if (code === 256) { clear(); continue; }
    const run: number[] = table[code] ?? [...last!, last![0]];
    for (const value of run) out.push(value);
    if (last) table.push([...last, run[0]]);
    last = run;
    wide = Math.min(12, 32 - Math.clz32(table.length + 1));
  }
  return out;
}

/** A TIFF of one byte per spot, in tiles. */
function readMap(tiff: Buffer): { wide: number; tall: number; at(x: number, y: number): number } {
  const first = tiff.readUInt32LE(4), tags = new Map<number, number[]>();
  for (let i = 0, n = tiff.readUInt16LE(first); i < n; i++) {
    const o = first + 2 + i * 12, type = tiff.readUInt16LE(o + 2), count = tiff.readUInt32LE(o + 4), size = type === 3 ? 2 : 4;
    if (type !== 3 && type !== 4) continue;
    const from = size * count > 4 ? tiff.readUInt32LE(o + 8) : o + 8;
    tags.set(tiff.readUInt16LE(o), Array.from({ length: count }, (_, k) => (type === 3 ? tiff.readUInt16LE(from + k * 2) : tiff.readUInt32LE(from + k * 4))));
  }
  const [[wide], [tall], [side], starts, sizes] = [256, 257, 322, 324, 325].map((tag) => tags.get(tag)!), across = Math.ceil(wide / side);
  const tiles = starts.map((from, i) => unsqueeze(tiff.subarray(from, from + sizes[i])));
  return { wide, tall, at: (x, y) => tiles[Math.floor(y / side) * across + Math.floor(x / side)][(y % side) * side + (x % side)] };
}

const map = readMap(await fileInZip(ARCHIVE, MAP)), names = Object.keys(KINDS) as Kind[];
const WIDE = 360, TALL = 130, NORTH = 74, EMPTY = -1;
/** The commonest kind of land in each degree, or EMPTY out at sea. */
let cells = Array.from({ length: WIDE * TALL }, (_, i) => {
  const [x, y] = [(i % WIDE) * 2, (90 - NORTH + Math.floor(i / WIDE)) * 2], votes = new Array<number>(names.length).fill(0);
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const value = map.at(x + dx, y + dy);
    if (value) votes[names.indexOf(CLASSES[value - 1])]++;
  }
  const most = Math.max(...votes);
  return most ? votes.indexOf(most) : EMPTY;
});
// The sea next to land takes after it, so a town on the coast isn't half at sea.
for (let round = 0; round < 2; round++) {
  cells = cells.map((kind, i) => {
    if (kind !== EMPTY) return kind;
    const [x, y] = [i % WIDE, Math.floor(i / WIDE)];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = cells[Math.min(TALL - 1, Math.max(0, y + dy)) * WIDE + ((x + dx + WIDE) % WIDE)];
      if (next !== EMPTY) return next;
    }
    return EMPTY;
  });
}
// A letter for the kind, and a number in front of it when it goes on for more than one degree. The open sea just carries on.
let text = '', run = 0, kind = 0;
const letter = (k: number) => String.fromCharCode(97 + k);
for (const next of [...cells, NaN]) {
  if (next === EMPTY || next === kind) run++;
  else {
    if (run) text += `${run > 1 ? run : ''}${letter(kind)}`;
    [kind, run] = [next, 1];
  }
}
writeFileSync(new URL('./grid.ts', import.meta.url), `/** Made by make.ts: what grows in each degree of the world, from ${NORTH} north. See CLIMATE_CREDIT in index.ts. */
export const [WIDE, TALL, NORTH] = [${WIDE}, ${TALL}, ${NORTH}];
export const GRID = '${text}';
`);
console.log(`${text.length} letters`);
