/** How the board is built and how it stands in front of you. The map uses the same numbers, so the block can rise out of it. */
import type { Angle } from './framing';
import type { Shape } from './view';

/** Board showing around the block, the deeper strip in front for the controls, and how far below the road the table is. */
export const RIM = 3;
export const DECK: Record<Shape, number> = { wide: 18, tall: 38, short: 29 };
export const TABLE = -6.9;

const DEG = Math.PI / 180;
/** Degrees the board is turned and the camera looks down, its angle of view, and how deep the sharp part is. */
const STANDS: Record<Shape, { turn: number; tilt: number; view: number; y: number; sharp: number }> = {
  wide: { turn: 31, tilt: 35, view: 19, y: -10, sharp: 27 },
  tall: { turn: 0, tilt: 47, view: 22, y: -16, sharp: 34 },
  short: { turn: 15, tilt: 40, view: 19, y: -14, sharp: 34 },
};

/** A left bend is seen from its left and a right one from its right, so both come toward you. */
export function angleFor(shape: Shape, left: boolean): Angle {
  const { turn, tilt, view, y, sharp } = STANDS[shape];
  return { x: 0, y, height: 0, turn: turn * DEG * (left ? 1 : -1), tilt: tilt * DEG, view, sharp };
}
