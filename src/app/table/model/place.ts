/**
 * Cuts a block of land around a curve and turns it to face you. The simulation doesn't care which way a
 * road points, so the road itself is turned and moved until the block sits square around 0, 0. After that,
 * everything on the page shares one set of axes.
 *
 * Road that doesn't fit on the block comes as extra pieces, like toy track. They follow the road back from
 * the edge of the block, as many as the answer needs. When that would be a very long row, some road is left
 * out and the last piece stands a little apart, the way map makers cut a long map.
 */
import { roadLength, type Road } from '../../../core/sim';
import { HALF, OTHER } from './land';

/** `wide` has the car coming in from the side. `tall` is for phones: it drives away from you. */
export type Shape = 'wide' | 'tall';

export interface Block {
  road: Road;
  /** Size of the block in metres, across the screen and away from you. */
  width: number;
  depth: number;
  shape: Shape;
  /** How much bigger this block is than the toy one. The board and its controls grow with it. */
  scale: number;
  /** 1 when the second lane is on the left, -1 when it's on the right. */
  other: number;
  /** Where the road comes onto the block: metres along the road, and the spot itself. */
  entry: number;
  x: number;
  y: number;
  /** Length of one extra piece, how far it reaches to the right and left of the lane, and how many there's road for. */
  piece: number;
  reach: [number, number];
  most: number;
}

/** The extra road on the table: so many pieces joined to the block, and whether one more stands apart after a gap. */
export interface Laid {
  joined: number;
  apart: boolean;
}

/** Road on the toy block before the curve, and how far the near edge of the block is from it. */
const LEAD = 42;
const FRONT = { wide: 17, tall: 10 } as const;
const LONG = 82;
const SHORT = 55;
/** Wide real curves get a bigger block, up to a point where the car would get too small to hold. */
const BIGGEST = 2;
const REAL_LEAD = 24;
const PIECE = 30;
/** How wide the gap is before a piece that stands apart. */
const GAP = 12;
const MOST = 10;
/** Snow on a piece, past the edge of the road. */
const VERGE = 6.5;

export function cutBlock(road: Road, shape: Shape, real: boolean, leftHand: boolean): Block {
  const { curve } = road;
  const at = (s: number) => Math.max(0, Math.min(road.n - 1, Math.round(s / road.ds)));
  const first = at(curve.start - (real ? REAL_LEAD : LEAD));
  const entry = { x: road.x[first], y: road.y[first], psi: road.psi[first] };
  // A left bend drives in from the left and a right bend from the right, so both turn away from you.
  const turn = (shape === 'tall' ? Math.PI / 2 : curve.left ? 0 : Math.PI) - entry.psi;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];

  const turned: Road = { ...road, x: new Float64Array(road.n), y: new Float64Array(road.n), psi: road.psi.map((angle) => angle + turn) };
  for (let i = 0; i < road.n; i++) {
    const [x, y] = [road.x[i] - entry.x, road.y[i] - entry.y];
    turned.x[i] = x * cos - y * sin;
    turned.y[i] = x * sin + y * cos;
  }

  // Big enough to show the curve turn, and the straight line a car takes when it doesn't.
  const reach = { x: 0, y: 0 };
  for (let i = first; real && i <= at(curve.end + 12); i++) {
    reach.x = Math.max(reach.x, Math.abs(turned.x[i]));
    reach.y = Math.max(reach.y, Math.abs(turned.y[i]));
  }
  const [ahead, aside] = shape === 'tall' ? [reach.y, reach.x] : [reach.x, reach.y];
  const scale = Math.min(BIGGEST, Math.max(1, Math.min((ahead + 14) / LONG, 1.1 * (aside + 30) / SHORT)));
  const width = scale * (shape === 'wide' ? LONG : SHORT);
  const depth = scale * (shape === 'wide' ? SHORT : LONG);
  const side = curve.left ? -1 : 1;
  const to = shape === 'wide' ? { x: (side * width) / 2, y: FRONT.wide * Math.min(1.3, scale) - depth / 2 } : { x: -side * (width / 2 - FRONT.tall * scale), y: -depth / 2 };
  for (let i = 0; i < road.n; i++) {
    turned.x[i] += to.x;
    turned.y[i] += to.y;
  }

  const other = leftHand ? -1 : 1;
  const verge = VERGE * Math.sqrt(scale);
  const block: Block = {
    road: turned, width, depth, shape, scale, other, entry: first * road.ds, ...to, piece: PIECE * scale,
    reach: other > 0 ? [-HALF - verge, HALF + OTHER + verge] : [-HALF - OTHER - verge, HALF + verge], most: 0,
  };
  while (block.most < MOST && roomFor(block, block.most)) block.most++;
  return block;
}

