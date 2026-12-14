/**
 * Where the map's camera has to be for the table to take a piece of land out of it. The block rises from a spot in the
 * window, small and seen from nearly overhead. Standing here, the map shows the same curve in the same place, as big
 * and turned the same way, so it reads as one piece of ground. The numbers match model.ts and board.ts in the table.
 */
import { flatGrid, toUnits } from '../../core/road/geo';
import { toRoad, type RealCurve } from '../../core/road';
import { approachTo } from '../drive/approach';
import { cutOut } from '../table/model/cut';
import { fit, type Angle } from '../table/model/framing';
import { BLOCKS, viewFor } from '../table/model/view';
import type { Pose } from './eye';

/** How steeply the block is seen at first, how much farther off it is than later, and how much of the final turn it already has. */
const HIGH = { tilt: 1.45, away: 5, turn: 0.5 } as const;
/** Board showing around the block, the strip in front with the controls, and how far down the board is. */
const RIM = 3;
const DECK = { wide: 18, tall: 38 } as const;
const DOWN = -6.9;
const DEG = Math.PI / 180;

/**
 * The camera as the block lies in the map at 0, and where it's heading as the block grows toward 1. `back` is how far
 * before the curve the sign will stand, in metres. Null for a curve that doesn't say where it is.
 */
export function liftFor(curve: RealCurve, back: number, width: number, height: number): ((part: number) => Pose) | null {
  if (!curve.at) return null;
  const shape = height > width ? 'tall' : 'wide';
  const block = BLOCKS[shape];
  const real = toRoad(curve);
  const road = approachTo(real);
  const cut = cutOut(road, shape, !!curve.leftHand);
  const view = viewFor(block, cut, back);

  const wide = shape === 'wide';
  const angle: Angle = { x: 0, y: wide ? -10 : -16, height: 0, turn: wide ? 31 * DEG * (cut.left ? 1 : -1) : 0, tilt: (wide ? 35 : 47) * DEG, view: wide ? 19 : 22, sharp: 1 };
  const [side, near, far] = [block.width / 2 + RIM, -block.depth / 2 - DECK[shape], block.depth / 2 + RIM];
  const home = fit(angle, [[-side, near, DOWN], [side, near, DOWN], [-side, far, DOWN], [side, far, DOWN]], [0.012, 0.07, 0.988, wide ? 0.985 : 0.78], width / height);

  // Board units in the window right now, turned into metres on the ground. The map has a lens of its own.
  const FOV = 30;
  const metres = (away: number) => (away * Math.tan((angle.view / 2) * DEG)) / Math.tan((FOV / 2) * DEG) / view.zoom;

  // The start of the curve is the spot that stays put. The curve's own place is its middle.
  const { start, end } = real.curve;
  const [first, middle] = [start, (start + end) / 2].map((s) => Math.min(real.n - 1, Math.round(s / real.ds)));
  const at = toUnits(flatGrid(curve.at).toLatLon({ x: real.x[first] - real.x[middle], y: real.y[first] - real.y[middle] }));

  return (part) => {
    const mix = (a: number, b: number) => a + (b - a) * part;
    const turn = mix(home.turn * HIGH.turn, home.turn);
    return { ...at, distance: metres(home.away * mix(HIGH.away, 1)), tilt: 90 - mix(HIGH.tilt, home.tilt) / DEG, bearing: (turn + cut.turn) / DEG, fov: FOV };
  };
}
