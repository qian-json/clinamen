/** Height of the snow anywhere on the block, for things that stand on it. */
import { pastEdge, snowHeight } from './land';
import { nearestOnRoad, type Block } from './place';

export interface Heights {
  /** When you already know how far across the road a spot is. */
  on(x: number, y: number, n: number): number;
  at(x: number, y: number): number;
  past(x: number, y: number): number;
}

export function makeHeights(block: Block): Heights {
  const { other } = block;
  const past = (x: number, y: number) => pastEdge(nearestOnRoad(block, x, y).n, other);
  return {
    on: (x, y, n) => snowHeight(x, y, pastEdge(n, other)),
    at: (x, y) => snowHeight(x, y, past(x, y)),
    past,
  };
}