/** Is there road for one more piece, and does it stay clear of the block? */
function roomFor(block: Block, index: number): boolean {
  const { road, entry, piece } = block;
  const [from, to] = [entry - (index + 1) * piece, entry - index * piece - 10];
  if (from < 0) return false;
  for (let s = from; s < to; s += 5) if (onBlock(block, road.x[Math.round(s / road.ds)], road.y[Math.round(s / road.ds)], -10)) return false;
  return true;
}

/** Is this spot on the block, at least `margin` metres from the edge? */
export const onBlock = ({ width, depth }: Block, x: number, y: number, margin = 0): boolean =>
  Math.abs(x) <= width / 2 - margin && Math.abs(y) <= depth / 2 - margin;

/** Is this spot on one of the first `pieces` extra pieces? `s` and `n` are metres along and across the road. */
export const onPieces = ({ entry, piece, reach }: Block, pieces: number, s: number, n: number, margin = 0): boolean =>
  s <= entry + margin + 1 && s >= entry - pieces * piece + margin && n >= reach[0] + margin && n <= reach[1] - margin;

/** How far a piece moves away along the road when it stands apart. */
export function stepAside(block: Block, index: number): { x: number; y: number } {
  const { psi } = spotAt(block, block.entry - index * block.piece);
  return { x: -Math.cos(psi) * GAP * block.scale, y: -Math.sin(psi) * GAP * block.scale };
}

/** The same spot as spotAt, where it really is on the table: moved along when it's on a piece that stands apart. */
export function spotOn(block: Block, { joined, apart }: Laid, s: number, n = 0): { x: number; y: number; psi: number } {
  const spot = spotAt(block, s, n);
  if (!apart || s >= block.entry - joined * block.piece) return spot;
  const { x, y } = stepAside(block, joined);
  return { ...spot, x: spot.x + x, y: spot.y + y };
}

/** The spot so many metres along the road, and `n` to the left of the middle of the lane. */
export function spotAt({ road }: Block, s: number, n = 0): { x: number; y: number; psi: number } {
  const i = Math.max(0, Math.min(road.n - 1, Math.round(s / road.ds)));
  return { x: road.x[i] - n * Math.sin(road.psi[i]), y: road.y[i] + n * Math.cos(road.psi[i]), psi: road.psi[i] };
}

/** Nearest spot on the road to a point, looking along the part that's on the block. */
export function nearestOnRoad({ road, entry }: Block, x: number, y: number): { s: number; n: number; distance: number } {
  let [best, nearest] = [0, Infinity];
  const last = Math.min(road.n - 1, Math.round((road.curve.start + 320) / road.ds));
  for (let i = Math.max(0, Math.round((entry - 60) / road.ds)); i <= last; i++) {
    const d = (road.x[i] - x) ** 2 + (road.y[i] - y) ** 2;
    if (d < nearest) [best, nearest] = [i, d];
  }
  const across = -(x - road.x[best]) * Math.sin(road.psi[best]) + (y - road.y[best]) * Math.cos(road.psi[best]);
  const along = (x - road.x[best]) * Math.cos(road.psi[best]) + (y - road.y[best]) * Math.sin(road.psi[best]);
  const distance = Math.sqrt(nearest);
  return { s: Math.min(roadLength(road), best * road.ds + along), n: distance < 30 ? across : Math.sign(across || 1) * distance, distance };
}
