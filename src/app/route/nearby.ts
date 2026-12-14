/**
 * Finds the bad curves around a town, so nobody has to know which road to tap. A quick look over every
 * road in the map squares picks out the bends worth checking. Then each one is followed the same careful
 * way as a tapped road.
 */
import { iceLimit } from '../../core/road/curves';
import { flatGrid, TILE_UNITS, toLatLon, toUnits, type LatLon, type Point } from '../../core/road/geo';
import { pickRoad } from '../../core/road/pick';
import { loadTile, type RoadLine } from '../../core/road/tiles';
import { parked } from '../ui/parked';
import { awayFrom, PACE, whole, type WholeRoad } from './wholeRoad';

/** Squares at this level hold every street, and nine of them cover about six miles across. */
const ZOOM = 13;
/** Stop once this many roads with a curve are in, or after this many tries. */
const ENOUGH = 9;
const TRIES = 18;
/** Metres between two spots worth checking. Closer ones are nearly always the same road. */
const APART = 450;
/** A bend to look at: at least this many degrees, with no single corner sharper than a street corner. */
const [TURNS, CORNER] = [22, 48];
/** The bend goes on while the next map point that turns the same way is this close, in metres. */
const JOINED = 45;
const [TIGHTEST, WIDEST] = [14, 220];
const GRAVITY = 9.81;
const MPH = 0.44704;

interface Bend {
  at: Point;
  /** How much more road ice asks for here than a dry day does, in metres. */
  extra: number;
}

/** Bends on one line, straight from the map's points. */
function bendsOn(line: RoadLine, scale: number): Bend[] {
  const pace = PACE[line.kind] * MPH;
  const { points } = line;
  if (line.kind === 'service' || line.kind === 'motorway' || line.link || line.ring || points.length < 6 || CREEP.test(line.name)) return [];
  const found: Bend[] = [];
  let [first, turned, length, gap] = [0, 0, 0, 0];
  const close = (last: number) => {
    const angle = Math.abs(turned);
    if (first && angle > TURNS) {
      const radius = Math.max(length, 12) / ((angle * Math.PI) / 180);
      if (radius > TIGHTEST && radius < WIDEST) {
        const habit = Math.min(pace, Math.sqrt(0.25 * GRAVITY * radius));
        const need = (pace ** 2 - iceLimit({ radius, angle }, 0.12) ** 2) / (2 * 0.12 * GRAVITY);
        const middle = (first + last) >> 1;
        found.push({ at: { x: points[middle * 2], y: points[middle * 2 + 1] }, extra: need - (pace ** 2 - habit ** 2) / 4 });
      }
    }
    [first, turned, length] = [0, 0, 0];
  };
  for (let i = 1; i < points.length / 2 - 1; i++) {
    const [ax, ay] = [points[i * 2] - points[i * 2 - 2], points[i * 2 + 1] - points[i * 2 - 1]];
    const [bx, by] = [points[i * 2 + 2] - points[i * 2], points[i * 2 + 3] - points[i * 2 + 1]];
    const bend = (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI;
    const before = Math.hypot(ax, ay) * scale;
    gap += before;
    if (Math.abs(bend) > CORNER) {
      [first, turned, length] = [0, 0, 0];
      continue;
    }
    if (Math.abs(bend) < 1) continue;
    if (first && (gap > JOINED || bend * turned < 0)) close(i - 1);
    // Half of the straight piece on either side belongs to the bend.
    if (!first) [first, length] = [i, Math.min(before / 2, 15)];
    else length += gap;
    turned += bend;
    gap = 0;
  }
  close(points.length / 2 - 2);
  return found;
}

/** Places people creep through, whatever the map calls the road. */
const CREEP = /\b(hospital|medical|parking|terminal|circle|court|plaza|mall|cemetery)\b/i;

/** Map squares around a spot, the closest first. */
function squaresAround({ x, y }: Point, wide: boolean): { column: number; row: number }[] {
  const size = TILE_UNITS * 2 ** (14 - ZOOM);
  const [cx, cy] = [x / size, y / size];
  const steps = wide ? [-3, -2, -1, 0, 1, 2, 3] : [-1, 0, 1];
  return steps.flatMap((dx) => steps.map((dy) => ({ column: Math.floor(cx) + dx, row: Math.floor(cy) + dy })))
    .sort((a, b) => Math.hypot(a.column + 0.5 - cx, a.row + 0.5 - cy) - Math.hypot(b.column + 0.5 - cx, b.row + 0.5 - cy));
}

/**
 * Hands over each road with a curve as it's found, worst-looking bends first. Resolves when the looking is
 * over. Fails only when the map itself can't be had. `wide` looks about twice as far, for flat country.
 */
export async function roadsWithCurves(place: LatLon, found: (road: WholeRoad) => void, signal: AbortSignal, wide = false): Promise<void> {
  const home = toUnits(place);
  const scale = flatGrid(place).toMetres(toLatLon({ x: home.x + 1000, y: home.y })).x / 1000;
  const tiles = await Promise.allSettled(squaresAround(home, wide).map(({ column, row }) => loadTile(ZOOM, column, row, signal)));
  const loaded = tiles.flatMap((tile) => (tile.status === 'fulfilled' ? [tile.value] : []));
  if (!loaded.length) throw (tiles[0] as PromiseRejectedResult).reason;

  const bends: Bend[] = [];
  for (const tile of loaded) {
    for (const line of tile.roads) bends.push(...bendsOn(line, scale));
    await new Promise((next) => setTimeout(next));
    if (signal.aborted) return;
  }
  // A bend close by is worth more than one a little worse across the county.
  const worth = ({ at, extra }: Bend) => extra / (1 + (Math.hypot(at.x - home.x, at.y - home.y) * scale) / 5000);
  bends.sort((a, b) => worth(b) - worth(a));

  const spots: Point[] = [];
  for (const { at } of bends) {
    if (spots.every((other) => Math.hypot(other.x - at.x, other.y - at.y) * scale > APART)) spots.push(at);
    if (spots.length >= TRIES) break;
  }
  const roads: WholeRoad[] = [];
  let next = 0;
  const check = async () => {
    while (next < spots.length && roads.length < ENOUGH && !signal.aborted) {
      await parked();
      const at = toLatLon(spots[next++]);
      if (roads.some((road) => awayFrom(road, at) < 60)) continue;
      const road = await pickRoad(at.lat, at.lon, { within: 30, signal }).catch(() => null);
      if (!road?.curves.length || CREEP.test(road.name) || signal.aborted) continue;
      const one = whole(road, '');
      roads.push(one);
      found(one);
    }
  };
  await Promise.all([check(), check(), check()]);
}
