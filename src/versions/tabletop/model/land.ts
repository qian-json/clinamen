/**
 * The shape of the snow. The graphics chip and the page both need it: one to draw the block, the other to
 * put the car, trees and threads on it. So the same formula is written twice, side by side, and
 * everything in it depends only on the spot on the model and how far that spot is past the road.
 */
import { VERGE } from '../../../core/sim';

/** Half the width of a lane, and the lane beside it. The other lane is on the left where people drive on the right. */
export const HALF = 1.8;
export const OTHER = 3.6;
/** Share of the snow's height that a car presses flat. */
export const PRESSED = 0.55;
const BANK = 0.95;
const START = VERGE.shoulder * 0.45;
const REACH = VERGE.shoulder + VERGE.ramp - 0.3;

const ease = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Metres past the edge of the road. Negative on it. `other` is 1 when the second lane is on the left. */
export const pastEdge = (n: number, other: number): number => Math.max(n * other - HALF - OTHER, -n * other - HALF);

/** Height of the snow at a spot on the model, when you know how far it is past the road. */
export function snowHeight(x: number, y: number, past: number): number {
  if (past <= START) return 0;
  const swell =
    1.1 * Math.sin(x * 0.071 + 1.3) * Math.cos(y * 0.093 + 0.4) + 0.55 * Math.sin(x * 0.13 - y * 0.17 + 2) + 0.22 * Math.sin(x * 0.31 + y * 0.27);
  return BANK * ease(START, REACH, past) * (1 + 0.07 * Math.sin(x * 0.43 + y * 0.61)) + (swell + 1.5) * ease(3, 22, past);
}

export const SNOW_GLSL = /* glsl */ `
float pastEdge(float n) { return max(n * uOther - ${(HALF + OTHER).toFixed(2)}, -n * uOther - ${HALF.toFixed(2)}); }
float snowHeight(vec2 p, float past) {
  float swell = 1.1 * sin(p.x * 0.071 + 1.3) * cos(p.y * 0.093 + 0.4) + 0.55 * sin(p.x * 0.13 - p.y * 0.17 + 2.0) + 0.22 * sin(p.x * 0.31 + p.y * 0.27);
  return ${BANK} * smoothstep(${START.toFixed(3)}, ${REACH.toFixed(3)}, past) * (1.0 + 0.07 * sin(p.x * 0.43 + p.y * 0.61)) + (swell + 1.5) * smoothstep(3.0, 22.0, past);
}`;
