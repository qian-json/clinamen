/**
 * The whole road around a curve, for free drive: kilometres of it, the way you drive it, with every curve on it. Each curve
 * is asked about on its own piece of road, the very piece the map and the table ask about, and the answer is moved onto the
 * long road by where things are, not by how far along.
 */
import { addHeights, cutCurve, pickRoad, toRoad, type PickedRoad, type RealCurve, type RoadCurve } from '../../core/road';
import { flatGrid, type Point } from '../../core/road/geo';
import { LANE } from '../../core/road/realCurve';
import { project, type Road } from '../../core/sim';
import { letPageDraw, pacer } from '../../core/pace';
import { cutFrom, wholeRoad } from './course';
import { pointOn } from './path';

/** How far to follow the road each way from the curve, in metres. */
const REACH = 2000;
/** Longest to wait for the road's hills, in ms. Without them it lies flat. */
const PATIENCE = 1200;
/** Road kept behind where free drive starts, in metres. Farther back nobody goes but by turning around, and it costs time to build. */
const BEHIND = 750;

/** One curve on the long road. */
export interface FreeCurve {
  /** Its own piece of road, as the map and the table cut it. */
  real: RealCurve;
  /** Where it begins and ends on the long road, in metres along it. */
  start: number;
  end: number;
  radius: number;
  left: boolean;
  /** A spot on its own piece of road, in metres along `wholeRoad(real)`, as metres along the long road. */
  onLong(s: number): number;
}

/** The road one way along it. */
export interface FreeWay {
  /** `road.curve` is the curve they came from, or the nearest one to it going this way. */
  road: Road;
  /** The same, as the map has it, for asking questions about the road as a whole. */
  real: RealCurve;
  /** In the order you meet them. */
  curves: FreeCurve[];
}

export interface FreeRoad extends FreeWay {
  name: string;
  leftHand: boolean;
  /** Metres along the road where the curve you came from begins. */
  from: number;
  /** The same road the other way, in the same place, for turning around. Null on a one-way road. */
  back: FreeWay | null;
}

/** The road a curve is on, as far as the map goes each way. Null when the map can't be had. */
export async function freeRoadAt(curve: RealCurve, signal: AbortSignal): Promise<FreeRoad | null> {
  if (!curve.at) return null;
  let picked: PickedRoad;
  try {
    picked = await pickRoad(curve.at.lat, curve.at.lon, { reach: REACH, name: curve.name, signal });
  } catch {
    return null;
  }
  // The same curve, the same way round: it has the same turn and lies closest.
  const grid = flatGrid(picked.at), here = grid.toMetres(curve.at);
  const near = (trap: RoadCurve, left = curve.left) => {
    const p = grid.toMetres(trap.at);
    return Math.hypot(p.x - here.x, p.y - here.y) + (trap.left === left ? 0 : 1000);
  };
  const closest = (list: RoadCurve[], left?: boolean) => [...list].sort((a, b) => near(a, left) - near(b, left))[0];
  const mine = closest(picked.curves);
  if (!mine) return null;
  const leftHand = !!curve.leftHand, length = picked.length;
  // All of the road at once: the curve with all the room there is on both sides.
  const all: RoadCurve = { ...mine, room: [0, length] }, origin = laneStart(picked, all, leftHand);
  let long = cutCurve(picked, all, { before: length, after: length, place: curve.place });
  // A long road is a lot of work, so the page gets to draw in between.
  await letPageDraw();
  long = await Promise.race([addHeights(long, signal), new Promise<RealCurve>((done) => setTimeout(() => done(long), PATIENCE))]);
  await letPageDraw();
  const way = await wayOf(picked, all, long, origin, leftHand, curve.place);
  await letPageDraw();
  // Going back it's the same curve, turning the other way.
  const other = picked.oneWay ? null : closest(picked.curves.filter((trap) => trap.forward !== mine.forward), !mine.left);
  const back = other ? await wayOf(picked, { ...other, room: [0, length] }, null, origin, leftHand, curve.place, way.road) : null;
  const from = way.curves.find((one) => Math.abs(one.radius - curve.radius) < 1 && one.left === curve.left && Math.abs(one.end - one.start - (curve.end - curve.start)) < 5)?.start ?? way.curves[0]?.start ?? 0;
  const cut = Math.max(0, Math.floor((from - BEHIND) / way.road.ds) * way.road.ds);
  return { ...behindCut(way, cut), name: picked.name, leftHand, from: from - cut, back: back && beforeEnd(back, back.road.n * back.road.ds - cut) };
}

