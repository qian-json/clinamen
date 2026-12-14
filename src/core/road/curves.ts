/**
 * Finds the curves on a smoothed road and works out which one is the trap on ice.
 *
 * "Trap" has a plain meaning here: the curve where ice asks you to start braking much earlier than you
 * would on a dry day. Everyone slows for a hairpin anyway. A medium bend at the end of a long straight,
 * the kind you normally take without thinking, is the one that gets people.
 */
import type { SmoothLine } from './smooth';

export interface Curve {
  /** Metres along the road where it starts and ends, in the direction of travel. */
  start: number;
  end: number;
  /** Radius of its tightest steady part, in metres. */
  radius: number;
  /** How far the road turns in total, in degrees. */
  angle: number;
  left: boolean;
}

export interface Trap extends Curve {
  /** False when it's driven the opposite way to how the road was given. */
  forward: boolean;
  /** Speed people are likely doing on the way in, in m/s. */
  arrival: number;
  /** Speed at which the tyres run out of grip in this curve, in m/s. A formula, not a safe speed. */
  limit: number;
  /** How far before the curve braking would have to start on ice, in metres. */
  brakeAhead: number;
  /** How much further ahead that is than normal braking on a dry day. The list is sorted by this. */
  surprise: number;
  /** The road you can use for it, in metres in its own direction: from the last tight bend to the next tighter one. */
  room: [number, number];
}

const GRAVITY = 9.81;
/** Gentler than this and nobody would call it a curve. */
const WIDEST = 700;
const SMALLEST_ANGLE = 14;
const FLAT_SPOT = 16;
/** Tighter than this, in metres, it's nearly always a street corner or a kink in the map. A drive starts after it or ends before it. */
const TIGHTEST = 8;
/** On a dry day people take bends at about a quarter of a g, and brake for them at about 2 m/s each second. */
const DRY_CORNER = 0.25 * GRAVITY;
const DRY_BRAKE = 2;
/** After a bend, they get back up to speed at about 1.2 m/s each second. */
const PICK_UP = 1.2;
/** A curve with less road than this before or after it can't be judged, or driven. */
const ROOM_BEFORE = 40;
const ROOM_AFTER = 25;
/** After a tighter bend comes up, still keep this much road, so there's somewhere to end up. */
const RUN_OUT = 80;
/** A curve takes a few metres to straighten out completely. */
const SETTLED = 15;
/** Room to drift inside a 3.6 m lane in a car 1.85 m wide. */
const SPARE = 1.75;

/** Every stretch that bends one way, as pairs of point numbers. Gentle bits at either end are included. */
export function bends(kappa: Float64Array, ds: number): [number, number][] {
  const found: [number, number][] = [];
  const n = kappa.length;
  let i = 0;
  while (i < n) {
    const sign = Math.sign(kappa[i]);
    if (Math.abs(kappa[i]) < 1 / WIDEST) {
      i++;
      continue;
    }
    let j = i + 1;
    // Keep going over a short flat spot, which is usually just an uneven map point.
    for (let k = j; k < n && (k - j) * ds < FLAT_SPOT && kappa[k] * sign > -1 / WIDEST; k++) {
      if (kappa[k] * sign >= 1 / WIDEST) j = k + 1;
    }
    found.push(...splitAtDips(kappa, i, j));
    i = j;
  }
  return found;
}

/** Every curve on the road, in order, as driven in the direction the points run. */
export function findCurves({ ds, kappa }: Pick<SmoothLine, 'ds' | 'kappa'>): Curve[] {
  return bends(kappa, ds).map(([from, to]) => describe(kappa, ds, from, to)).filter((curve) => curve.angle >= SMALLEST_ANGLE);
}

/** Two bends the same way with a much straighter bit between them count as two curves. */
function splitAtDips(kappa: Float64Array, from: number, to: number): [number, number][] {
  const bend = (i: number) => Math.abs(kappa[i]);
  const highFromLeft = new Float64Array(to - from);
  const highFromRight = new Float64Array(to - from);
  for (let i = from, high = 0; i < to; i++) highFromLeft[i - from] = high = Math.max(high, bend(i));
  for (let i = to - 1, high = 0; i >= from; i--) highFromRight[i - from] = high = Math.max(high, bend(i));
  let cut = -1;
  let depth = 0.35;
  for (let i = from; i < to; i++) {
    const share = bend(i) / Math.min(highFromLeft[i - from], highFromRight[i - from]);
    if (share < depth) {
      depth = share;
      cut = i;
    }
  }
  if (cut < 0) return [[from, to]];
  return [...splitAtDips(kappa, from, cut), ...splitAtDips(kappa, cut, to)];
}

