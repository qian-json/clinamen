import { overTheLine, stateAt } from './drive';
import { improve } from './improve';
import { machineFor } from './machine';
import { Random } from './random';
import { centreRoom, isSpinning, locate, trackOf, type Track } from './track';
import { STRIDE, type CarSpec, type CarState, type Drive, type Hopeless, type Road, type Setup } from './types';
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
 *
 * ON A HILL the road pulls the car along as well, so three things change:
 * - Coasting means rolling under one steady pull, g0, so the circle is centred on x + v t + 1/2 g0 t². The real
 *   pull changes along the road. Its biggest difference from g0, over all the road the car could have reached,
 *   is added to the push. That holds for any g0. We take the middle of the pulls on that stretch.
 * - Step 2 compares with a car that rolls freely downhill instead of one that keeps speed V. Where a drive is
 *   faster than that, rolling freely down the same path needs no push along it and less sideways. So speeds
 *   up to V² + 2 g x the drop ahead are allowed for, instead of V.
 * - Holding still, or straight, across the pull takes up to the pull itself, so the push is never taken as less.
 * The proof gets weaker on a hill with bends, never wrong.
 */
interface Scene {
  track: Track;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  /** The fastest it ever needs to go from here, and the most a hill can speed it up, m/s². The same speed and 0 on a flat road. */
  top: number;
  steepest: number;
  s: number;
  /** Strongest push the ideal car has, m/s². */
  push: number;
  /** How far the centre of the car can be from the middle of an ordinary lane, and of the widest there is on this road, metres. */
  room: number;
  most: number;
  /** How much longer the inside edge can make each metre of progress count. */
  stretch: number;
  /** How far the real edge can poke out between road points, metres. */
  sag: number;
}

function sceneOf(track: Track, state: CarState, grip: number, car?: CarSpec): Scene {
  const { road } = track;
  const machine = machineFor(car);
  const cos = Math.cos(state.psi);
  const sin = Math.sin(state.psi);
  const speed2 = state.u * state.u + state.v * state.v;
  let tightest = 0;
  for (let i = 0; i < road.n; i++) tightest = Math.max(tightest, Math.abs(road.kappa[i]));
  // A body turned slightly in a tight bend can sit a hair farther out than one that's straight: for the usual
  // car half the bend squared, worked out from `overLine`. The rest covers the moments between two time steps.
  const hair = (0.6 * (machine.width * Math.max(machine.nose, machine.tail) ** 2)) / (1.85 * 2.4 ** 2);
  const room = centreRoom(road.lane, machine) + 0.005 + hair * tightest * tightest;
  const most = room + (track.lane.reduce((widest, lane) => Math.max(widest, lane)) - road.lane) / 2;
  const stretch = 1 / Math.max(0.5, 1 - tightest * most);
  let top2 = speed2;
  let steepest = 0;
  if (track.hilly) {
    const last = Math.min(road.n - 1, Math.ceil(track.clearAt / road.ds) + 1);
    for (let i = Math.max(0, Math.floor(state.s / road.ds) - 1); i <= last; i++) {
      const pull = Math.hypot(track.pullX[i], track.pullY[i]);
      steepest = Math.max(steepest, pull);
      if (track.grade[i] < 0) top2 += 2 * pull * road.ds * (1 + tightest * most);
    }
  }
  return {
    track,
    x: state.x,
    y: state.y,
    vx: state.u * cos - state.v * sin,
    vy: state.u * sin + state.v * cos,
    speed: Math.sqrt(speed2),
    top: Math.sqrt(top2),
    steepest,
    s: state.s,
    push: (Math.max(grip * G, steepest) + machine.air * top2) * 1.001,
    room,
    most,
    stretch,
    sag: (road.ds * road.ds * tightest) / 6 + 0.001,
  };
}

/** One steady pull that stands in for the hill up to time t, and how far off the real one can be. */
interface Hill { x: number; y: number; off: number }
const FLAT: Hill = { x: 0, y: 0, off: 0 };

