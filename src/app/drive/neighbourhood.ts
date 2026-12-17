/**
 * What really stands around a curve: side streets, buildings and woods. It comes from the same map squares as the road,
 * and the road is drawn as it really is, so everything stands where it really stands.
 */
import type { RealCurve } from '../../core/road';
import { DEEP_ZOOM, flatGrid, TILE_UNITS, toLatLon, toUnits, type Point } from '../../core/road/geo';
import { nearestOf } from '../../core/nearest';
import { pacer } from '../../core/pace';
import { fetchBytes } from '../../core/road/net';
import { loadTile, type RoadKind, type RoadLine } from '../../core/road/tiles';
import { readTile } from '../../core/road/vectorTile';
import { project, type Road } from '../../core/sim';
import { paintedAreas } from '../map/painter';
import { isUnpaved } from '../route/unpaved';
import { pointOn } from './path';

export interface SideStreet {
  line: Point[];
  /** Metres from kerb to kerb. */
  width: number;
}

export interface Building {
  /** Its outline on the ground, counter-clockwise, in the simulation's metres. */
  corners: readonly Point[];
  /** Square metres. */
  area: number;
}

export interface Neighbourhood {
  streets: SideStreet[];
  buildings: Building[];
  /** How much of the land beside the road is woods, from 0 to 1. */
  woods: number;
  /** The same for one spot. Where the map doesn't say, it's a guess from the land around. */
  woodsAt(x: number, y: number): number;
}

/** How far from the road anything is worth drawing, in metres. */
const ASIDE = 230;
/** How far past the curve, and how far before the last bit of road we know. */
const [AFTER, BEFORE] = [260, 10];
/** A line this close to the middle of the road is the road itself, or the piece of a side street that lies on it. */
const ON_ROAD = 9;
const STEP = 6;
const WIDTHS: Record<RoadKind, number> = { motorway: 11, trunk: 9, primary: 9, secondary: 8, tertiary: 7.5, minor: 6.5, service: 4.5 };

/** How far along the road a spot is, and how far beside it. Null when it's too far off to matter. */
type Find = (p: Point) => { s: number; n: number } | null;

function finder(road: Road): Find {
  const last = (road.n - 1) * road.ds, far = ASIDE + 40;
  // Most of a map square is nowhere near the road, and that's quick to tell.
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < road.n; i += 4) [x0, y0, x1, y1] = [Math.min(x0, road.x[i]), Math.min(y0, road.y[i]), Math.max(x1, road.x[i]), Math.max(y1, road.y[i])];
  const nearest = nearestOf(road.x, road.y, road.n, 4);
  return (p) => {
    if (p.x < x0 - far || p.x > x1 + far || p.y < y0 - far || p.y > y1 + far) return null;
    const { i: near, d2: least } = nearest(p.x, p.y);
    if (least > far ** 2) return null;
    const { s, n } = project(road, p.x, p.y, near * road.ds);
    return s < -BEFORE || s > Math.min(last + 60, road.curve.end + AFTER) || Math.abs(n) > ASIDE ? null : { s, n };
  };
}

/** A line with a point at least every few metres, so none of it slips past the road unseen. */
function* fine(points: ArrayLike<number>, toScene: (x: number, y: number) => Point): Generator<Point> {
  let from = toScene(points[0], points[1]);
  yield from;
  for (let i = 2; i < points.length; i += 2) {
    const to = toScene(points[i], points[i + 1]);
    const parts = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / STEP));
    for (let k = 1; k <= parts; k++) yield { x: from.x + ((to.x - from.x) * k) / parts, y: from.y + ((to.y - from.y) * k) / parts };
    from = to;
  }
}

/**
 * The buildings of one square, and the land that's something other than woods, as rings in map units. The road module
 * leaves them out, so this reads the square again. The browser still has it.
 */
async function othersOf(column: number, row: number, signal: AbortSignal): Promise<{ buildings: Float64Array[]; open: Float64Array[][] }> {
  const bytes = await fetchBytes(`https://tiles.versatiles.org/tiles/osm-vector/${DEEP_ZOOM}/${column}/${row}`, { signal, tries: 1 });
  const { buildings, land } = readTile(bytes, ['buildings', 'land']);
  const place = (part: ArrayLike<number>, extent: number) => {
    const out = new Float64Array(part.length);
    for (let i = 0; i < part.length; i++) out[i] = (part[i] * TILE_UNITS) / extent + (i % 2 ? row : column) * TILE_UNITS;
    return out;
  };
  return {
    buildings: buildings?.features.flatMap(({ kind, parts }) => (kind === 3 && parts[0]?.length >= 8 ? [place(parts[0], buildings.extent)] : [])) ?? [],
    open: land?.features.flatMap(({ kind, tags, parts }) => (kind === 3 && tags.kind !== 'forest' ? [parts.map((part) => place(part, land.extent))] : [])) ?? [],
  };
}

