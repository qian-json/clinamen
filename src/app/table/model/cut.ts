/**
 * Takes a curve and turns it to face you: the start of the curve at 0, 0 and the road into it along the block. The
 * simulation doesn't care which way a road points, so everything on the board shares these axes.
 */
import type { Road } from '../../../core/sim';
import type { Needs, Shape } from './view';

export interface Cut extends Needs {
  road: Road;
  /** 1 when the second lane is on the left, -1 when it's on the right. */
  other: number;
}

/** A spot on the road: so many metres along it, and `n` metres to the left of the middle of your lane. */
export interface Spot {
  x: number;
  y: number;
  psi: number;
}

/** Bends that turn farther than this leave the block. Fitting all of one would make it too small. Radians. */
const SHOWN = 1.75;

/** The turn and the move that were made, so a map of the neighbours can follow. */
export interface Turned {
  turn: number;
  from: { x: number; y: number };
}

export function cutOut(real: Road, shape: Shape, leftHand: boolean): Cut & Turned {
  const road = carryOn(real);
  const { curve } = road;
  const first = Math.round(curve.start / road.ds);
  const from = { x: road.x[first], y: road.y[first] };
  // A left bend drives in from the left and a right bend from the right, so both turn away from you.
  const turn = (shape === 'tall' ? Math.PI / 2 : curve.left ? 0 : Math.PI) - road.psi[first];
  const turned: Road = { ...road, x: new Float64Array(road.n), y: new Float64Array(road.n), psi: road.psi.map((angle) => angle + turn) };
  for (let i = 0; i < road.n; i++) ({ x: turned.x[i], y: turned.y[i] } = toBoard({ turn, from }, road.x[i], road.y[i]));

  let [ahead, aside] = [10, 10];
  const [cos, sin] = [Math.cos(turned.psi[first]), Math.sin(turned.psi[first])];
  const end = Math.min(road.n - 1, Math.round((curve.end + 10) / road.ds));
  for (let i = first; i <= end && Math.abs(road.psi[i] - road.psi[first]) < SHOWN; i++) {
    ahead = Math.max(ahead, turned.x[i] * cos + turned.y[i] * sin);
    aside = Math.max(aside, Math.abs(turned.y[i] * cos - turned.x[i] * sin));
  }
  return { road: turned, other: leftHand ? -1 : 1, ahead, aside, left: curve.left, turn, from };
}

/** Metres of road added after the last bit we know, and how quickly it straightens out. */
const [MORE, EASE] = [1400, 25];
/** A bend that comes nearly all the way round leaves like this, so the road out never crosses the road in. Radians. */
const ROUND = 2.75;

/**
 * The road we know ends soon after the curve, and a small view shows more land than that. It goes on straight from
 * there. When the real road turns back toward the way in, it goes straight from the end of the curve.
 */
function carryOn(road: Road): Road {
  const { ds, curve } = road;
  const first = Math.round(curve.start / ds);
  const [c, s] = [Math.cos(road.psi[first]), Math.sin(road.psi[first])];
  const after = Math.min(road.n - 1, Math.round((curve.end + 15) / ds));
  let keep = road.n - 1;
  for (let i = after; i < road.n; i++) {
    const [dx, dy] = [road.x[i] - road.x[first], road.y[i] - road.y[first]];
    if (dx * c + dy * s < 30 && Math.abs(dy * c - dx * s) < 70) {
      keep = after;
      break;
    }
  }
  const n = keep + 1 + Math.round(MORE / ds);
  const side = curve.left ? 1 : -1;
  const longer: Road = { ...road, n };
  for (const key of ['x', 'y', 'psi', 'kappa', 'z'] as const) {
    longer[key] = new Float64Array(n);
    longer[key].set(road[key].subarray(0, keep + 1));
  }
  for (let i = keep + 1; i < n; i++) {
    const over = Math.abs(longer.psi[i - 1] - road.psi[first]) - ROUND;
    longer.kappa[i] = over > 0 ? Math.max(-1 / 70, -over / 20) * side : road.kappa[keep] * Math.max(0, 1 - ((i - keep) * ds) / EASE) ** 2;
    longer.psi[i] = longer.psi[i - 1] + longer.kappa[i] * ds;
    longer.x[i] = longer.x[i - 1] + Math.cos(longer.psi[i]) * ds;
    longer.y[i] = longer.y[i - 1] + Math.sin(longer.psi[i]) * ds;
  }
  return longer;
}

/** A spot on the road as it was, moved along with it. */
export function toBoard({ turn, from }: Turned, x: number, y: number): { x: number; y: number } {
  const [cos, sin, dx, dy] = [Math.cos(turn), Math.sin(turn), x - from.x, y - from.y];
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

/** The spot so many metres from the start of the curve. Negative is before it. */
export function spotAt({ road }: Cut, s: number, n = 0): Spot {
  const at = Math.max(0, Math.min(road.n - 1.001, (road.curve.start + s) / road.ds));
  const i = Math.floor(at);
  const part = at - i;
  const mid = (list: Float64Array) => list[i] + (list[i + 1] - list[i]) * part;
  const psi = mid(road.psi);
  return { x: mid(road.x) - n * Math.sin(psi), y: mid(road.y) + n * Math.cos(psi), psi };
}

/** How far across the road a spot is, left of the lane's middle, and which way is straight away from the road there. */
export function beside({ road }: Cut, x: number, y: number): { n: number; out: { x: number; y: number } } {
  let [best, nearest] = [0, Infinity];
  for (let i = 0; i < road.n; i += 3) {
    const d = (road.x[i] - x) ** 2 + (road.y[i] - y) ** 2;
    if (d < nearest) [best, nearest] = [i, d];
  }
  const [dx, dy, psi] = [x - road.x[best], y - road.y[best], road.psi[best]];
  const side = Math.sign(dy * Math.cos(psi) - dx * Math.sin(psi)) || 1;
  return { n: side * Math.sqrt(nearest), out: { x: -Math.sin(psi) * side, y: Math.cos(psi) * side } };
}