/** Most metres of road the car needs to have covered after t seconds. */
const reachable = ({ speed, top, steepest, stretch }: Scene, t: number): number =>
  Math.min(top * t, speed * t + 0.5 * steepest * t * t) * stretch;

function hillUntil(scene: Scene, t: number): Hill {
  const { road, hilly } = scene.track;
  if (!hilly) return FLAT;
  const first = Math.max(0, Math.floor(scene.s / road.ds) - 2);
  let last = Math.min(road.n - 1, Math.ceil((scene.s + reachable(scene, t)) / road.ds) + 2);
  let hill = hillOver(scene.track, first, last);
  // Nobody has to back up, so at time t the car is further along than it ever was. The circle itself says how far
  // along that can be, and a shorter stretch of road gives a steadier pull and so a smaller circle.
  for (let again = 0; again < 2; again++) {
    const cx = scene.x + scene.vx * t + 0.5 * hill.x * t * t;
    const cy = scene.y + scene.vy * t + 0.5 * hill.y * t * t;
    const near = 0.5 * (scene.push + hill.off) * t * t + scene.most + road.ds;
    let i = last;
    while (i > first && Math.hypot(road.x[i] - cx, road.y[i] - cy) > near) i--;
    if (i + 2 >= last) break;
    last = i + 2;
    hill = hillOver(scene.track, first, last);
  }
  return hill;
}

/** The middle of all the pulls between two points on the road, and the most any of them is off from it. */
function hillOver({ pullX, pullY }: Track, first: number, last: number): Hill {
  let [lowX, highX, lowY, highY] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = first; i <= last; i++) {
    lowX = Math.min(lowX, pullX[i]);
    highX = Math.max(highX, pullX[i]);
    lowY = Math.min(lowY, pullY[i]);
    highY = Math.max(highY, pullY[i]);
  }
  const x = (lowX + highX) / 2;
  const y = (lowY + highY) / 2;
  let off = 0;
  for (let i = first; i <= last; i++) off = Math.max(off, Math.hypot(pullX[i] - x, pullY[i] - y));
  return { x, y, off: 1.001 * off };
}

/**
 * Lowest value of w.p over every spot in the lane the car could be in at time t, measured from where it
 * would have coasted. Infinity when there is no such spot, which is a proof all by itself.
 */
