/**
 * Gets squares of the map and turns them into plain roads, water and place names.
 *
 * VersaTiles comes first. OpenStreetMap's own server is the spare, because it has less to give. Both use
 * the same layout, called Shortbread.
 */
import { DEEP_ZOOM, TILE_UNITS } from './geo';
import { eitherOf, fetchBytes, unlessStopped } from './net';
import { turn } from './smooth';
import { readTile, type Feature, type Layer, type TagValue } from './vectorTile';

export type RoadKind = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary' | 'minor' | 'service';

/** Biggest road first. */
export const ROAD_KINDS: readonly RoadKind[] = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'];

export interface RoadLine {
  /** x0, y0, x1, y1 and so on, in map units (see geo.ts). Cut off exactly at the edge of the tile. */
  points: Int32Array;
  kind: RoadKind;
  /** Street name, or an empty string. */
  name: string;
  /** Road numbers, like "VT 108". Some roads have several, and many have none. */
  refs: string[];
  /** 1 when traffic only runs the way the points do, -1 when it only runs the other way. */
  oneWay: -1 | 0 | 1;
  /** A ramp or slip road. */
  link: boolean;
  /** A roundabout: a small closed circle. */
  ring: boolean;
}

export interface PlaceLabel {
  x: number;
  y: number;
  name: string;
  /** Smaller is more important. */
  rank: number;
}

export interface MapTile {
  zoom: number;
  column: number;
  row: number;
  roads: RoadLine[];
  water: Int32Array[][];
  streams: Int32Array[];
  woods: Int32Array[][];
  places: PlaceLabel[];
}

/** Show this wherever the map is drawn. */
export const MAP_CREDIT = [
  { text: '© OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright' },
  { text: 'VersaTiles', url: 'https://versatiles.org' },
] as const;

const SERVERS = [
  (zoom: number, column: number, row: number) => `https://tiles.versatiles.org/tiles/osm-vector/${zoom}/${column}/${row}`,
  (zoom: number, column: number, row: number) => `https://vector.openstreetmap.org/shortbread_v1/${zoom}/${column}/${row}.mvt`,
];

/** Radians at a single map point. */
const SHARPEST = 2;
/** In tile steps. Around 700 m at zoom 14. */
const LARGEST_RING = 1600;

const text = (value: TagValue | undefined) => (typeof value === 'string' ? value : '');

/** Cuts a line to its tile, so pieces from neighbouring tiles meet exactly at the edge. */
export function cutToTile(flat: Int32Array, size: number): Int32Array[] {
  const pieces: Int32Array[] = [];
  let piece: number[] = [];
  const finish = () => {
    if (piece.length >= 4) pieces.push(Int32Array.from(piece));
    piece = [];
  };
  for (let i = 2; i < flat.length; i += 2) {
    const [ax, ay, bx, by] = [flat[i - 2], flat[i - 1], flat[i], flat[i + 1]];
    let enter = 0;
    let leave = 1;
    for (const [from, change] of [[ax, bx - ax], [ay, by - ay]]) {
      if (change === 0) {
        if (from < 0 || from > size) leave = -1;
        continue;
      }
      const [p, q] = [-from / change, (size - from) / change];
      enter = Math.max(enter, Math.min(p, q));
      leave = Math.min(leave, Math.max(p, q));
    }
    if (enter >= leave) {
      finish();
      continue;
    }
    const at = (t: number) => [Math.round(ax + (bx - ax) * t), Math.round(ay + (by - ay) * t)];
    if (!piece.length) piece.push(...at(enter));
    piece.push(...at(leave));
    if (leave < 1) finish();
  }
  finish();
  return pieces;
}

/**
 * Tile makers glue pieces together end to end, even the two sides of a divided road where they meet. That
 * leaves a U-turn at one point, which no road has, so cut the line there.
 */
export function cutAtUTurns(flat: Int32Array): Int32Array[] {
  const pieces: Int32Array[] = [];
  let from = 0;
  for (let i = 2; i + 3 < flat.length; i += 2) {
    const bend = turn(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1], flat[i + 2] - flat[i], flat[i + 3] - flat[i + 1]);
    if (Math.abs(bend) < SHARPEST) continue;
    pieces.push(flat.slice(from, i + 2));
    from = i;
  }
  pieces.push(flat.slice(from));
  return pieces;
}

