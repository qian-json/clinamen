import { CAR } from './car';
import { stateAt } from './drive';
import { improve } from './improve';
import { Random } from './random';
import { centreRoom, trackOf, type Track } from './track';
import type { CarState, Drive, Road } from './types';
import { G } from './units';

/**
 * Proof that nobody could stay in the lane from here, whatever they did.
 *
 * THE IDEA. Swap the car for an ideal one: a point that can push with the full grip in any direction,
 * instantly. It can do everything our car can and more. After t seconds it must be somewhere within
 *     reach = 1/2 a t²
 * of where it would have coasted. If that circle misses the lane completely, it's over: no steering, no
 * braking and no driver could have kept even the centre of the car in the lane.
 *
 * WHY IT'S SAFE TO SAY, step by step:
 * 1. All tyre forces together never exceed grip x weight (car.ts). Air drag adds at most k V².
 * 2. Going faster than now never helps. Take any drive that works and drive the same path, but never
 *    faster than the current speed V. Where it's slowed, the sideways push needed (V² / radius) only gets
 *    smaller. So it's enough to rule out drives with speed at most V and push at most a = grip g + k V².
 * 3. If the whole body is inside the line, the centre of the car is within `centreRoom` of the lane
 *    centre (give or take millimetres, see `sceneOf`), because the body is at least half a car width
 *    wide in every direction.
 * 4. A car that stopped in the lane is still in the lane later, so stopping is covered too. Only moments
 *    before anyone could have reached the end of the curve are used.
 *
 * A SHARPER VERSION. The circle only looks at one moment. We also use one earlier moment t1, because a car
 * can't cut across the inside of the lane on its way. For any directions w1 and w2,
 *     w1.p(t1) + w2.p(t2)  <=  where coasting gets you + a * integral |w1 (t1-t)+ + w2 (t2-t)+| dt.
 * If every pair of spots in the lane scores more than that, no path visits the lane at both moments.
 * Any w1, w2, t1, t2 that pass are a valid proof, so we can search for them freely: a poor search can only
 * miss a proof, never invent one. Every rounding below goes against the claim.
 */
interface Scene {
  track: Track;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  s: number;
  /** Strongest push the ideal car has, m/s². */
  push: number;
  room: number;
  /** How much longer the inside edge can make each metre of progress count. */
  stretch: number;
  /** How far the real edge can poke out between road points, metres. */
  sag: number;
}

function sceneOf(track: Track, state: CarState, grip: number): Scene {
  const { road } = track;
  const cos = Math.cos(state.psi);
  const sin = Math.sin(state.psi);
  const speed2 = state.u * state.u + state.v * state.v;
  let tightest = 0;
  for (let i = 0; i < road.n; i++) tightest = Math.max(tightest, Math.abs(road.kappa[i]));
  // A body turned slightly in a tight bend can sit a hair farther out than one that's straight: half the
  // bend squared, worked out from `overLine`. The rest covers the moments between two time steps.
  const room = centreRoom(road.lane) + 0.005 + 0.6 * tightest * tightest;
  return {
    track,
    x: state.x,
    y: state.y,
    vx: state.u * cos - state.v * sin,
    vy: state.u * sin + state.v * cos,
    speed: Math.sqrt(speed2),
    s: state.s,
    push: (grip * G + CAR.air * speed2) * 1.001,
    room,
    stretch: 1 / Math.max(0.5, 1 - tightest * room),
    sag: (road.ds * road.ds * tightest) / 6 + 0.001,
  };
}

/**
 * Lowest value of w.p over every spot in the lane the car could be in at time t, measured from where it
 * would have coasted. Infinity when there is no such spot, which is a proof all by itself.
 */
function lowestInLane(scene: Scene, t: number, wx: number, wy: number): number {
  const { road, cos, sin } = scene.track;
  const cx = scene.x + scene.vx * t;
  const cy = scene.y + scene.vy * t;
  const near = 0.5 * scene.push * t * t + scene.room + road.ds;
  const along = scene.speed * t * scene.stretch + road.ds;
  const first = Math.max(0, Math.floor((scene.s - along) / road.ds));
  const last = Math.min(road.n - 1, Math.ceil((scene.s + along) / road.ds));
  let lowest = Infinity;
  for (let i = first; i <= last; i++) {
    const dx = road.x[i] - cx;
    const dy = road.y[i] - cy;
    if (dx * dx + dy * dy > near * near) continue;
    const across = wy * cos[i] - wx * sin[i];
    const value = wx * dx + wy * dy - (across < 0 ? -across : across) * scene.room;
    if (value < lowest) lowest = value;
  }
  return lowest;
}

/** Integral of the length of a vector that moves in a straight line from a to b over `time`, rounded up. */
function lengthOver(ax: number, ay: number, bx: number, by: number, time: number): number {
  const STEPS = 12;
  // The length of such a vector is a convex curve, so joining points on it with straight lines is always too high.
  let sum = 0.5 * (Math.sqrt(ax * ax + ay * ay) + Math.sqrt(bx * bx + by * by));
  for (let i = 1; i < STEPS; i++) {
    const f = i / STEPS;
    const x = ax + (bx - ax) * f;
    const y = ay + (by - ay) * f;
    sum += Math.sqrt(x * x + y * y);
  }
  return (sum * time) / STEPS;
}

