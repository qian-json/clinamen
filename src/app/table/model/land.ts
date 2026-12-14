/**
 * The shape of the land on the block. The graphics chip and the page both need it: one to draw the ground, the
 * other to stand trees, houses and the sign on it. So the same formula is written twice, side by side.
 *
 * The land zooms while the block stays the same size. Hills that only shrank would turn into noise, so each
 * one is drawn at two sizes that fade into each other, and the block looks as finely made at any zoom.
 */
import type { View } from './view';

/** Half the width of a lane, and the lane beside it. The other lane is on the left where people drive on the right. */
export const HALF = 1.8;
export const OTHER = 3.6;
/** How high the ploughed bank beside a snowy road is, and how much of that is left in summer. */
const BANK = 0.95;
const GREEN = 0.3;
const [START, REACH] = [0.25, 2.6];

const ease = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const swell = (x: number, y: number): number =>
  1.1 * Math.sin(x * 0.071 + 1.3) * Math.cos(y * 0.093 + 0.4) + 0.55 * Math.sin(x * 0.13 - y * 0.17 + 2) + 0.22 * Math.sin(x * 0.31 + y * 0.27);

/**
 * Height of the ground. `x` and `y` are real metres, and `past` is how far it is from the edge of the road on the block.
 * Side streets are painted on it and never shape it. Hills that had to duck under every street would end up as ridges.
 */
export function groundHeight(view: View, x: number, y: number, past: number, snowy: boolean): number {
  if (past <= START) return 0;
  const { near, far, part } = view.grain;
  const hills = swell(x * near, y * near) * (1 - part) + swell(x * far, y * far) * part;
  return BANK * (snowy ? 1 : GREEN) * ease(START, REACH, past) + (hills + 1.5) * view.hills * ease(3, 22, past);
}

export const LAND_GLSL = /* glsl */ `
float swell(vec2 p) {
  return 1.1 * sin(p.x * 0.071 + 1.3) * cos(p.y * 0.093 + 0.4) + 0.55 * sin(p.x * 0.13 - p.y * 0.17 + 2.0) + 0.22 * sin(p.x * 0.31 + p.y * 0.27);
}
/** p in real metres, past and street on the block, snowy from 0 to 1. The bank beside the road opens where a street comes in. */
float groundHeight(vec2 p, float past, float street, float snowy) {
  float hills = mix(swell(p * uGrain.x), swell(p * uGrain.y), uGrain.z);
  float bank = mix(${GREEN}, mix(0.25, 1.0, smoothstep(-0.3, 1.6, street)), snowy);
  return ${BANK} * bank * smoothstep(${START}, ${REACH}, past) + (hills + 1.5) * uHills * smoothstep(3.0, 22.0, past);
}`;
