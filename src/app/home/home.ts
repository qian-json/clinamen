/**
 * The place the map opens on: Loveland Pass in Colorado. It comes with the page, so the first view asks nobody else for
 * anything. US 6 over the pass is in the code. The land around it is two files that load beside it.
 */
import { pacer } from '../../core/pace';
import { TILE_UNITS, type Point } from '../../core/road/geo';
import { ROAD_KINDS, type MapTile, type RoadKind } from '../../core/road/tiles';
import { pixels, SIDE } from '../map/heights';
import { roadFromLine, type WholeRoad } from '../route/wholeRoad';
import heightPicture from './heights.webp';
import landFile from './land.json?url';
import road from './road.json';

interface StoredLand {
  zoom: number;
  squares: {
    column: number;
    row: number;
    roads: { k: string; n: string; r: string[]; l: number; p: number[] }[];
    water: number[][];
    woods: number[][];
    places: [string, number, number, number][];
  }[];
  heights: { step: number; size: number; base: string; low: number };
}

export interface HomeLand {
  squares: MapTile[];
  /** Metres above the sea for every square, by "zoom/column/row". */
  heights: Map<string, Float32Array>;
}

/** Both at once, because neither is any use alone. */
export async function homeLand(): Promise<HomeLand> {
  const [stored, picture] = await Promise.all([
    fetch(landFile).then((answer): Promise<StoredLand> => answer.json()),
    fetch(heightPicture).then((answer) => answer.blob()),
  ]);
  return { squares: unpackSquares(stored), heights: await unpackHeights(stored, picture) };
}

/** Steps the numbers were stored in, in map units. */
const ROAD_STEP = 8;
const AREA_STEP = 16;

/** Each pair was stored as the step from the one before. */
function unpack(steps: readonly number[], step: number, left: number, top: number): Int32Array {
  const out = new Int32Array(steps.length);
  let [x, y] = [0, 0];
  for (let i = 0; i < steps.length; i += 2) {
    x += steps[i];
    y += steps[i + 1];
    out[i] = left + x * step;
    out[i + 1] = top + y * step;
  }
  return out;
}

function unpackSquares({ zoom, squares }: StoredLand): MapTile[] {
  const size = TILE_UNITS * 2 ** (14 - zoom);
  return squares.map(({ column, row, roads, water, woods, places }) => {
    const [left, top] = [column * size, row * size];
    return {
      zoom, column, row, streams: [],
      roads: roads.map(({ k, n, r, l, p }) => ({
        points: unpack(p, ROAD_STEP, left, top), name: n, refs: r, link: l === 1, oneWay: 0, ring: false,
        kind: ROAD_KINDS.find((kind) => kind === k) ?? 'minor',
      })),
      water: [water.map((ring) => unpack(ring, AREA_STEP, left, top))],
      woods: [woods.map((ring) => unpack(ring, AREA_STEP, left, top))],
      places: places.map(([name, rank, x, y]) => ({ name, rank, x: left + x, y: top + y })),
    };
  });
}

async function unpackHeights(stored: StoredLand, file: Blob): Promise<Map<string, Float32Array>> {
  const { size, base, step, low } = stored.heights;
  const across = size * 16;
  const picture = await pixels(file, across);
  const coarse = Uint16Array.from(atob(base).match(/[^]{2}/g)!, (pair) => pair.charCodeAt(0) + pair.charCodeAt(1) * 256);
  // A coarse grid holds the shape of the land and the picture holds what it left out.
  const first = new Int32Array(across);
  const part = new Float32Array(across);
  for (let i = 0; i < across; i++) {
    const at = (i + 0.5) / 16 - 0.5;
    first[i] = Math.max(0, Math.min(size - 2, Math.floor(at)));
    part[i] = Math.max(0, Math.min(1, at - first[i]));
  }
  const { column: left, row: top } = stored.squares[0];
  const squares = new Map<string, Float32Array>(), pace = pacer();
  for (const { column, row } of stored.squares) {
    await pace();
    const out = new Float32Array(SIDE * SIDE);
    for (let j = 0; j < SIDE; j++) {
      const y = (row - top) * SIDE + j;
      const [upper, fy] = [first[y] * size, part[y]];
      for (let i = 0; i < SIDE; i++) {
        const x = (column - left) * SIDE + i;
        const [k, fx] = [upper + first[x], part[x]];
        const a = coarse[k] + (coarse[k + 1] - coarse[k]) * fx;
        const b = coarse[k + size] + (coarse[k + size + 1] - coarse[k + size]) * fx;
        out[j * SIDE + i] = low + a + (b - a) * fy + (picture[(y * across + x) * 4] - 128) * step;
      }
    }
    squares.set(`${stored.zoom}/${column}/${row}`, out);
  }
  return squares;
}

/** US 6 from one side of the pass to the other. */
export function homeRoad(): WholeRoad {
  const { name, place, ref, kind, at, path } = road;
  const points: Point[] = [];
  let [x, y] = [0, 0];
  for (let i = 0; i < path.length; i += 2) points.push({ x: (x += path[i]) / 10, y: (y += path[i + 1]) / 10 });
  return roadFromLine(points, { name, place, ref, at, kind: kind as RoadKind });
}
