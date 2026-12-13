/** From a tap on the map to a curve you can drive. */
import { DEEP_ZOOM, flatGrid, metresPerUnit, TILE_UNITS, toLatLon, toUnits, type LatLon, type Point } from './geo';
import { findCurves, rankTraps, type Trap } from './curves';
import { keepsLeft } from './leftHand';
import { RoadError, timeLimit } from './net';
import { isNameless, Network, sameRoad, snapAll, type Path, type Snap } from './network';
import { GRAIN, LANE, lengthOf, type RealCurve } from './realCurve';
import { smooth, type SmoothedRoad } from './smooth';
import { loadTile, type RoadKind, type RoadLine } from './tiles';

export interface NearbyRoad extends LatLon {
  name: string;
  ref: string;
  kind: RoadKind;
  /** Metres from the point you asked about. */
  distance: number;
}

export interface RoadCurve extends Trap {
  /** The middle of the curve. */
  at: LatLon;
  /** The curve itself, for drawing on the map. */
  path: LatLon[];
}

export interface PickedRoad {
  /** Street name, or the road number, or "Unnamed road". */
  name: string;
  /** Road number, when there is one. */
  ref: string;
  kind: RoadKind;
  oneWay: boolean;
  /** Where the tap landed on the road. */
  at: LatLon;
  /** The stretch that goes by this name, for drawing on the map. */
  path: LatLon[];
  /** Worst trap on ice first, and only ones on this road. A two-way road lists a curve once per direction. */
  curves: RoadCurve[];
  /** The whole drive in metres, centred on the tap. It can carry on along other roads at either end. */
  line: SmoothedRoad;
  /** Length of `line`, in metres. */
  length: number;
}

export interface PickOptions {
  signal?: AbortSignal;
  /** How far from the tap a road can be, in metres. */
  within?: number;
  /** How far to follow the road each way, in metres. */
  reach?: number;
  /** When several roads are close, take the one with this name. */
  name?: string;
  /** How fast people drive here, in m/s. Left out, it's a guess from the kind of road. */
  usual?: number;
  /** Grip used to rank the curves. */
  grip?: number;
}

/** Everyday speeds by kind of road, in m/s. A rule of thumb, used only to rank curves. */
const USUAL: Record<RoadKind, number> = { motorway: 29, trunk: 25, primary: 22, secondary: 20, tertiary: 18, minor: 13, service: 7 };
const MOST_TILES = 16;
/** Most time a pick may take, in milliseconds, however many map squares it needs. */
const PATIENCE = 10_000;
/** The smoothed line and the map's own can disagree by about this many metres on where a road name ends. */
const MISMATCH = 5;
/** A one-way loop up to this many metres round is a roundabout or a circle. */
const CIRCLE = 700;

async function tilesAround(network: Network, at: Point, reach: number, signal?: AbortSignal): Promise<RoadLine[]> {
  const size = 2 ** DEEP_ZOOM;
  const jobs: Promise<RoadLine[]>[] = [];
  for (let column = Math.floor((at.x - reach) / TILE_UNITS); column <= Math.floor((at.x + reach) / TILE_UNITS); column++) {
    for (let row = Math.floor((at.y - reach) / TILE_UNITS); row <= Math.floor((at.y + reach) / TILE_UNITS); row++) {
      if (column < 0 || row < 0 || column >= size || row >= size) continue;
      jobs.push(
        loadTile(DEEP_ZOOM, column, row, signal).then(({ roads }) => {
          network.add(column, row, roads);
          return roads;
        }),
      );
    }
  }
  return (await Promise.all(jobs)).flat();
}

/** The roads close to a point, closest first, each listed once. Ramps and nameless driveways are left out. */
export async function roadsNear(lat: number, lon: number, { radius = 150, signal }: { radius?: number; signal?: AbortSignal } = {}): Promise<NearbyRoad[]> {
  const at = toUnits({ lat, lon });
  const scale = metresPerUnit(lat);
  const lines = await tilesAround(new Network(), at, radius / scale, signal);
  const seen = new Set<string>();
  const roads: NearbyRoad[] = [];
  for (const snap of snapAll(lines, at, radius / scale)) {
    const { name, refs: [ref = ''], kind, link } = snap.line;
    if (link || (kind === 'service' && !name)) continue;
    const key = name || ref || `${kind} ${snap.index} ${snap.at.x}`;
    if (seen.has(key)) continue;
    seen.add(key);
    roads.push({ name: name || ref || 'Unnamed road', ref, kind, distance: snap.distance * scale, ...toLatLon(snap.at) });
  }
  return roads;
}

