/**
 * What really stands around a curve: side streets, buildings and woods. It comes from the same map squares as the road,
 * and the road is drawn as it really is, so everything stands where it really stands.
 */
import type { RealCurve } from '../../core/road';
import { DEEP_ZOOM, flatGrid, TILE_UNITS, toLatLon, toUnits, type Point } from '../../core/road/geo';
import { fetchBytes } from '../../core/road/net';
import { loadTile, type RoadKind, type RoadLine } from '../../core/road/tiles';
import { readTile } from '../../core/road/vectorTile';
import { project, type Road } from '../../core/sim';
import { pointOn } from './path';

export interface SideStreet {
  line: Point[];
  /** Metres from kerb to kerb. */
  width: number;
}

export interface Building {
  /** Its outline on the ground, counter-clockwise, in the simulation's metres. */
  corners: Point[];
  /** Square metres. */
  area: number;
}

export interface Neighbourhood {
  streets: SideStreet[];
  buildings: Building[];
  /** How much of the land beside the road is woods, from 0 to 1. */
  woods: number;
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
  const last = (road.n - 1) * road.ds;
  return (p) => {
    let [near, least] = [0, Infinity];
    for (let i = 0; i < road.n; i += 4) {
      const gap = (road.x[i] - p.x) ** 2 + (road.y[i] - p.y) ** 2;
      if (gap < least) [near, least] = [i, gap];
    }
    if (least > (ASIDE + 40) ** 2) return null;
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

/** The buildings of one square, as rings in map units. The road module leaves them out, so this reads the square again. The browser still has it. */
async function buildingsOf(column: number, row: number, signal: AbortSignal): Promise<Float64Array[]> {
  const bytes = await fetchBytes(`https://tiles.versatiles.org/tiles/osm-vector/${DEEP_ZOOM}/${column}/${row}`, { signal, tries: 1 });
  const layer = readTile(bytes, ['buildings']).buildings;
  if (!layer) return [];
  const scale = TILE_UNITS / layer.extent;
  return layer.features.flatMap(({ kind, parts }) => (kind === 3 && parts[0]?.length >= 8
    ? [Float64Array.from(parts[0], (v, i) => v * scale + (i % 2 ? row : column) * TILE_UNITS)] : []));
}

const areaOf = (p: readonly Point[]) => p.reduce((sum, a, i) => {
  const b = p[(i + 1) % p.length];
  return sum + (a.x * b.y - b.x * a.y) / 2;
}, 0);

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
      const [tile, buildings] = await Promise.all([loadTile(DEEP_ZOOM, column, row, signal), buildingsOf(column, row, signal).catch(() => [])]);
      return { roads: tile.roads, woods: tile.woods, buildings };
    }));
    const find = finder(real);
    const toMap = (p: Point) => toUnits(grid.toLatLon({ x: p.x - middle.x, y: p.y - middle.y }));
    return {
      streets: streetsFrom(found.flatMap((one) => one.roads), curve.name, toScene, find),
      buildings: buildingsFrom(found.flatMap((one) => one.buildings), toScene, find),
      woods: woodsBeside(found.flatMap((one) => one.woods), real, toMap),
    };
  } catch {
    return null;
  }
}

function streetsFrom(lines: readonly RoadLine[], own: string, toScene: (x: number, y: number) => Point, find: Find): SideStreet[] {
  const moved = lines.map((line) => {
    const spots = [...fine(line.points, toScene)].map((p) => ({ p, at: find(p) }));
    const along = spots.filter(({ at }) => at && Math.abs(at.n) < ON_ROAD).length * STEP;
    return { line, spots, along, isOwn: along > 45 || line.name === own || line.refs.includes(own) };
  });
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

/** Share of the land beside the road that's woods on the map, from 0 to 1. */
function woodsBeside(woods: readonly Int32Array[][], real: Road, toMap: (p: Point) => Point): number {
  let [inside, all] = [0, 0];
  for (let i = 0; i < real.n; i += 30) {
    for (const n of [-110, -45, 45, 110]) {
      const { x, y } = toMap(pointOn(real, i * real.ds, n));
      all++;
      // Inside an odd number of rings is inside the woods. A hole counts as outside.
      if (woods.some((rings) => rings.filter((ring) => within(ring, x, y)).length % 2)) inside++;
    }
  }
  return inside / all;
}

function within(ring: Int32Array, x: number, y: number): boolean {
  let odd = false;
  for (let i = 0, k = ring.length - 2; i < ring.length; k = i, i += 2) {
    if (ring[i + 1] > y !== ring[k + 1] > y && x < ((ring[k] - ring[i]) * (y - ring[i + 1])) / (ring[k + 1] - ring[i + 1]) + ring[i]) odd = !odd;
  }
  return odd;
}

function buildingsFrom(rings: readonly Float64Array[], toScene: (x: number, y: number) => Point, find: Find): Building[] {
  return rings.flatMap((ring) => {
    const corners: Point[] = [];
    // The last point repeats the first.
    for (let i = 0; i + 3 < ring.length; i += 2) corners.push(toScene(ring[i], ring[i + 1]));
    const centre = { x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length, y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length };
    const walls = straightened(corners);
    if (walls.length < 3 || !find(centre)) return [];
    const area = areaOf(walls);
    return [{ corners: area < 0 ? walls.reverse() : walls, area: Math.abs(area) }];
  });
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