/** Closed, small, and as round as a circle. Car park loops and crescents aren't that round. */
export function isRing(flat: Int32Array): boolean {
  const n = flat.length;
  if (n < 10 || flat[0] !== flat[n - 2] || flat[1] !== flat[n - 1]) return false;
  let [around, area] = [0, 0];
  for (let i = 2; i < n; i += 2) {
    around += Math.hypot(flat[i] - flat[i - 2], flat[i + 1] - flat[i - 1]);
    area += (flat[i - 2] * flat[i + 1] - flat[i] * flat[i - 1]) / 2;
  }
  return around < LARGEST_RING && (4 * Math.PI * Math.abs(area)) / around ** 2 > 0.85;
}

/** Names live in their own layer. A road and its name share map points, so match them by those. */
function nameFinder(labels: Layer | undefined) {
  const at = new Map<number, Feature[]>();
  for (const label of labels?.features ?? []) {
    if (!text(label.tags.name) && !text(label.tags.ref)) continue;
    for (const part of label.parts) {
      for (let i = 0; i < part.length; i += 2) {
        const key = part[i] * 65536 + part[i + 1];
        const here = at.get(key);
        if (here) here.push(label);
        else at.set(key, [label]);
      }
    }
  }
  return (part: Int32Array): Feature | undefined => {
    const votes = new Map<Feature, number>();
    let best: Feature | undefined;
    for (let i = 0; i < part.length; i += 2) {
      for (const label of at.get(part[i] * 65536 + part[i + 1]) ?? []) {
        const count = (votes.get(label) ?? 0) + 1;
        votes.set(label, count);
        if (!best || count > votes.get(best)!) best = label;
      }
    }
    // One shared point is only a crossing. Two means they run along each other.
    return best && votes.get(best)! >= 2 ? best : undefined;
  };
}

const PLACE_ORDER = ['city', 'town', 'village', 'hamlet', 'suburb', 'quarter', 'neighbourhood'];

function kindOf({ kind }: Feature['tags']): RoadKind | null {
  if (kind === 'residential' || kind === 'unclassified' || kind === 'living_street') return 'minor';
  return ROAD_KINDS.find((known) => known === kind) ?? null;
}

/** "I 70" is how the map writes it. "I-70" is how people do. */
const refsOf = ({ ref }: Feature['tags']) => text(ref).split('\n').filter(Boolean).map((r) => r.replace(/^I (?=\d)/, 'I-'));

/** Unpacks one tile. */
export function unpackTile(bytes: Uint8Array, zoom: number, column: number, row: number): MapTile {
  const layers = readTile(bytes, ['streets', 'street_labels', 'water_polygons', 'ocean', 'water_lines', 'land', 'place_labels']);
  const grow = 2 ** (DEEP_ZOOM - zoom);
  const place = (part: Int32Array, extent: number) => {
    const scale = (TILE_UNITS / extent) * grow;
    return part.map((v, i) => Math.round(v * scale) + (i % 2 ? row : column) * TILE_UNITS * grow);
  };
  const features = (name: string, kind: number) => (layers[name]?.features ?? []).filter((f) => f.kind === kind);
  const extentOf = (name: string) => layers[name]?.extent ?? TILE_UNITS;

  const nameOf = nameFinder(layers.street_labels);
  const roads: RoadLine[] = [];
  for (const { tags, parts } of features('streets', 2)) {
    const kind = kindOf(tags);
    if (!kind) continue;
    for (const part of parts) {
      const label = nameOf(part);
      const ring = isRing(part);
      for (const piece of cutToTile(part, extentOf('streets')).flatMap(cutAtUTurns)) {
        roads.push({
          points: place(piece, extentOf('streets')),
          kind,
          name: text(label?.tags.name),
          refs: label ? refsOf(label.tags) : [],
          oneWay: tags.oneway === true ? 1 : tags.oneway_reverse === true ? -1 : 0,
          link: tags.link === true,
          ring,
        });
      }
    }
  }
  const areas = (name: string, only?: string) =>
    features(name, 3).filter((f) => !only || f.tags.kind === only).map((f) => f.parts.map((p) => place(p, extentOf(name))));
  return {
    zoom, column, row, roads,
    water: [...areas('water_polygons'), ...areas('ocean')],
    woods: areas('land', 'forest'),
    streams: features('water_lines', 2).flatMap((f) => f.parts.map((p) => place(p, extentOf('water_lines')))),
    places: features('place_labels', 1).flatMap(({ tags, parts }) => {
      const name = text(tags.name_en) || text(tags.name);
      const at = place(parts[0], extentOf('place_labels'));
      return name ? [{ x: at[0], y: at[1], name, rank: PLACE_ORDER.indexOf(text(tags.kind)) + 1 || 9 }] : [];
    }),
  };
}