function describe(kappa: Float64Array, ds: number, from: number, to: number): Curve {
  const bend = Array.from(kappa.subarray(from, to), Math.abs);
  const total = bend.reduce((sum, k) => sum + k * ds, 0);
  // The radius comes from the tightest stretch, not one point, so a single odd map point can't set it.
  const span = Math.min(bend.length, Math.max(1, Math.round(Math.min(40, Math.max(8, total / Math.max(...bend) / 2)) / ds)));
  let tightest = 0;
  for (let i = 0; i + span <= bend.length; i++) {
    tightest = Math.max(tightest, bend.slice(i, i + span).reduce((sum, k) => sum + k, 0) / span);
  }
  // Roads ease into a curve. Call it started once it bends a third as hard as it ever will.
  const isIn = (k: number) => k >= tightest / 3;
  const start = bend.findIndex(isIn);
  const end = bend.findLastIndex(isIn);
  const turned = bend.slice(start, end + 1).reduce((sum, k) => sum + k * ds, 0);
  return {
    start: (from + start) * ds,
    end: (from + end) * ds,
    radius: 1 / tightest,
    angle: (turned * 180) / Math.PI,
    left: kappa[from + start] > 0,
  };
}

/** The same curves as met by someone driving the other way. */
export function reversed(curves: readonly Curve[], length: number): Curve[] {
  return curves.map((c) => ({ ...c, start: length - c.end, end: length - c.start, left: !c.left })).reverse();
}

/** Speed where the tyres run out of grip. A short bend counts as wider, because you can cut across the lane. */
export function iceLimit({ radius, angle }: Pick<Curve, 'radius' | 'angle'>, grip: number): number {
  const half = Math.cos((Math.min(angle, 180) * Math.PI) / 360);
  return Math.sqrt(grip * GRAVITY * (radius + (SPARE * half) / Math.max(1 - half, 1e-4)));
}

export interface RankOptions {
  /** How fast people drive here on the straights, in m/s. */
  usual: number;
  /** Grip to judge by. 0.12 is hard-packed ice. */
  grip?: number;
  /** One-way roads are only ranked in their own direction. */
  oneWay?: boolean;
  /** Stretches of a two-way road where the way back runs on its own lanes, so these points don't show it. */
  split?: readonly (readonly [number, number])[];
  /** Stretches where bends as tight as a street corner are part of the road. */
  winding?: readonly (readonly [number, number])[];
}

/** The road each curve can use. Null when there's too little of it to judge the curve, or to drive it. */
function roomFor(trap: Curve & { limit: number }, all: readonly (Curve & { limit: number })[], length: number, walls: readonly (readonly [number, number])[]): [number, number] | null {
  if (walls.some(([from, to]) => from < trap.end && to > trap.start)) return null;
  const first = Math.max(0, ...walls.filter(([, to]) => to <= trap.start).map(([, to]) => to));
  const last = Math.min(length, ...walls.filter(([from]) => from >= trap.end).map(([from]) => from));
  if (trap.start - first < ROOM_BEFORE || last - trap.end < ROOM_AFTER) return null;
  const ended = all.filter((c) => c.end <= trap.start && c.limit < trap.limit * 1.6).map((c) => c.end + SETTLED);
  const tighter = all.filter((c) => c.start >= trap.end && c.limit < trap.limit).map((c) => c.start);
  return [
    Math.max(first, Math.min(trap.start - ROOM_BEFORE, Math.max(0, ...ended))),
    Math.min(last, Math.max(trap.end + RUN_OUT, Math.min(Infinity, ...tighter))),
  ];
}

/** All the curves, worst trap first, looking at both directions of travel. */
export function rankTraps(curves: readonly Curve[], length: number, { usual, grip = 0.12, oneWay = false, split = [], winding = [] }: RankOptions): Trap[] {
  const directions = oneWay ? [true] : [true, false];
  return directions
    .flatMap((forward) => {
      let last = { end: -Infinity, speed: usual };
      const met = (forward ? curves : reversed(curves, length)).map((curve) => {
        const arrival = Math.min(usual, Math.sqrt(last.speed ** 2 + 2 * PICK_UP * Math.max(0, curve.start - last.end)));
        const limit = iceLimit(curve, grip);
        const habit = Math.min(arrival, Math.sqrt(DRY_CORNER * curve.radius));
        last = { end: curve.end, speed: habit };
        const brakeAhead = Math.max(0, (arrival ** 2 - limit ** 2) / (2 * grip * GRAVITY));
        const surprise = brakeAhead - (arrival ** 2 - habit ** 2) / (2 * DRY_BRAKE);
        return { ...curve, forward, arrival, limit, brakeAhead, surprise };
      });
      const winds = winding.map(([from, to]) => (forward ? [from, to] : [length - to, length - from]));
      const walls = met.filter((c) => c.radius < TIGHTEST && !winds.some(([from, to]) => c.start >= from - 1 && c.end <= to + 1)).map((c): readonly [number, number] => [c.start, c.end]);
      if (!forward) walls.push(...split.map(([from, to]) => [length - to, length - from] as const));
      return met.flatMap((trap): Trap[] => {
        const room = roomFor(trap, met, length, walls);
        return room ? [{ ...trap, room }] : [];
      });
    })
    .sort((a, b) => b.surprise - a.surprise || a.limit - b.limit);
}
