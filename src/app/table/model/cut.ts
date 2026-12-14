/**
 * Takes a curve and turns it to face you: the start of the curve at 0, 0 and the road into it along the block. The
 * simulation doesn't care which way a road points, so everything on the board shares these axes.
 */
import type { Road } from '../../../core/sim';
import { BLOCKS, EVERY, FARTHEST, viewFor, type Block, type Needs, type Shape } from './view';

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
  const { lean, boxes } = layAcross(road, BLOCKS[shape]);
  // A left bend drives in from the left and a right bend from the right, so both turn away from you.
  const turn = (shape === 'tall' ? Math.PI / 2 : curve.left ? 0 : Math.PI) - road.psi[first] - (curve.left ? lean : -lean);
  const turned: Road = { ...road, x: new Float64Array(road.n), y: new Float64Array(road.n), psi: road.psi.map((angle) => angle + turn) };
  for (let i = 0; i < road.n; i++) ({ x: turned.x[i], y: turned.y[i] } = toBoard({ turn, from }, road.x[i], road.y[i]));
  return { road: turned, other: leftHand ? -1 : 1, boxes, left: curve.left, turn, from };
}

/** Run-ups that stay this close to a straight line lie straight along the block, in metres. */
const STRAIGHT = 14;
/** How far back the sign could stand when the best way to lay the road is chosen, in metres. */
const TRIED = [50, 120, 220, 350, 550];

/**
 * A winding road into a curve is turned a little, so that it lies along the block and not across it. Of some turns, this
 * takes the one that keeps the land biggest. Gives the turn toward the inside of the bend, in radians.
 */
function layAcross(road: Road, block: Block): { lean: number; boxes: Float32Array } {
  const straight = boxesFor(road, 0);
  const back = Math.min(straight.length / 4 - 1, Math.round(300 / EVERY)) * 4;
  // How far it strays to either side on the way in, next to the curve itself.
  if (Math.max(-straight[back + 2], straight[back + 3] - straight[3]) < STRAIGHT) return { lean: 0, boxes: straight };
  const ways = TRIED.map((far) => wayOver(road, far));
  let best = { lean: 0, boxes: straight, score: -Infinity };
  for (let lean = -2.4; lean < 2.41; lean += 0.15) {
    const boxes = boxesFor(road, lean);
    const size = TRIED.reduce((sum, far) => sum + Math.log(viewFor(block, { boxes, left: road.curve.left }, far).zoom), 0) / TRIED.length;
    // Coming toward the curve from the near end of the block matters too, and then the curve turning away from you.
    const astray = ways.reduce((sum, way) => sum + 1 - Math.cos(way - lean), 0) / ways.length;
    const score = size - 0.5 * astray - 0.04 * lean ** 2;
    if (score > best.score) best = { lean, boxes, score };
  }
  return best;
}

/** Which way the curve lies from a spot so many metres before it, measured from the way the road runs into it, toward the inside. */
function wayOver({ ds, curve, psi, x, y }: Road, back: number): number {
  const first = Math.round(curve.start / ds);
  const from = Math.max(0, first - Math.round(back / ds));
  const way = Math.atan2(y[first] - y[from], x[first] - x[from]) - psi[first];
  return Math.atan2(Math.sin(way), Math.cos(way)) * (curve.left ? 1 : -1);
}

/** See `Needs`. The curve itself is in every box. */
function boxesFor(road: Road, lean: number): Float32Array {
  const { ds, curve, psi, x, y } = road;
  const first = Math.round(curve.start / ds);
  const side = curve.left ? 1 : -1;
  const [c, s, cl, sl] = [Math.cos(psi[first]), Math.sin(psi[first]), Math.cos(lean), Math.sin(lean)];
  const box = [0, 10, 0, 10];
  const add = (i: number) => {
    const [dx, dy] = [x[i] - x[first], y[i] - y[first]];
    const [along, inside] = [dx * c + dy * s, (dy * c - dx * s) * side];
    const [u, v] = [along * cl + inside * sl, inside * cl - along * sl];
    [box[0], box[1], box[2], box[3]] = [Math.min(box[0], u), Math.max(box[1], u), Math.min(box[2], v), Math.max(box[3], v)];
  };
  const end = Math.min(road.n - 1, Math.round((curve.end + 10) / ds));
  for (let i = first; i <= end && Math.abs(psi[i] - psi[first]) < SHOWN; i++) add(i);
  const count = Math.floor(Math.min(curve.start, FARTHEST) / EVERY) + 1;
  const boxes = new Float32Array(count * 4);
  for (let k = 0, i = first; k < count; k++) {
    for (const to = Math.max(0, first - Math.round((k * EVERY) / ds)); i >= to; i--) add(i);
    boxes.set(box, k * 4);
  }
  return boxes;
}

/** Metres of road added after the last bit we know. */
const MORE = 1400;
/** Curves the added road may begin with, 1 / radius, best first, and for how many metres. */
const BENDS = [0, 1 / 300, -1 / 300, 1 / 150, -1 / 150, 1 / 80, -1 / 80];
const LEAVES = 220;
/** Two parts of a road never come closer than this without touching, in metres. */
const CLEAR = 26;

/**
 * The road we know ends soon after the curve, and a small view shows more land than that. It goes on from there, as
 * straight as it can without crossing the way in.
 */
function carryOn(road: Road): Road {
  const { ds, curve } = road;
  const first = Math.round(curve.start / ds);
  const after = Math.min(road.n - 1, Math.round((curve.end + 15) / ds));
  const wayIn: number[] = [];
  for (let i = Math.max(0, first - Math.round(900 / ds)); i < first; i += Math.max(1, Math.round(12 / ds))) wayIn.push(i);
  const crosses = (x: number, y: number, room: number) => wayIn.some((i) => (road.x[i] - x) ** 2 + (road.y[i] - y) ** 2 < room ** 2);
  // Real roads don't cross themselves. When this one does, the way in was drawn and not measured, so that part isn't kept.
  let keep = road.n - 1;
  for (let i = after; i < road.n; i += 4) {
    if (!crosses(road.x[i], road.y[i], 9)) continue;
    keep = after;
    break;
  }
  const bend = BENDS.find((kappa) => {
    let [x, y, psi] = [road.x[keep], road.y[keep], road.psi[keep]];
    for (let s = 0; s < 900; s += 10) {
      psi += (s < LEAVES ? kappa : 0) * 10;
      [x, y] = [x + Math.cos(psi) * 10, y + Math.sin(psi) * 10];
      if (s > 40 && crosses(x, y, CLEAR)) return false;
    }
    return true;
  }) ?? 0;

  const n = keep + 1 + Math.round(MORE / ds);
  const longer: Road = { ...road, n };
  for (const key of ['x', 'y', 'psi', 'kappa', 'z'] as const) {
    longer[key] = new Float64Array(n);
    longer[key].set(road[key].subarray(0, keep + 1));
  }
  for (let i = keep + 1; i < n; i++) {
    const s = (i - keep) * ds;
    // It eases from the bend it was in to the one it goes on with.
    const eased = Math.max(0, 1 - s / 25) ** 2;
    longer.kappa[i] = road.kappa[keep] * eased + (s < LEAVES ? bend : 0) * (1 - eased);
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