const areaOf = (p: readonly Point[]) => p.reduce((sum, a, i) => {
  const b = p[(i + 1) % p.length];
  return sum + (a.x * b.y - b.x * a.y) / 2;
}, 0);

/** True when the map calls this road gravel or dirt. Without a word about it, or without the map, it's taken for paved. */
export async function unpavedAt(curve: RealCurve, real: Road): Promise<boolean> {
  if (!curve.at) return false;
  const middle = pointOn(real, (real.curve.start + real.curve.end) / 2), grid = flatGrid(curve.at);
  return isUnpaved(Array.from({ length: Math.ceil(real.n / 10) }, (_, i) => grid.toLatLon({ x: real.x[i * 10] - middle.x, y: real.y[i * 10] - middle.y })));
}

/** Everything around a curve, or null when the map can't be had. `real` is the curve's own road, without anything added in front. */
export async function fetchNeighbourhood(curve: RealCurve, real: Road, signal: AbortSignal): Promise<Neighbourhood | null> {
  if (!curve.at || navigator.onLine === false) return null;
  const middle = pointOn(real, (real.curve.start + real.curve.end) / 2);
  const grid = flatGrid(curve.at);
  const toScene = (x: number, y: number): Point => {
    const { x: east, y: north } = grid.toMetres(toLatLon({ x, y }));
    return { x: middle.x + east, y: middle.y + north };
  };
  const squares = new Map<string, readonly [number, number]>();
  for (let i = 0; i < real.n; i += 40) {
    const at = toUnits(grid.toLatLon({ x: real.x[i] - middle.x, y: real.y[i] - middle.y }));
    const square = [Math.floor(at.x / TILE_UNITS), Math.floor(at.y / TILE_UNITS)] as const;
    squares.set(square.join(), square);
  }
  try {
    const found = await Promise.all([...squares.values()].map(async ([column, row]) => {
      const [tile, others] = await Promise.all([loadTile(DEEP_ZOOM, column, row, signal), othersOf(column, row, signal).catch(() => ({ buildings: [], open: [] }))]);
      return { roads: tile.roads, woods: tile.woods, water: tile.water, ...others };
    }));
    const find = finder(real), pace = pacer();
    const streets = await streetsFrom(found.flatMap((one) => one.roads), curve.name, toScene, find, pace);
    const buildings = await buildingsFrom(found.flatMap((one) => one.buildings), toScene, find, pace);
    await pace();
    return { streets, buildings, ...(await woodsAround(found.flatMap((one) => one.woods), found.flatMap((one) => [...one.open, ...one.water]), real, toScene, pace)) };
  } catch {
    return null;
  }
}

async function streetsFrom(lines: readonly RoadLine[], own: string, toScene: (x: number, y: number) => Point, find: Find, pace: () => Promise<void> | void): Promise<SideStreet[]> {
  const moved = [];
  for (const line of lines) {
    await pace();
    const spots = [...fine(line.points, toScene)].map((p) => ({ p, at: find(p) }));
    const along = spots.filter(({ at }) => at && Math.abs(at.n) < ON_ROAD).length * STEP;
    moved.push({ line, spots, along, isOwn: along > 45 || line.name === own || line.refs.includes(own) });
  }
  // Streets that meet a motorway nearly always pass over or under it.
  const fast = moved.some(({ line, along, isOwn }) => isOwn && along > 45 && (line.kind === 'motorway' || line.kind === 'trunk'));
  const streets: SideStreet[] = [];
  for (const { line, spots, isOwn } of moved) {
    const least = fast ? 26 : isOwn ? ON_ROAD + 4 : 0;
    let piece: Point[] = [];
    const keep = () => {
      if (piece.length > 2) streets.push({ line: piece, width: WIDTHS[line.kind] });
      piece = [];
    };
    for (const { p, at } of spots) {
      if (!at || Math.abs(at.n) < least) keep();
      else piece.push(p);
    }
    keep();
  }
  return streets;
}