/** How far the two-moment argument misses being a proof, metres. Below zero means it IS a proof. */
function shortfall(scene: Scene, t1: number, w1x: number, w1y: number, t2: number, w2x: number, w2y: number): number {
  const size1 = Math.sqrt(w1x * w1x + w1y * w1y);
  const size2 = Math.sqrt(w2x * w2x + w2y * w2y);
  const total = size1 + size2;
  if (total < 1e-9) return Infinity;
  const lane2 = lowestInLane(scene, t2, w2x, w2y);
  const lane1 = size1 > 0 ? lowestInLane(scene, t1, w1x, w1y) : 0;
  if (lane1 === Infinity || lane2 === Infinity) return -1;
  const midX = w2x * (t2 - t1);
  const midY = w2y * (t2 - t1);
  const reach =
    scene.push *
    (lengthOver(w1x * t1 + w2x * t2, w1y * t1 + w2y * t2, midX, midY, t1) + lengthOver(midX, midY, 0, 0, t2 - t1));
  return (reach + scene.sag * total - lane1 - lane2) / total + 0.002;
}

/** True only when it's proven that no car with this grip could stay in the lane from here. */
export function isHopeless(road: Road, state: CarState, grip: number): boolean {
  const track = trackOf(road);
  const scene = sceneOf(track, state, grip);
  if (scene.speed < 1) return false;
  const latest = (track.clearAt - state.s - road.ds) / (scene.speed * scene.stretch);
  if (latest < 0.3) return false;

  // One circle at a time first. Keep the most promising moments for the sharper version.
  const tries: { t: number; x: number; y: number; miss: number }[] = [];
  for (let i = 1; i <= 24; i++) {
    const t = (latest * i) / 24;
    const spot = nearestSpot(scene, t);
    const miss = shortfall(scene, t / 3, 0, 0, t, spot.x, spot.y);
    if (miss < 0) return true;
    tries.push({ t, ...spot, miss });
  }
  tries.sort((a, b) => a.miss - b.miss);

  const random = new Random(7);
  const spread = Float64Array.of(0.08 * latest, 0.15, 0.06 * latest, 0.25, 0.5);
  for (const start of tries.slice(0, 3)) {
    let proven = false;
    const guess = Float64Array.of(start.t, 0, start.t * 0.35, 0, 0.6);
    improve(
      (p) => {
        const t2 = Math.max(0.1, Math.min(latest, p[0]));
        const t1 = Math.max(0.05, Math.min(0.95 * t2, p[2]));
        const c2 = Math.cos(p[1]);
        const s2 = Math.sin(p[1]);
        const w2x = start.x * c2 - start.y * s2;
        const w2y = start.x * s2 + start.y * c2;
        // The earlier moment pushes against the inside edge: across the road, away from the bend.
        const i = Math.min(road.n - 1, Math.round((state.s + scene.speed * t1) / road.ds));
        const side = w2y * track.cos[i] - w2x * track.sin[i] > 0 ? -1 : 1;
        const size = side * Math.max(0, p[4]);
        const c1 = Math.cos(p[3]);
        const s1 = Math.sin(p[3]);
        const w1x = size * (-track.sin[i] * c1 - track.cos[i] * s1);
        const w1y = size * (track.cos[i] * c1 - track.sin[i] * s1);
        const miss = shortfall(scene, t1, w1x, w1y, t2, w2x, w2y);
        if (miss < 0) proven = true;
        return miss;
      },
      guess,
      spread,
      260,
      random,
    );
    if (proven) return true;
  }
  return false;
}

/** Unit direction from where the car would have coasted to the closest part of the lane. */
function nearestSpot(scene: Scene, t: number): { x: number; y: number } {
  const { road } = scene.track;
  const cx = scene.x + scene.vx * t;
  const cy = scene.y + scene.vy * t;
  const last = Math.min(road.n - 1, Math.ceil((scene.s + scene.speed * t * scene.stretch) / road.ds) + 1);
  let best = Infinity;
  let x = 1;
  let y = 0;
  for (let i = Math.max(0, Math.floor(scene.s / road.ds)); i <= last; i++) {
    const dx = road.x[i] - cx;
    const dy = road.y[i] - cy;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      x = dx;
      y = dy;
    }
  }
  const length = Math.sqrt(best) || 1;
  return { x: x / length, y: y / length };
}

/**
 * Earliest frame of a drive from which it's proven hopeless. Once it's hopeless it stays hopeless, since
 * any later way out would also have been a way out earlier, so halving the gap works. From the frame
 * where the car has left the lane it's hopeless by definition. Null for a drive that never leaves.
 */
export function hopelessFrame(road: Road, drive: Drive, grip: number, after = 0): number | null {
  if (drive.leftLaneAt === null) return null;
  let no = after - 1;
  let yes = Math.min(drive.frames - 1, Math.ceil(drive.leftLaneAt / drive.dt - 1e-6));
  while (yes - no > 1) {
    const middle = (no + yes) >> 1;
    if (isHopeless(road, stateAt(drive, middle), grip)) yes = middle;
    else no = middle;
  }
  return yes;
}

/** Where the ideal car could be after t seconds, for drawing: a circle around where it would coast. */
export function idealReach(state: CarState, grip: number, t: number): { x: number; y: number; radius: number } {
  const cos = Math.cos(state.psi);
  const sin = Math.sin(state.psi);
  return {
    x: state.x + (state.u * cos - state.v * sin) * t,
    y: state.y + (state.u * sin + state.v * cos) * t,
    radius: 0.5 * grip * G * t * t,
  };
}
