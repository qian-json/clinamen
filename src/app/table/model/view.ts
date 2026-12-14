/**
 * Which part of the land is on the block, and how big. The block, the board and the camera never move. When the
 * answer is farther back, the land gets smaller, the way you'd pull back on a map, so the sign, the curve and
 * everything between them always fit.
 */
import { HALF, OTHER } from './land';

/** `wide` has the road coming in from the side. `tall` is for phones: it runs away from you. */
export type Shape = 'wide' | 'tall';

/** The block's size, and how far the road is from its nearest long edge. All in the board's own units. */
export interface Block {
  shape: Shape;
  width: number;
  depth: number;
}
export const BLOCKS: Record<Shape, Block> = {
  wide: { shape: 'wide', width: 118, depth: 58 },
  tall: { shape: 'tall', width: 58, depth: 98 },
};
const FRONT = { wide: 18, tall: 15 } as const;

/** What a curve needs, in metres: how far it reaches ahead of its start and to the side, and which way it goes. */
export interface Needs {
  ahead: number;
  aside: number;
  left: boolean;
}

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
export function viewFor({ shape, width, depth }: Block, { ahead, aside, left }: Needs, back: number, hills = 0): View {
  const [long, across] = shape === 'wide' ? [width, depth] : [depth, width];
  // The sign walks toward the near end of the block, quickly at first and then less and less.
  const before = 9 + 27 * Math.exp(-back / 110);
  const zoom = Math.min(CLOSEST, (across - FRONT[shape] - AFTER) / aside, (long - before - AFTER) / (ahead + back));
  const spare = long - before - AFTER - (ahead + back) * zoom;
  const along = before + back * zoom + spare * 0.45 - long / 2;
  const out = FRONT[shape] - across / 2;
  const side = left ? 1 : -1;
  const level = Math.max(0, -Math.log2(zoom));
  const near = 2 ** -Math.floor(level);
  return {
    zoom, lane: laneFor(zoom),
    ...(shape === 'wide' ? { x: side * along, y: out } : { x: -side * out, y: along }),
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
