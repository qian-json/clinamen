/** Is this road paved? OpenStreetMap often knows, and the map squares carry it, so this reads them again. The browser still has them. */
import { DEEP_ZOOM, TILE_UNITS, toUnits, type LatLon } from '../../core/road/geo';
import { fetchBytes } from '../../core/road/net';
import { readTile, type Layer } from '../../core/road/vectorTile';

const LOOSE = new Set(['unpaved', 'gravel', 'fine_gravel', 'compacted', 'dirt', 'earth', 'ground', 'pebblestone', 'sand', 'rock', 'mud', 'grass', 'woodchips']);
/** As far from the road's line as the same road can be drawn, in the square's own steps. About 10 m. */
const CLOSE = 22;
/** How many places along a road to look at. */
const SPOTS = 12;

const PATHS = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'track', 'bridleway']);

/** The lines of a square that cars drive on, what each is made of, and the box each lies in. Worked out once a square. */
interface Line { part: ArrayLike<number>; loose: boolean | null; x0: number; y0: number; x1: number; y1: number }
const lines = new WeakMap<Layer, Line[]>();
function linesOf(streets: Layer): Line[] {
  let made = lines.get(streets);
  if (made) return made;
  made = [];
  for (const { kind, parts, tags } of streets.features) {
    if (kind !== 2 || tags.rail === true || PATHS.has(String(tags.kind))) continue;
    const loose = typeof tags.surface === 'string' ? LOOSE.has(tags.surface) : null;
    for (const part of parts) {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i + 1 < part.length; i += 2) [x0, y0, x1, y1] = [Math.min(x0, part[i]), Math.min(y0, part[i + 1]), Math.max(x1, part[i]), Math.max(y1, part[i + 1])];
      made.push({ part, loose, x0, y0, x1, y1 });
    }
  }
  lines.set(streets, made);
  return made;
}

/** What the closest road to a spot is made of: true for gravel and dirt, and null when the map doesn't say. The spot is in the square's own steps. */
export function looseNear(streets: Layer | undefined, x: number, y: number): boolean | null {
  let [best, loose]: [number, boolean | null] = [CLOSE ** 2, null];
  for (const line of streets ? linesOf(streets) : []) {
    // A line whose box is farther than the best so far can't be nearer.
    if (Math.max(0, line.x0 - x, x - line.x1) ** 2 + Math.max(0, line.y0 - y, y - line.y1) ** 2 >= best) continue;
    const { part } = line;
    for (let i = 0; i + 3 < part.length; i += 2) {
      const [ax, ay, dx, dy] = [part[i], part[i + 1], part[i + 2] - part[i], part[i + 3] - part[i + 1]];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const away = (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2;
      if (away >= best) continue;
      best = away;
      loose = line.loose;
    }
  }
  return loose;
}

/** True when more of a road is known to be loose than paved, going by a few spots along it. */
export async function isUnpaved(path: readonly LatLon[]): Promise<boolean> {
  const spots = Array.from({ length: SPOTS }, (_, i) => toUnits(path[Math.round(((i + 0.5) / SPOTS) * (path.length - 1))]));
  const squares = new Map<string, Promise<Layer | undefined>>();
  const streetsAt = (column: number, row: number) => {
    const key = `${column}/${row}`;
    const asked = squares.get(key) ?? fetchBytes(`https://tiles.versatiles.org/tiles/osm-vector/${DEEP_ZOOM}/${key}`, { tries: 1 }).then((bytes) => readTile(bytes, ['streets']).streets, () => undefined);
    squares.set(key, asked);
    return asked;
  };
  const found = await Promise.all(spots.map(async ({ x, y }) => {
    const [column, row] = [Math.floor(x / TILE_UNITS), Math.floor(y / TILE_UNITS)];
    const streets = await streetsAt(column, row);
    const steps = (streets?.extent ?? TILE_UNITS) / TILE_UNITS;
    return looseNear(streets, (x - column * TILE_UNITS) * steps, (y - row * TILE_UNITS) * steps);
  }));
  return found.filter((loose) => loose === true).length > found.filter((loose) => loose === false).length;
}