/** How long VersaTiles may keep quiet before the spare is asked too. */
const PATIENCE = 3000;
/** After it lets us down, the spare goes first for a minute, so every square doesn't wait again. */
const REST = 60_000;
let restUntil = 0;

async function download(zoom: number, column: number, row: number): Promise<MapTile> {
  const ask = (server: number) => fetchBytes(SERVERS[server](zoom, column, row), { tries: 1 }).then((bytes) => ({ bytes, server }));
  const first = Date.now() < restUntil ? 1 : 0;
  const { bytes, server } = await eitherOf(() => ask(first), () => ask(1 - first), PATIENCE);
  if (first === 0 && server === 1) restUntil = Date.now() + REST;
  return unpackOffPage(bytes, zoom, column, row);
}

/** The worker that unpacks squares, once it's needed. Null where there can't be one: then it's done here. */
let unpacker: Worker | null | undefined;
const unpacking = new Map<number, { bytes: Uint8Array; place: [number, number, number]; done(tile: MapTile): void; failed(error: Error): void }>();
let jobs = 0;
/** How long the worker may keep quiet about one square, in ms. Starting it takes well under a second. */
const QUIET_WORKER = 2000;

function unpackOffPage(bytes: Uint8Array, zoom: number, column: number, row: number): Promise<MapTile> {
  if (unpacker === undefined) {
    try {
      unpacker = typeof Worker === 'function' ? new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' }) : null;
    } catch {
      unpacker = null;
    }
    if (unpacker) {
      unpacker.onmessage = ({ data }: MessageEvent<{ id: number; tile?: MapTile; error?: string }>) => {
        const job = unpacking.get(data.id);
        unpacking.delete(data.id);
        if (data.tile) job?.done(data.tile);
        else job?.failed(new Error(data.error));
      };
      // A worker that won't start leaves its squares to the page.
      unpacker.onerror = () => {
        unpacker?.terminate();
        unpacker = null;
        for (const { bytes, place, done, failed } of unpacking.values()) {
          try {
            done(unpackTile(bytes, ...place));
          } catch (error) {
            failed(error as Error);
          }
        }
        unpacking.clear();
      };
    }
  }
  if (!unpacker) return Promise.resolve().then(() => unpackTile(bytes, zoom, column, row));
  const id = ++jobs;
  return new Promise((done, failed) => {
    unpacking.set(id, { bytes, place: [zoom, column, row], done, failed });
    unpacker!.postMessage({ id, bytes, zoom, column, row });
    // A worker that started but never answers would hold the road up for good: after a while the page does it.
    setTimeout(() => {
      if (!unpacking.has(id)) return;
      // It won't answer the rest either: they're done here, and so is every square after.
      unpacker?.terminate();
      unpacker = null;
      for (const { bytes, place, done, failed } of unpacking.values()) {
        try {
          done(unpackTile(bytes, ...place));
        } catch (error) {
          failed(error as Error);
        }
      }
      unpacking.clear();
    }, QUIET_WORKER);
  });
}

/** Finished tiles, oldest first. Memory only: nothing about where someone looked is saved. */
const kept = new Map<string, Promise<MapTile>>();
const MOST_KEPT = 64;

/** One map square. Asking twice, even at the same time, downloads it once. */
export function loadTile(zoom: number, column: number, row: number, signal?: AbortSignal): Promise<MapTile> {
  const key = `${zoom}/${column}/${row}`;
  let tile = kept.get(key);
  if (tile) kept.delete(key);
  else {
    tile = download(zoom, column, row);
    tile.catch(() => kept.delete(key));
  }
  kept.set(key, tile);
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  return unlessStopped(tile, signal);
}