/** A tap near a driveway beside a highway nearly always means the highway. */
function bestSnap(snaps: readonly Snap[], scale: number, name?: string): Snap | undefined {
  const cost = ({ line, distance }: Snap) =>
    distance * scale + (line.kind === 'service' ? 12 : 0) + (line.link ? 5 : 0) + (name && name !== line.name && !line.refs.includes(name) ? 1e6 : 0);
  return snaps.reduce<Snap | undefined>((best, snap) => (best && cost(best) <= cost(snap) ? best : snap), undefined);
}

async function followAll(network: Network, snap: Snap, way: 1 | -1, reach: number, withTraffic: boolean, signal: AbortSignal): Promise<Path> {
  for (let loads = 0; ; loads++) {
    const path = network.follow(snap, way, reach, withTraffic);
    if (!path.missing || loads >= MOST_TILES) return path;
    const { column, row } = path.missing;
    network.add(column, row, (await loadTile(DEEP_ZOOM, column, row, signal)).roads);
  }
}

/** How far a path stays on the road it began on. A nameless piece counts if the same road carries on after it. */
function staysFor(path: Path, road: RoadLine): number {
  let end = 0;
  for (const piece of path.pieces) {
    if (sameRoad(road, piece.line)) end = piece.end;
    else if (!isNameless(piece.line)) break;
  }
  return end;
}

/** Finds the road at a point and follows it both ways through every join, then finds its curves. */
export function pickRoad(lat: number, lon: number, options: PickOptions = {}): Promise<PickedRoad> {
  return timeLimit(PATIENCE, options.signal, (signal) => pick({ lat, lon }, options, signal));
}

async function pick(spot: LatLon, { within = 60, reach = 1500, name, grip, usual }: PickOptions, signal: AbortSignal): Promise<PickedRoad> {
  const at = toUnits(spot);
  const scale = metresPerUnit(spot.lat);
  const network = new Network();
  const lines = await tilesAround(network, at, within / scale, signal);
  const snap = bestSnap(snapAll(lines, at, within / scale), scale, name);
  if (!snap) throw new RoadError('nothing');
  const road = snap.line;
  const roundabout = new RoadError('nothing', "That's a roundabout. Tap one of the roads that lead into it.");
  if (road.ring) throw roundabout;

  // Face the way the traffic goes. On a two-way road either way will do.
  const way = road.oneWay || 1;
  const [ahead, behind] = await Promise.all([
    followAll(network, snap, way, reach / scale, true, signal),
    followAll(network, snap, way === 1 ? -1 : 1, reach / scale, false, signal),
  ]);
  if (road.oneWay && ahead.lap && ahead.lap * scale < CIRCLE) throw roundabout;

  const grid = flatGrid(toLatLon(snap.at));
  const metres = [...behind.points.reverse(), ...ahead.points.slice(1)].map((p) => grid.toMetres(toLatLon(p)));
  if (lengthOf(metres) < 60) throw new RoadError('nothing', 'That road is too short to drive. Try a longer one.');
  const line = smooth(metres);
  const path = Array.from(line.mapX, (x, i) => grid.toLatLon({ x, y: line.mapY[i] }));
  const length = line.ds * (line.x.length - 1);
  const index = (s: number) => Math.round(s / line.ds);

  const [back, front] = [behind, ahead].map(({ pieces }) => pieces[pieces.length - 1].end);
  const along = (units: number) => ((back + units) / (back + front)) * length;
  const [from, to] = [along(-staysFor(behind, road)), along(staysFor(ahead, road))];
  const split = road.oneWay ? [] : [behind, ahead].flatMap(({ pieces }, side) =>
    pieces.flatMap(({ line: { oneWay }, end }, i): [number, number][] => {
      const start = i ? pieces[i - 1].end : 0;
      return oneWay ? [side ? [along(start), along(end)] : [along(-end), along(-start)]] : [];
    }),
  );
  const traps = rankTraps(findCurves(line), length, { usual: usual ?? USUAL[road.kind] * (road.link ? 0.6 : 1), grip, oneWay: road.oneWay !== 0, split });
  const curves = traps.flatMap((trap): RoadCurve[] => {
    const [a, b] = trap.forward ? [trap.start, trap.end] : [length - trap.end, length - trap.start];
    if (a < from - MISMATCH || b > to + MISMATCH) return [];
    return [{ ...trap, at: path[index((a + b) / 2)], path: path.slice(index(a), index(b) + 1) }];
  });
  return {
    name: road.name || road.refs[0] || 'Unnamed road',
    ref: road.refs[0] ?? '',
    kind: road.kind,
    oneWay: road.oneWay !== 0,
    at: toLatLon(snap.at),
    path: path.slice(index(from), index(to) + 1),
    curves, line, length,
  };
}