function lowestInLane(scene: Scene, hill: Hill, t: number, wx: number, wy: number): number {
  const { road, cos, sin, lane } = scene.track;
  const cx = scene.x + scene.vx * t + 0.5 * hill.x * t * t;
  const cy = scene.y + scene.vy * t + 0.5 * hill.y * t * t;
  const near = 0.5 * (scene.push + hill.off) * t * t + scene.most + road.ds;
  const along = reachable(scene, t) + road.ds;
  const first = Math.max(0, Math.floor((scene.s - along) / road.ds));
  const last = Math.min(road.n - 1, Math.ceil((scene.s + along) / road.ds));
  let lowest = Infinity;
  for (let i = first; i <= last; i++) {
    const dx = road.x[i] - cx;
    const dy = road.y[i] - cy;
    if (dx * dx + dy * dy > near * near) continue;
    const across = wy * cos[i] - wx * sin[i];
    const room = scene.room + (lane[i] - road.lane) / 2;
    const value = wx * dx + wy * dy - (across < 0 ? -across : across) * room;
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
  const hill = hillUntil(scene, t2);
  const lane2 = lowestInLane(scene, hill, t2, w2x, w2y);
  const lane1 = size1 > 0 ? lowestInLane(scene, hill, t1, w1x, w1y) : 0;
  if (lane1 === Infinity || lane2 === Infinity) return -1;
  const midX = w2x * (t2 - t1);
  const midY = w2y * (t2 - t1);
  const reach =
    (scene.push + hill.off) *
    (lengthOver(w1x * t1 + w2x * t2, w1y * t1 + w2y * t2, midX, midY, t1) + lengthOver(midX, midY, 0, 0, t2 - t1));
  return (reach + scene.sag * total - lane1 - lane2) / total + 0.002;
}

/** True only when it's proven that no car with this grip could stay in the lane from here. */
export function isHopeless(road: Road, state: CarState, grip: number, car?: CarSpec): boolean {
  const track = trackOf(road);
  const scene = sceneOf(track, state, grip, car);
  if (scene.speed < 1) return false;
  const ahead = track.clearAt - state.s - road.ds;
  let latest = ahead / (scene.top * scene.stretch);
  // On a hill the car doesn't have its top speed from the start, so there's a bit more time.
  while (track.hilly && reachable(scene, latest + 0.25) < ahead) latest += 0.25;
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
  const hill = hillUntil(scene, t);
  const cx = scene.x + scene.vx * t + 0.5 * hill.x * t * t;
  const cy = scene.y + scene.vy * t + 0.5 * hill.y * t * t;
  const last = Math.min(road.n - 1, Math.ceil((scene.s + reachable(scene, t)) / road.ds) + 1);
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
 * Earliest frame from which it's proven hopeless and stays so until the car leaves the lane for good. Null for a drive
 * that never does. A drive can also put a wheel over the line and come back. What was proven before that says nothing
 * about the end, because the car did leave and did return, so only the last stretch inside the lane counts.
 *
 * On that stretch, once it's hopeless it stays hopeless: a later way out would also have been a way out earlier. So
 * halving the gap works. From the frame where the car has left the lane it's hopeless by definition.
 */
export function hopelessFrame(road: Road, drive: Drive, grip: number, after = 0, car?: CarSpec): number | null {
  const last = lastStretch(road, drive, car);
  if (!last) return null;
  let no = Math.max(after, last.from) - 1;
  let yes = last.to;
  while (yes - no > 1) {
    const middle = (no + yes) >> 1;
    if (isHopeless(road, stateAt(drive, middle), grip, car)) yes = middle;
    else no = middle;
  }
  return yes;
}

/** Coming back only counts when the car is inside the lane and in hand for this long, seconds. */
const BACK = 0.3;

/** The last frames the car spent inside its lane before it left for good: the first of them, and the one where it's out. */
function lastStretch(road: Road, drive: Drive, car?: CarSpec): { from: number; to: number } | null {
  if (drive.leftLaneAt === null) return null;
  const track = trackOf(road);
  const machine = machineFor(car);
  const c = new Float64Array(STRIDE);
  const first = Math.min(drive.frames - 1, Math.ceil(drive.leftLaneAt / drive.dt - 1e-6));
  const enough = Math.round(BACK / drive.dt);
  let from = 0;
  let to = first;
  let inside = 0;
  // `leftLaneAt` can be the first time out or the last one, so look at everything before it as well.
  let wasOut = false;
  for (let k = 0; k < drive.frames; k++) {
    c.set(drive.data.subarray(k * STRIDE, (k + 1) * STRIDE));
    const chi = locate(track, c);
    if (overTheLine(track, c, chi, machine) > (wasOut ? 0 : HAIR)) {
      if (!wasOut && inside >= enough) to = Math.abs(k - first) <= 1 ? first : k;
      wasOut = true;
      inside = 0;
    } else if (++inside === enough && wasOut && !isSpinning(c)) {
      from = k - enough + 1;
      wasOut = false;
    }
  }
  return wasOut ? { from: Math.min(from, to), to } : null;
}
/** Recorded frames are rounded, so a car that's only just on the line isn't out yet, metres. */
const HAIR = 0.0005;

/** The same moment as a time and a place. Tens of milliseconds at most, because nothing is searched for. */
export function hopeless(road: Road, drive: Drive, setup: Setup): Hopeless {
  const frame = hopelessFrame(road, drive, setup.grip, 0, setup.car);
  return frame === null ? { t: null, s: null } : { t: frame * drive.dt, s: stateAt(drive, frame).s };
}