/** Metres of land to a pixel in the little map of the woods, and how far around the road it goes. */
const PIXEL = 6, AROUND = 640;
/** Beside the road, in metres: where the land is looked at to say how wooded it is. */
const LOOKS = [-110, -45, 45, 110];

/**
 * Where the woods are. They're drawn from above on a small canvas, because looking a pixel up is a lot quicker than asking
 * every outline about every tree. Much land isn't marked as anything on the map, and that doesn't make it open. There it
 * goes by what the land around it is, as far as that's marked.
 */
async function woodsAround(woods: readonly ArrayLike<number>[][], open: readonly ArrayLike<number>[][], road: Road, toScene: (x: number, y: number) => Point, pace: () => Promise<void> | void): Promise<Pick<Neighbourhood, 'woods' | 'woodsAt'>> {
  let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < road.n; i += 10) [left, right, low, high] = [Math.min(left, road.x[i]), Math.max(right, road.x[i]), Math.min(low, road.y[i]), Math.max(high, road.y[i])];
  [left, low] = [left - AROUND, low - AROUND];
  const [width, height] = [Math.ceil((right + AROUND - left) / PIXEL), Math.ceil((high + AROUND - low) / PIXEL)];
  // Where each wood lies in the little map, a wood at a time, because a big map has thousands of points.
  const placed = async (areas: readonly ArrayLike<number>[][]) => {
    const out: Float64Array[][] = [];
    for (const rings of areas) {
      await pace();
      out.push(rings.map((ring) => {
        const line = new Float64Array(ring.length);
        for (let i = 0; i < ring.length; i += 2) {
          const p = toScene(ring[i], ring[i + 1]);
          [line[i], line[i + 1]] = [(p.x - left) / PIXEL, (p.y - low) / PIXEL];
        }
        return line;
      }));
    }
    return out;
  };
  // Green says the map calls it something, and red that it calls it woods. Painted off the page: one big wood takes a while.
  const data = await paintedAreas({ width, height, layers: [{ colour: '#0f0', areas: await placed(open) }, { colour: '#ff0', areas: await placed(woods) }] });
  const look = (x: number, y: number) => {
    const [i, j] = [Math.floor((x - left) / PIXEL), Math.floor((y - low) / PIXEL)], k = (j * width + i) * 4;
    return i < 0 || j < 0 || i >= width || j >= height || data[k + 1] < 128 ? null : data[k] / 255;
  };

  let [wooded, marked, all] = [0, 0, 0];
  for (let i = 0; i < road.n; i += 30) for (const n of LOOKS) {
    const { x, y } = pointOn(road, i * road.ds, n), wood = look(x, y);
    all++;
    if (wood === null) continue;
    marked++;
    wooded += wood;
  }
  // A lone grove in the middle of nothing doesn't make a forest of the rest.
  const usual = marked ? (wooded / marked) * Math.min(1, (2.5 * wooded) / all) : 0;
  return { woods: wooded / all, woodsAt: (x, y) => look(x, y) ?? usual };
}

async function buildingsFrom(rings: readonly Float64Array[], toScene: (x: number, y: number) => Point, find: Find, pace: () => Promise<void> | void): Promise<Building[]> {
  const all: Building[][] = [];
  for (const ring of rings) {
    await pace();
    all.push(buildingFrom(ring, toScene, find));
  }
  return all.flat();
}

function buildingFrom(ring: Float64Array, toScene: (x: number, y: number) => Point, find: Find): Building[] {
  const corners: Point[] = [];
  // The last point repeats the first.
  for (let i = 0; i + 3 < ring.length; i += 2) corners.push(toScene(ring[i], ring[i + 1]));
  const centre = { x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length, y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length };
  if (!find(centre)) return [];
  const walls = straightened(corners);
  if (walls.length < 3) return [];
  const area = areaOf(walls);
  return [{ corners: area < 0 ? walls.reverse() : walls, area: Math.abs(area) }];
}

/** The same outline without the corners nobody would see. Some are drawn with a point every metre, and then no wall is long enough for a window. */
function straightened(corners: readonly Point[]): Point[] {
  const kept = [...corners];
  for (let i = 0; i < kept.length && kept.length > 3;) {
    const [a, p, b] = [kept[(i + kept.length - 1) % kept.length], kept[i], kept[(i + 1) % kept.length]];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    const off = long ? Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / long : Infinity;
    if (off < 0.35) kept.splice(i, 1);
    else i++;
  }
  return kept;
}
