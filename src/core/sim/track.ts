import { USUAL, type Machine } from './machine';
import { STRIDE, type Road } from './types';
import { G } from './units';

/**
 * Where the car is on the road, and the one rule everything else is judged by.
 *
 * SAVED means all of this:
 * 1. The whole car body (a rectangle, 4.5 m by 1.85 m for the usual car) stays inside the lane the entire
 *    time. The lane is a bit wider in tight bends (see `laneAt`). The body may reach LINE past the lane edge, about the width of a painted line, so a tyre may
 *    touch the line.
 * 2. It doesn't spin.
 * 3. It ends well: the car stops, or it gets past the end of the curve in control (see `isClear`), or the
 *    recording ends with the car in control and slow enough for every bend still ahead (see `isSteady`).
 * "Left the lane" uses the same body and the same line, so a drive is never both.
 */
export const LINE = 0.15;

/** Past the lane edge there's firm shoulder this wide, then snow or grass that gets deeper over `ramp` metres. */
const VERGE = { shoulder: 0.8, ramp: 2.2 } as const;

/** Pointing this far away from where the car is going counts as a spin, radians. */
const SPIN = 0.6;

/** A road with its directions worked out in advance, so the inner loop needs no trigonometry for it. */
export interface Track {
  road: Road;
  cos: Float64Array;
  sin: Float64Array;
  length: number;
  /** Width of the lane at each point, metres. */
  lane: Float64Array;
  /** Past here the curve counts as behind you. */
  clearAt: number;
  /** Highest speed squared that still leaves room to slow for everything ahead, for `paceGrip`. */
  pace: Float64Array;
  paceGrip: number;
  /** False for a road whose heights are all zero. Then nothing below this line matters. */
  hilly: boolean;
  /** Rise per metre of road at each point, smoothed and capped. Positive is uphill. */
  grade: Float64Array;
  /** The pull of the hill at each point, m/s² east and north. */
  pullX: Float64Array;
  pullY: Float64Array;
}

const tracks = new WeakMap<Road, Track>();

export function trackOf(road: Road): Track {
  let track = tracks.get(road);
  if (!track) tracks.set(road, (track = trackWith(road, road.z.some((z) => z !== 0) ? gradeOf(road) : null)));
  return track;
}

function trackWith(road: Road, grade: Float64Array | null): Track {
  const length = (road.n - 1) * road.ds;
  const cos = road.psi.map(Math.cos);
  const sin = road.psi.map(Math.sin);
  const pull = (grade ?? road.z).map((rise) => (grade ? (-G * rise) / Math.sqrt(1 + rise * rise) : 0));
  return {
    road,
    cos,
    sin,
    length,
    lane: widthsOf(road),
    clearAt: Math.min(road.curve.end + 10, length - 5),
    pace: new Float64Array(road.n),
    paceGrip: Number.NaN,
    hilly: grade !== null,
    grade: grade ?? new Float64Array(road.n),
    pullX: pull.map((p, i) => p * cos[i]),
    pullY: pull.map((p, i) => p * sin[i]),
  };
}

/**
 * Heights come from surveys with a point every 10 to 30 m, a few metres off, and partly of the ground beside the road.
 * So a slope is taken over this many metres each way. Anything shorter says more about the survey than the road.
 */
const GRADE_REACH = 60;
/** The steepest a road gets here, the same cap core/road puts on real heights. */
const STEEPEST = 0.1;

function gradeOf({ z, n, ds }: Road): Float64Array {
  const reach = Math.max(1, Math.round(GRADE_REACH / ds));
  return z.map((_, i) => {
    const a = Math.max(0, i - reach);
    const b = Math.min(n - 1, i + reach);
    const rise = b > a ? (z[b] - z[a]) / ((b - a) * ds) : 0;
    return Math.max(-STEEPEST, Math.min(STEEPEST, rise));
  });
}

const cautious = new WeakMap<Road, Road>();

/**
 * The same road for planning on: every way down counts, and every climb is taken as level. A climb helps a car slow
 * down, but the heights aren't good enough to bet a shorter warning on it.
 */
export function withoutClimbs(road: Road): Road {
  const track = trackOf(road);
  if (!track.hilly) return road;
  let plain = cautious.get(road);
  if (!plain) {
    cautious.set(road, (plain = { ...road }));
    tracks.set(plain, trackWith(plain, track.grade.map((rise) => Math.min(0, rise))));
  }
  return plain;
}