/** The curve closest to a point, driven in whichever direction makes it the worse trap. */
export function curveNearest(road: PickedRoad, { lat, lon }: LatLon): RoadCurve | undefined {
  const { toMetres } = flatGrid({ lat, lon });
  const away = (curve: RoadCurve) => Math.min(...curve.path.map((p) => Math.hypot(toMetres(p).x, toMetres(p).y)));
  return road.curves.reduce<RoadCurve | undefined>((best, curve) => (best && away(best) <= away(curve) ? best : curve), undefined);
}

export interface CutOptions {
  /** Most road to keep before the curve and after it, in metres. */
  before?: number;
  after?: number;
  place?: string;
  speedLimit?: number;
}

/**
 * Cuts out one curve with a run-up and some road after it, moves from the centre line to the middle of
 * your lane, and turns it to face the way you drive.
 *
 * The run-up stops at the end of any earlier curve that is nearly as tight, so the curve you picked is
 * the first one that matters. After the curve, the cut stops before anything tighter.
 */
export function cutCurve(road: PickedRoad, trap: RoadCurve, { before = 400, after = 180, place = '', speedLimit }: CutOptions = {}): RealCurve {
  const { line } = road;
  const last = line.x.length - 1;
  const from = Math.max(trap.room[0], trap.start - before);
  const to = Math.min(trap.room[1], trap.end + after);
  const leftHand = keepsLeft(trap.at);
  // A one-way road is already drawn down the middle of its own lanes.
  const shift = road.oneWay ? 0 : (leftHand ? 1 : -1) * (LANE / 2);
  const first = Math.round(from / line.ds);
  const final = Math.round(to / line.ds);
  let tightest = 0;
  for (let i = first; i <= final; i++) tightest = Math.max(tightest, Math.abs(line.kappa[trap.forward ? i : last - i]));
  // Wider spacing keeps links short and the bend smooth. Hairpins need more points.
  const stride = tightest > 1 / 35 ? 2 : tightest > 1 / 70 ? 3 : 5;
  const points: Point[] = [];
  let origin: Point | null = null;
  let [start, end, along] = [0, 0, 0];
  /** The middle of your lane, `i` points into the stretch as you drive it. */
  const laneAt = (i: number): Point => {
    const k = trap.forward ? i : last - i;
    const heading = line.psi[k] + (trap.forward ? 0 : Math.PI);
    return { x: line.x[k] - Math.sin(heading) * shift, y: line.y[k] + Math.cos(heading) * shift };
  };
  for (let i = first; i <= final; i += stride) {
    const { x, y } = laneAt(i);
    origin ??= { x, y };
    const point = { x: Math.round((x - origin.x) / GRAIN) * GRAIN, y: Math.round((y - origin.y) / GRAIN) * GRAIN };
    const previous = points[points.length - 1];
    if (previous) along += Math.hypot(point.x - previous.x, point.y - previous.y);
    points.push(point);
    // Points are a few metres apart, so add the bit between the last one and where the curve really begins or ends.
    const here = i * line.ds;
    if (here <= trap.start) start = along + trap.start - here;
    if (here <= trap.end) end = along + trap.end - here;
  }
  return {
    name: road.name,
    place,
    at: flatGrid(road.at).toLatLon(laneAt(Math.round((trap.start + trap.end) / 2 / line.ds))),
    points,
    start: Math.round(start * 10) / 10,
    end: Math.round(end * 10) / 10,
    // The map gives the middle of the road. Your lane is a little tighter or wider than that.
    radius: Math.round((trap.radius - shift * (trap.left ? 1 : -1)) * 10) / 10,
    angle: Math.round(trap.angle),
    left: trap.left,
    ...(speedLimit ? { speedLimit } : {}),
    ...(leftHand ? { leftHand } : {}),
  };
}
