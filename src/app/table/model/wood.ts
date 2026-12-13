/** Birch plywood: pale grain on top, glued layers on the cut edges. */
import { MeshStandardMaterial } from 'three';
import { BIRCH } from '../palette';

/** How thick a board is, at toy size. */
export const BOARD = 1.7;

export function makeWood(): MeshStandardMaterial {
  const wood = new MeshStandardMaterial({ color: BIRCH, roughness: 0.62 });
  wood.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWood; varying vec3 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWood = position; vFace = normal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${WOOD}`).replace('#include <color_fragment>', 'diffuseColor.rgb *= woodAt(vWood, vFace);');
  };
  return wood;
}

const WOOD = /* glsl */ `varying vec3 vWood; varying vec3 vFace;
float hash1(float n) { return fract(sin(n) * 43758.5453); }
float wave(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0;
  return mix(mix(hash1(n), hash1(n + 1.0), f.x), mix(hash1(n + 57.0), hash1(n + 58.0), f.x), f.y);
}
vec3 woodAt(vec3 p, vec3 face) {
  if (face.y > 0.5) {
    float bend = wave(p.xz * vec2(0.03, 0.12)) * 5.0;
    float ring = sin((p.z + bend) * 1.5) * 0.5 + 0.5;
    float fibre = wave(p.xz * vec2(0.35, 9.0));
    return vec3(1.0) - vec3(0.05, 0.08, 0.12) * ring - vec3(0.035, 0.05, 0.07) * fibre;
  }
  // Thin sheets glued with the grain turned, so every other layer shows its dark end.
  float layer = p.y / 1.7 * 9.0;
  float dark = step(0.5, fract(layer * 0.5));
  float glue = smoothstep(0.1, 0.0, abs(fract(layer) - 0.5) - 0.42);
  float grain = wave(vec2((p.x + p.z) * (dark > 0.5 ? 6.0 : 0.6), layer * 3.0));
  return mix(vec3(0.98, 0.95, 0.9), vec3(0.66, 0.52, 0.38), dark * 0.85) * (0.9 + 0.14 * grain) * (1.0 - 0.18 * (1.0 - glue));
}`;
