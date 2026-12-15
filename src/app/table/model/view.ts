/**
 * Which part of the land is on the block, and how big. The block, the board and the camera never move. When the
 * answer is farther back, the land gets smaller, the way you'd pull back on a map, so the sign, the curve and
 * everything between them always fit, however the road winds on the way.
 */
import { HALF, OTHER } from './land';

/** `wide` has the road coming in from the side. `tall` is for phones: it runs away from you. `short` is a phone on its side. */
export type Shape = 'wide' | 'tall' | 'short';
/** Windows lower than this get bigger controls and a narrower block, in pixels. */
const LOW = 520;
/** Windows taller than this, for their width, get the upright block. Near-square ones keep the wide block with the words under it. */
const UPRIGHT = 1.3;
export const shapeFor = (width: number, height: number): Shape => (height > width * UPRIGHT ? 'tall' : height < LOW ? 'short' : 'wide');

/** The block's size. All in the board's own units. */
export interface Block {
  shape: Shape;
  width: number;
  depth: number;
}
export const BLOCKS: Record<Shape, Block> = {
  wide: { shape: 'wide', width: 118, depth: 58 },
  tall: { shape: 'tall', width: 58, depth: 98 },
  short: { shape: 'short', width: 118, depth: 48 },
};
/** From the near edge of the block to a straight road, so there's land on both sides of it. */
const FRONT = { wide: 18, tall: 15, short: 15 } as const;

/**
 * The room the road needs, in metres from the start of the curve. For every few metres farther back that the sign could
 * stand: the least and most it reaches along the block, and the least and most across it, toward the inside of the bend.
 */
export interface Needs {
  boxes: Float32Array;
  left: boolean;
}
/** Metres between two boxes, and how far back they go. */
export const EVERY = 5;
export const FARTHEST = 1500;

export interface View {
  /** Board units for every metre of land, and for every metre of road width, which is drawn wider so it stays a road. */
  zoom: number;
  lane: number;
  /** Where the start of the curve lies on the block. */
  x: number;
  y: number;
  /** The two sizes hills and grass are drawn at, in units per metre, and how far it is from the first to the second. */
  grain: { near: number; far: number; part: number };
  /** How high the hills are, from 0 to a bit more than 1. */
  hills: number;
}

/** Never closer than this, or a tight bend would be a lot of road and no land. */
const CLOSEST = 1.05;
/** Room past the curve, and past its outside edge. */
const AFTER = 11;

/** The view with the sign `back` metres before the curve. It changes smoothly with `back`. */
export function viewFor({ shape, width, depth }: Block, { boxes, left }: Needs, back: number, hills = 0): View {
  const [long, across] = shape === 'tall' ? [depth, width] : [width, depth];
  const at = Math.min(boxes.length / 4 - 1.001, Math.max(0, back / EVERY));
  const k = Math.floor(at);
  const side4 = (i: number) => boxes[k * 4 + i] + (boxes[k * 4 + 4 + i] - boxes[k * 4 + i]) * (at - k);
  const [u0, u1, v0, v1] = [side4(0), side4(1), side4(2), side4(3)];

  // The sign walks toward the near end of the block, quickly at first and then less and less.
  const before = 9 + 27 * Math.exp(-back / 110);
  // A road that winds to both sides goes through the middle.
  const winding = Math.min(1, (-2 * v0) / Math.max(1, v1 - v0));
  const front = FRONT[shape] * (1 - 0.35 * winding);
  const zoom = Math.min(CLOSEST, (across - front - AFTER) / (v1 - v0), (long - before - AFTER) / (u1 - u0));
  const [spareU, spareV] = [long - before - AFTER - (u1 - u0) * zoom, across - front - AFTER - (v1 - v0) * zoom];
  const u = before + spareU * 0.45 - long / 2 - u0 * zoom;
  const v = front + spareV * 0.5 * winding - across / 2 - v0 * zoom;
  const side = left ? 1 : -1;
  const level = Math.max(0, -Math.log2(zoom));
  const near = 2 ** -Math.floor(level);
  return {
    zoom, lane: laneFor(zoom),
    ...(shape === 'tall' ? { x: -side * v, y: u } : { x: side * u, y: v }),
    grain: { near, far: near / 2, part: level - Math.floor(level) },
    hills,
  };
}

const laneFor = (zoom: number): number => Math.min(1, 1.02 * Math.sqrt(zoom));

/** How far something beside the road moves out to make room for the wider road, in board units. `n` is metres left of the lane. */
export const roomMade = ({ zoom, lane }: View, n: number, other: number): number =>
  (n * other > HALF ? HALF + OTHER : HALF) * (lane - zoom);

/** Board units past the edge of the road for a spot `n` metres to the left of the middle of the lane. Negative on it. */
export const pastEdge = ({ zoom, lane }: View, n: number, other: number): number =>
  Math.max(n * other * zoom - (HALF + OTHER) * lane, -n * other * zoom - HALF * lane);
