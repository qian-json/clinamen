/** From a tap on the map to a curve you can drive. */
import { DEEP_ZOOM, flatGrid, metresPerUnit, TILE_UNITS, toLatLon, toUnits, type LatLon, type Point } from './geo';
import { findCurves, rankTraps, type Trap } from './curves';
import { keepsLeft } from './leftHand';
import { RoadError, timeLimit } from './net';
import { isNameless, Network, sameRoad, snapAll, type Path, type Snap } from './network';
import { ironed, isCurve, isRealCurve, windings, type Surroundings } from './real';
import { GRAIN, LANE, lengthOf, type RealCurve } from './realCurve';
import { letPageDraw } from '../pace';
import { smooth, type SmoothedRoad } from './smooth';
import { loadTile, ROAD_KINDS, type RoadKind, type RoadLine } from './tiles';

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
/** How far beside the road other roads can matter for what a curve is, in metres. */
const ASIDE = 150;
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
  const roundabout = new RoadError('nothing', "That's a roundabout. Tap a road leading into it.");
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
  if (lengthOf(metres) < 60) throw new RoadError('nothing', 'That road’s too short. Try a longer one.');
  // Each step is tens of milliseconds on a long road, so the page draws in between.
  await letPageDraw();
  const line = smooth(ironed(metres, distances(metres), splitsOf([behind.pieces, ahead.pieces], behind.pieces[behind.pieces.length - 1].end, scale)));
  await letPageDraw();
  if (signal.aborted) throw new RoadError('stopped');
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
  await letPageDraw();
  if (signal.aborted) throw new RoadError('stopped');
  const around = surroundings(network, grid, metres, road, length, [behind, ahead].map(({ pieces }, side) => ({ pieces, along: (units: number) => along(side ? units : -units) })));
  await letPageDraw();
  if (signal.aborted) throw new RoadError('stopped');
  const all = findCurves(line);
  await letPageDraw();
  const winding = windings(all, around);
  const traps = rankTraps(all, length, { usual: usual ?? USUAL[road.kind] * (road.link ? 0.6 : 1), grip, oneWay: road.oneWay !== 0, split, winding });
  const curves = traps.flatMap((trap): RoadCurve[] => {
    const [a, b] = trap.forward ? [trap.start, trap.end] : [length - trap.end, length - trap.start];
    if (a < from - MISMATCH || b > to + MISMATCH) return [];
    const winds = winding.some(([first, last]) => a >= first - 1 && b <= last + 1);
    if (!winds && (!isCurve(trap) || !isRealCurve({ ...trap, start: a, end: b }, around))) return [];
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

function distances(path: readonly Point[]): number[] {
  const along = [0];
  for (let i = 1; i < path.length; i++) along.push(along[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  return along;
}

/** Where one line becomes the two sides of a divided road, or the other way round. `back` is how far behind the tap the road begins. */
const splitsOf = (sides: readonly Path['pieces'][], back: number, scale: number): number[] =>
  sides.flatMap((pieces, side) => pieces.flatMap(({ line }, i) => (i && !line.oneWay !== !pieces[i - 1].line.oneWay ? [(back + (side ? 1 : -1) * pieces[i - 1].end) * scale] : [])));

/** Everything there is to know about the land's other roads for telling a real curve from a junction. */
function surroundings(network: Network, grid: ReturnType<typeof flatGrid>, path: Point[], road: RoadLine, length: number, sides: { pieces: Path['pieces']; along(units: number): number }[]): Surroundings {
  const along = distances(path);
  const stretch = length / along[along.length - 1];
  const splits: number[] = [];
  const oneWay: [number, number][] = [];
  for (const { pieces, along: at } of sides) {
    pieces.forEach(({ line, end }, i) => {
      const start = i ? pieces[i - 1].end : 0;
      if (line.oneWay) oneWay.push([Math.min(at(start), at(end)), Math.max(at(start), at(end))]);
      if (i && !line.oneWay !== !pieces[i - 1].line.oneWay) splits.push(at(start));
    });
  }
  const [xs, ys] = [path.map((p) => p.x), path.map((p) => p.y)];
  const [left, right, bottom, top] = [Math.min(...xs) - ASIDE, Math.max(...xs) + ASIDE, Math.min(...ys) - ASIDE, Math.max(...ys) + ASIDE];
  const roads = network.all.flatMap((line) => {
    if (line.kind === 'service') return [];
    const points = Array.from({ length: line.points.length / 2 }, (_, i) => grid.toMetres(toLatLon({ x: line.points[i * 2], y: line.points[i * 2 + 1] })));
    if (!points.some(({ x, y }) => x > left && x < right && y > bottom && y < top)) return [];
    return [{ points, oneWay: line.oneWay !== 0, lesser: ROAD_KINDS.indexOf(line.kind) > ROAD_KINDS.indexOf(road.kind) }];
  });
  return { path, along: along.map((s) => s * stretch), splits, oneWay, roads };
}

export interface CutOptions {
  /** Most road to keep before the curve and after it, in metres. */
  before?: number;
  after?: number;
  place?: string;
  speedLimit?: number;
}

/**
 * The middle of a lane never bends tighter than this, in metres, because hardly any car could follow it. Maps draw
 * hairpins as a thin line that turns on the spot. The real ones are wider.
 */
const TIGHTEST_LANE = 5.5;
/** In degrees. With less of a turn than this it's the rest of a street corner where the road was cut off. */
const TURNS_BACK = 100;
/** How far before and after a hairpin the lane takes to move over for it, in metres. Long enough to add no bend of its own. */
const MOVES_OVER = 40;

/**
 * How far left of the road's middle your lane runs at each point of `kappa`, the road's bend as you drive it. That's half a
 * lane to one side, except where a hairpin would then be too tight. There it swings as wide as it has to.
 */
export function laneOffsets(kappa: Float64Array, ds: number, usual: number): Float64Array {
  const moves = findCurves({ ds, kappa }).flatMap(({ start, end, radius, angle, left }) => {
    const way = left ? 1 : -1;
    const missing = TIGHTEST_LANE - (radius - usual * way);
    return missing > 0 && angle > TURNS_BACK ? [{ start, end, by: -way * missing }] : [];
  });
  return Float64Array.from(kappa, (_, i) => {
    let [by, weights] = [0, 0];
    for (const move of moves) {
      const t = Math.max(0, 1 - Math.max(0, move.start - i * ds, i * ds - move.end) / MOVES_OVER);
      const weight = t * t * t * (t * (t * 6 - 15) + 10);
      by += weight * move.by;
      weights += weight;
    }
    return usual + by / Math.max(1, weights);
  });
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
  const kappa = Float64Array.from({ length: final - first + 1 }, (_, i) => (trap.forward ? line.kappa[first + i] : -line.kappa[last - first - i]));
  const offsets = shift ? laneOffsets(kappa, line.ds, shift) : null;
  const tightest = kappa.reduce((most, bend) => Math.max(most, Math.abs(bend)), 0);
  // Wider spacing keeps links short and the bend smooth. Hairpins need more points.
  const stride = tightest > 1 / 35 ? 2 : tightest > 1 / 70 ? 3 : 5;
  const points: Point[] = [];
  let origin: Point | null = null;
  let [start, end, along] = [0, 0, 0];
  /** The middle of your lane, `i` points into the stretch as you drive it. */
  const laneAt = (i: number): Point => {
    const k = trap.forward ? i : last - i;
    const heading = line.psi[k] + (trap.forward ? 0 : Math.PI);
    const aside = offsets?.[i - first] ?? 0;
    return { x: line.x[k] - Math.sin(heading) * aside, y: line.y[k] + Math.cos(heading) * aside };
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
  const middle = Math.round((trap.start + trap.end) / 2 / line.ds);
  return {
    name: road.name,
    place,
    at: flatGrid(road.at).toLatLon(laneAt(middle)),
    points,
    start: Math.round(start * 10) / 10,
    end: Math.round(end * 10) / 10,
    // The map gives the middle of the road. Your lane is a little tighter or wider than that.
    radius: Math.round((trap.radius - (offsets?.[middle - first] ?? 0) * (trap.left ? 1 : -1)) * 10) / 10,
    angle: Math.round(trap.angle),
    left: trap.left,
    ...(speedLimit ? { speedLimit } : {}),
    ...(leftHand ? { leftHand } : {}),
  };
}