/** The same way without its first metres. Everything on it is counted from the new start. */
function behindCut({ road, real, curves }: FreeWay, metres: number): FreeWay {
  if (!metres) return { road, real, curves };
  return {
    road: cutFrom(road, metres), real,
    curves: curves.filter((one) => one.start > metres).map((one) => ({ ...one, start: one.start - metres, end: one.end - metres, onLong: (s) => one.onLong(s) - metres })),
  };
}

/** The same way up to so many metres along it. */
export function beforeEnd({ road, real, curves }: FreeWay, metres: number): FreeWay {
  return { road: ahead(road, metres), real, curves: curves.filter((one) => one.end < metres) };
}

/** A road up to so many metres along it. Spots on it stay where they were. */
export function ahead(road: Road, metres: number): Road {
  const n = Math.max(2, Math.min(road.n, Math.round(metres / road.ds) + 1));
  if (n === road.n) return road;
  const [x, y, psi, kappa, z] = [road.x, road.y, road.psi, road.kappa, road.z].map((numbers) => numbers.slice(0, n));
  return { ...road, n, x, y, psi, kappa, z };
}

/**
 * The road one way, with its curves, in the place `origin` is the start of. `long` is the whole road that way when it's
 * already cut. Without it, it's cut here and lies at the heights of `heights`, the same road the other way.
 */
async function wayOf(picked: PickedRoad, all: RoadCurve, long: RealCurve | null, origin: Point, leftHand: boolean, place: string, heights?: Road): Promise<FreeWay> {
  const real = long ?? cutCurve(picked, all, { before: picked.length, after: picked.length, place });
  const road = toRoad(real), start = laneStart(picked, all, leftHand), by = { x: start.x - origin.x, y: start.y - origin.y };
  if (!long) {
    for (let i = 0; i < road.n; i++) {
      road.x[i] += by.x;
      road.y[i] += by.y;
    }
    if (heights) {
      let hint = along(heights, road.x[0], road.y[0]);
      for (let i = 0; i < road.n; i++) {
        hint = project(heights, road.x[i], road.y[i], hint).s;
        road.z[i] = heights.z[Math.max(0, Math.min(heights.n - 1, Math.round(hint / heights.ds)))];
      }
    }
  }
  const curves: FreeCurve[] = [], pace = pacer();
  for (const trap of picked.curves.filter((one) => one.forward === all.forward)) {
    // As many as fit in a picture's time, and then the page gets to draw.
    await pace();
    const own = cutCurve(picked, trap, { place }), whole = wholeRoad(own);
    const shift = laneStart(picked, trap, leftHand, Math.max(trap.room[0], trap.start - 400));
    const moved = { x: shift.x - origin.x, y: shift.y - origin.y };
    // In front of its own piece the road is only a straight added for the question, so there it goes by distance.
    const added = whole.curve.start - own.start, begins = along(road, moved.x, moved.y);
    const onLong = (s: number) => {
      if (s <= added) return begins - (added - s);
      const p = pointOn(whole, s);
      return along(road, p.x + moved.x, p.y + moved.y);
    };
    curves.push({ real: own, start: onLong(whole.curve.start), end: onLong(whole.curve.end), radius: own.radius, left: own.left, onLong });
  }
  return { road, real, curves: curves.sort((a, b) => a.start - b.start) };
}

/** Metres along a road to the spot nearest to a point, found first roughly over all of it. */
export function along(road: Road, x: number, y: number): number {
  let [near, least] = [0, Infinity];
  for (let i = 0; i < road.n; i += 4) {
    const gap = (road.x[i] - x) ** 2 + (road.y[i] - y) ** 2;
    if (gap < least) [near, least] = [i, gap];
  }
  return project(road, x, y, near * road.ds).s;
}

/**
 * The first point of a cut, where its points are counted from, in the picked road's own metres. `from` is where the cut
 * starts along the road the way the curve goes.
 */
function laneStart({ line, oneWay }: PickedRoad, trap: RoadCurve, leftHand: boolean, from = trap.room[0]): Point {
  const last = line.x.length - 1, first = Math.round(from / line.ds), k = trap.forward ? first : last - first;
  const heading = line.psi[k] + (trap.forward ? 0 : Math.PI);
  // As in cutCurve: half a lane over from the middle of the road, unless it's one-way.
  const aside = oneWay ? 0 : ((leftHand ? 1 : -1) * LANE) / 2;
  return { x: line.x[k] - Math.sin(heading) * aside, y: line.y[k] + Math.cos(heading) * aside };
}