/** Rise per metre under the car. 0 on a flat road. */
export const gradeAt = (track: Track, s: number): number => (track.hilly ? track.grade[nearestIndex(track.road, s)] : 0);

/**
 * Metres needed from `s` to get from one speed squared to another, when the tyres slow the car by `slow` m/s²
 * and the hill helps or hurts. Past the end of the road the last slope carries on. Gives up after `most` metres.
 */
export function slowingRoom(track: Track, s: number, from2: number, to2: number, slow: number, most = 3000): number {
  if (from2 <= to2) return 0;
  if (!track.hilly) return Math.min(most, (from2 - to2) / (2 * slow));
  const { ds } = track.road;
  let speed2 = from2;
  for (let metres = 0; metres < most; metres += ds) {
    const loss = 2 * (slow + G * gradeAt(track, s + metres)) * ds;
    if (speed2 - loss <= to2) return metres + (ds * (speed2 - to2)) / loss;
    speed2 -= loss;
  }
  return most;
}

/**
 * Update where the car is along the road (c[9]) and across it (c[10], left is positive), starting from
 * where it was. Returns the angle between the car and the road. Near a point the road is treated as a
 * small arc with that point's bend.
 */
export function locate(track: Track, c: Float64Array): number {
  const { road, cos, sin } = track;
  let i = nearestIndex(road, c[9]);
  for (let tries = 0; ; tries++) {
    const dx = c[0] - road.x[i];
    const dy = c[1] - road.y[i];
    const along = dx * cos[i] + dy * sin[i];
    const across = dy * cos[i] - dx * sin[i];
    const kappa = road.kappa[i];
    // On the inside of a bend the road is shorter than its middle line. Far off the road this stops making
    // sense, so it's capped.
    const shrink = kappa * across < 0.8 ? 1 - kappa * across : 0.2;
    const ds = along / shrink;
    const next = nearestIndex(road, i * road.ds + ds);
    if (next === i || tries === 4) {
      c[9] = i * road.ds + ds;
      c[10] = across - (kappa * along * along) / (2 * shrink);
      return c[2] - road.psi[i] - kappa * ds;
    }
    i = next;
  }
}

/** How wide the lane is at a spot, metres. This and `overLine` are the rule for who's still in their lane. */
export const laneAt = (road: Road, s: number): number => trackOf(road).lane[nearestIndex(road, s)];

/**
 * Tight bends are built wider, because a car needs more room there and nobody steers like a ruler. French road design
 * makes a lane 25 / radius metres wider in a hairpin, buses and lorries included [15]. Ours starts from nothing at a
 * radius of 25 m, so it's always less than that, and it stops growing at 5 m, where the rule ends. It narrows back over
 * TAPER metres, which is shorter than road builders take [16].
 */
function widthsOf({ lane, kappa, n, ds }: Road): Float64Array {
  const widths = new Float64Array(n).fill(lane);
  const reach = Math.ceil(TAPER / ds);
  for (let i = 0; i < n; i++) {
    const wider = WIDER * (Math.min(1 / TIGHTEST, Math.abs(kappa[i])) - 1 / ORDINARY);
    if (wider <= 0) continue;
    for (let k = Math.max(0, i - reach); k <= Math.min(n - 1, i + reach); k++) {
      widths[k] = Math.max(widths[k], lane + wider * (1 - (Math.abs(k - i) * ds) / TAPER));
    }
  }
  return widths;
}
const WIDER = 25;
const ORDINARY = 25;
const TIGHTEST = 5;
const TAPER = 25;

export function nearestIndex(road: Road, s: number): number {
  const i = Math.floor(s / road.ds + 0.5);
  return i < 0 ? 0 : i >= road.n ? road.n - 1 : i;
}

const spot = new Float64Array(STRIDE);

/** Distance along the road and sideways offset of a point. `nearS` is a guess to start from. */
export function project(road: Road, x: number, y: number, nearS: number): { s: number; n: number } {
  spot[0] = x;
  spot[1] = y;
  spot[2] = 0;
  spot[9] = nearS;
  locate(trackOf(road), spot);
  return { s: spot[9], n: spot[10] };
}

/**
 * How far the body sticks out past the line, metres. Negative means it's inside with that much to spare.
 * `n` is the offset of the centre of mass and `chi` is the angle between the car and the road.
 */
export function overLine(n: number, chi: number, kappa: number, lane: number, machine: Machine = USUAL): number {
  const small = chi < 0.3 && chi > -0.3;
  const sin = small ? chi * (1 - (chi * chi) / 6) : Math.sin(chi);
  const cos = small ? 1 - (chi * chi) / 2 : Math.abs(Math.cos(chi));
  // Sideways position of the middle of the nose and of the tail. The road bends away by kappa d²/2.
  const nose = n + machine.nose * sin - 0.5 * kappa * machine.nose * machine.nose;
  const tail = n - machine.tail * sin - 0.5 * kappa * machine.tail * machine.tail;
  // The middle counts too: on the inside of a curve the doors are closest to the edge, not the bumpers.
  let left = nose > tail ? nose : tail;
  let right = nose > tail ? tail : nose;
  if (n > left) left = n;
  if (n < right) right = n;
  return (left > -right ? left : -right) + (machine.width / 2) * cos - lane / 2 - LINE;
}

/** The most the centre of mass can be off the lane centre while the body still fits. Used by the proof. */
export const centreRoom = (lane: number, machine: Machine = USUAL): number => lane / 2 + LINE - machine.width / 2;

/** Past the paving of the other lane, the ground is still firm for this many metres. */
const FIRM = 0.25;

/** How deep one axle sits in the snow or grass beside the road, 0 to 1, from its sideways offset. `paved` is how far the paving reaches on that side, when it's more than your lane. */
export function vergeDepth(offset: number, lane: number, machine: Machine, paved?: number): number {
  const firm = paved === undefined ? lane / 2 + VERGE.shoulder : paved + FIRM;
  const past = Math.abs(offset) + machine.width / 2 - firm;
  return past <= 0 ? 0 : Math.min(1, past / VERGE.ramp);
}

/** True when the car points well away from where it's going, or has turned around. */
export const isSpinning = (c: Float64Array): boolean =>
  c[3] < 1 ? c[3] < -0.3 || Math.abs(c[4]) > 1 : Math.abs(c[4]) > SPIN * c[3];

/** Fill in the fastest speed squared at each point that leaves room to slow for every bend ahead. */
export function usePace(track: Track, grip: number): Float64Array {
  const { pace, road } = track;
  if (track.paceGrip !== grip) {
    // 85% of the grip for turning and 75% for slowing: a limit the car can keep to without drama.
    let ahead = Infinity;
    for (let i = road.n - 1; i >= 0; i--) {
      const bend = Math.abs(road.kappa[i]);
      const hold = bend > 1e-6 ? (0.85 * grip * G) / bend : Infinity;
      // Downhill some of that slowing goes to holding the hill back.
      const slow = track.hilly ? 1.5 * grip * G + 2 * G * track.grade[i] : 1.5 * grip * G;
      ahead = Math.min(hold, Math.max(0, ahead + slow * road.ds));
      pace[i] = ahead;
    }
    track.paceGrip = grip;
  }
  return pace;
}

/**
 * In control: pointing down the road, not sliding, slow enough for whatever bends come next, and able to
 * stop drifting sideways before the edge, allowing 0.6 s to react and a third of its grip to do it with.
 */
export function isSteady(track: Track, c: Float64Array, chi: number, grip: number, machine: Machine = USUAL): boolean {
  const u = c[3];
  if (u < 0.5) return false;
  const slide = c[4] / u;
  const i = nearestIndex(track.road, c[9]);
  if (Math.abs(chi) > 0.12 || Math.abs(slide) > 0.06) return false;
  if (Math.abs(c[5] - track.road.kappa[i] * u) > 0.12) return false;
  if (u * u > usePace(track, grip)[i]) return false;
  const drift = u * (chi + slide);
  const away = Math.abs(drift);
  const reach = c[10] * Math.sign(drift) + 0.6 * away + (drift * drift) / (0.7 * grip * G);
  return reach < centreRoom(laneAt(track.road, c[9]), machine) - 0.15;
}

/** The curve is behind the car and it's still in control. */
export const isClear = (track: Track, c: Float64Array, chi: number, grip: number, machine: Machine = USUAL): boolean =>
  c[9] >= track.clearAt && isSteady(track, c, chi, grip, machine);
