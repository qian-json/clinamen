/**
 * What packed snow, ice, paint and the cut sides look like. The block reads where the road is from a
 * picture of it. An extra piece follows the road, so each corner of it already knows.
 */
import { Color, MeshStandardMaterial, Vector2, Vector3, Vector4, type IUniform } from 'three';
import { COBALT, RED, SNOW } from '../palette';
import { MARGIN, type Field } from './field';
import { PRESSED, SNOW_GLSL } from './land';
import { NOISE_GLSL, noiseUniform } from './noise';
import type { Block } from './place';

/** How thick the toy block is under the road. */
export const THICK = 5.2;

/** Settings shared by every piece of snow on the table. */
export function surfaceUniforms(field: Field): Record<string, IUniform> {
  return {
    uField: { value: field.road.texture },
    uTrail: { value: field.trail.texture },
    uLongTrail: { value: field.longTrail.texture },
    uNoise: noiseUniform,
    uSize: { value: new Vector2() },
    /** Extra pieces: where they end, how long they are together, and their middle and width across the road. */
    uLong: { value: new Vector4(0, 1, 0, 1) },
    uOther: { value: 1 },
    uLost: { value: new Vector3(1e4, 1e4, 1e4) },
    /** Where the blue line for the last chance goes. */
    uMark: { value: 1e4 },
    /** The car, and how far around it the red paint stays away. */
    uCar: { value: new Vector3(0, 0, 4) },
    uGrip: { value: 0.12 },
    uScale: { value: 1 },
    uMelt: { value: 0 },
    uRed: { value: new Color(RED) },
    uBlue: { value: new Color(COBALT) },
    uSnow: { value: new Color(SNOW) },
  };
}

export function fitSurface(own: Record<string, IUniform>, block: Block, long: [number, number]): void {
  own.uSize.value.set(block.width, block.depth);
  own.uOther.value = block.other;
  own.uScale.value = block.scale;
  const [right, left] = block.reach;
  own.uLong.value.set(long[0], long[1], (right + left) / 2, left - right);
}

const size = `(uSize + ${(MARGIN * 2).toFixed(1)})`;
/** `follows` is for pieces that follow the road. */
const shared = (follows: boolean): string => /* glsl */ `
uniform sampler2D uField, uTrail, uLongTrail;
uniform vec2 uSize;
uniform vec4 uLong;
uniform float uOther, uScale;
varying vec2 vSpot;
${SNOW_GLSL}
${follows ? /* glsl */ `varying vec2 vRoad, vWay;
vec2 fieldAt(vec2 p) { vec2 d = p - vSpot; return vRoad + vec2(dot(d, vec2(-vWay.y, vWay.x)), dot(d, vWay)); }
vec2 trailAt(vec2 p) { vec2 at = fieldAt(p); return texture2D(uLongTrail, vec2((at.y - uLong.x) / uLong.y, (at.x - uLong.z) / uLong.w + 0.5)).rg; }`
    : /* glsl */ `vec2 fieldAt(vec2 p) { return texture2D(uField, p / ${size} + 0.5).rg; }
vec2 trailAt(vec2 p) { return texture2D(uTrail, p / ${size} + 0.5).rg; }`}
float landAt(vec2 p) {
  float h = snowHeight(p, pastEdge(fieldAt(p).x));
  return h * (1.0 - ${PRESSED} * trailAt(p).x);
}`;
const corner = (follows: boolean): string => (follows ? 'attribute vec2 road, way;' : '');
const spot = (follows: boolean): string => `vSpot = vec2(position.x, -position.z); ${follows ? 'vRoad = road; vWay = way;' : ''}`;

export function topMaterial(own: Record<string, IUniform>, follows: boolean): MeshStandardMaterial {
  const top = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  top.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${corner(follows)}\n${shared(follows)}`)
      .replace('#include <begin_vertex>', `${spot(follows)}\nvec3 transformed = vec3(position.x, landAt(vSpot), position.z);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${shared(follows)}\n${SURFACE}`)
      .replace('#include <color_fragment>', 'Surface surface = surfaceAt(vSpot);\ndiffuseColor.rgb = surface.colour;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = surface.rough;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(surface.normal, 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        // Snow passes light on inside itself, so its shade is never grey. Ice throws back more of the room.
        reflectedLight.indirectDiffuse += surface.snow * vec3(0.010, 0.032, 0.062);
        reflectedLight.indirectSpecular *= 1.0 + surface.ice * 1.5;
        // Looking into the lamp, ice would go plain white and hide the road. Let it glint and stop there.
        reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.16));`);
  };
  top.customProgramCacheKey = () => `top ${follows}`;
  return top;
}

export function sideMaterial(own: Record<string, IUniform>, follows: boolean): MeshStandardMaterial {
  const side = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  side.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${corner(follows)}\n${shared(follows)}\nvarying float vTop, vHigh;`)
      .replace('#include <begin_vertex>', /* glsl */ `
        ${spot(follows)}
        vTop = landAt(vSpot);
        vHigh = mix(-${THICK.toFixed(1)} * uScale, vTop, position.y);
        vec3 transformed = vec3(position.x, vHigh, position.z);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${shared(follows)}\nuniform vec3 uSnow; uniform float uMelt; varying float vTop, vHigh;\n${CUT}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = cutAt(vSpot, vHigh, vTop);')
      // The end that faces the lamp would go plain white, and the layers are the point of it.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= 0.4;');
  };
  side.customProgramCacheKey = () => `side ${follows}`;
  return side;
}

/** What the top looks like at one spot. */
const SURFACE = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uLost, uCar;
uniform float uGrip, uMelt, uMark;
uniform vec3 uRed, uBlue, uSnow;
struct Surface { vec3 colour, normal; float rough, snow, ice; };

/** A line of a given width, drawn no thinner than a pixel and fainter instead. */
float line(float d, float width) {
  float w = max(fwidth(d), 1e-4);
  return clamp((width * 0.5 - abs(d)) / w + 0.5, 0.0, 1.0) * min(1.0, width / w);
}
float over(float edge, float d) { return clamp((d - edge) / max(fwidth(d), 1e-4) + 0.5, 0.0, 1.0); }

/** Hairline cracks in the ice: the straight lines between the nearest two of some scattered spots. */
float cracks(vec2 p, float pixel) {
  vec2 cell = floor(p), f = p - cell;
  float near = 9.0, next = 9.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
    vec2 at = vec2(float(i), float(j));
    vec2 d = at + texelFetch(uNoise, ivec2(mod(cell + at, 256.0)), 0).rg - f;
    float far = dot(d, d);
    if (far < near) { next = near; near = far; } else next = min(next, far);
  }
  float edge = sqrt(next) - sqrt(near);
  return smoothstep(0.012 + pixel * 1.4, 0.0, edge) * min(1.0, 0.03 / pixel);
}

Surface surfaceAt(vec2 p) {
  vec2 road = fieldAt(p);
  vec2 marks = trailAt(p);
  float n = road.x, s = road.y, past = pastEdge(n);
  float e = 0.28;
  vec2 slope = vec2(landAt(p + vec2(e, 0)) - landAt(p - vec2(e, 0)), landAt(p + vec2(0, e)) - landAt(p - vec2(0, e))) / (2.0 * e);

  float rough = grains(p * 2.3).r * 0.6 + grains(p * 7.0).g * 0.4;
  float patches = grain(p * 0.35) * 0.65 + grains(p * 1.1).b * 0.35;
  float onSnow = smoothstep(-0.25, 0.35, past + (patches - 0.5) * 0.7);

  // The road. Glare ice is dark, glossy and cracked, colder ice is paler, and grip brings the dry road through.
  float bare = smoothstep(0.28, 0.6, uGrip);
  float cold = smoothstep(0.07, 0.16, uGrip);
  float cloud = grain(vec2(s * 0.13, n * 0.36)) * 0.7 + grain(p * 0.9) * 0.3;
  vec3 ice = mix(vec3(0.030, 0.085, 0.135), vec3(0.17, 0.33, 0.43), smoothstep(0.15, 0.85, cloud) * (0.55 + 0.35 * cold));
  float pixel = length(fwidth(p));
  if (past < 0.4 && bare < 1.0) {
    vec2 bent = p + (grains(p * 0.7).rg - 0.5) * 0.5;
    float broken = cracks(bent * 0.30, pixel * 0.30) * smoothstep(0.40, 0.62, grain(p * 0.17 + 5.0));
    broken = max(broken, 0.6 * cracks(bent * 0.85 + 7.0, pixel * 0.85) * smoothstep(0.55, 0.72, grain(p * 0.26)));
    ice = mix(ice, vec3(0.74, 0.88, 0.95), broken * (0.45 + 0.35 * cold));
  }
  // Snow the wind drags across it, in long thin wisps that follow the road.
  float wisp = grain(vec2(s * 0.16 + n * 0.22, n * 1.9 + sin(s * 0.11) * 1.4)) * 0.84 + grain(vec2(s * 0.4, n * 4.0)) * 0.16;
  wisp = smoothstep(0.56, 0.86, wisp) * (0.25 + 0.75 * cold);
  ice = mix(ice, vec3(0.80, 0.87, 0.92), wisp * 0.75);
  vec3 dry = vec3(0.085, 0.095, 0.11) * (0.9 + 0.25 * rough);
  vec3 tarmac = mix(ice, dry, bare);
  float worn = 0.75 + 0.25 * rough;
  float middle = n * uOther - ${(1.8).toFixed(1)};
  float yellow = max(line(middle - 0.16, 0.14), line(middle + 0.16, 0.14));
  float white = max(line(n * uOther + 1.68, 0.16), line(n * uOther - 5.28, 0.16));
  float shine = mix(0.07 + 0.07 * cold + 0.6 * wisp, 0.85, bare);

  // Paint on the lane that can't be saved any more: stripes where we looked and found nothing, solid where
  // it's proven. It keeps clear of the car, so the car never sits red on red.
  float inLane = over(-1.5, -abs(n)) * over(uLost.x, s) * over(-uLost.z, -s) * smoothstep(uCar.z - 0.5, uCar.z + 0.5, distance(p, uCar.xy));
  float stripes = over(0.0, sin((s + n) * 3.6 / uScale) * 0.5);
  float lost = inLane * mix(stripes, 1.0, over(uLost.y, s));
  tarmac = mix(tarmac, uRed * (0.94 + 0.12 * rough), lost * 0.97);
  float mark = over(-1.72, -abs(n)) * line(s - uMark, 0.55 * uScale);
  tarmac = mix(tarmac, uBlue, mark);
  shine = mix(shine, 0.45, max(lost, mark));
  tarmac = mix(tarmac, vec3(0.78, 0.52, 0.06), yellow * worn * 0.92);
  tarmac = mix(tarmac, vec3(0.86, 0.9, 0.93), white * worn * 0.95);
  tarmac = mix(tarmac, mix(tarmac * 0.4, vec3(0.9), 0.14), marks.y * 0.6);

  vec3 snow = uSnow * (0.86 + 0.07 * rough + 0.05 * patches);
  snow = mix(snow, snow * vec3(0.70, 0.82, 0.93), max(marks.x * 0.35, marks.y * 0.75));
  vec3 grass = mix(vec3(0.26, 0.38, 0.12), vec3(0.42, 0.52, 0.2), rough) * (0.85 + 0.3 * patches);
  float melted = smoothstep(0.0, 0.25, uMelt * 1.25 - patches - 0.12 * (1.0 - smoothstep(0.0, 3.0, past)));
  snow = mix(snow, grass, melted);

  // A little roughness in the snow, so the light has something to catch.
  slope += onSnow * (grains(p * 5.0).rg - 0.5) * 0.17;
  slope += onSnow * (grains(p * 1.7).ba - 0.5) * 0.15;

  Surface o;
  o.colour = mix(tarmac, snow, onSnow);
  o.normal = normalize(vec3(-slope.x, 1.0, slope.y));
  o.rough = mix(shine, 0.92, onSnow);
  o.snow = onSnow * (1.0 - melted);
  o.ice = (1.0 - onSnow) * (1.0 - bare) * (1.0 - lost) * (1.0 - wisp);
  return o;
}`;

/** The cut sides: layers of packed snow, and the road sliced through like a cake. */
const CUT = /* glsl */ `${NOISE_GLSL}
vec3 cutAt(vec2 p, float high, float top) {
  float along = p.x + p.y;
  // The layers are as thick as the block is big.
  high /= uScale;
  float deep = top / uScale - high;
  float wave = 0.18 * sin(along * 0.11) + 0.1 * sin(along * 0.37 + 1.0);
  float layer = grain(vec2(along * 0.12, (high + wave) * 2.6)) * 0.6 + grain(vec2(along * 0.9, (high + wave) * 7.0)) * 0.4;
  vec3 colour = uSnow * mix(vec3(0.80, 0.89, 0.96), vec3(1.0), smoothstep(0.25, 0.75, layer));
  // Light gets a little way into packed snow before it turns blue.
  colour *= mix(vec3(1.06), vec3(0.80, 0.91, 1.0), smoothstep(0.0, 2.4, deep));
  // Packed earth under the snow.
  float earth = smoothstep(-2.75, -2.95, high + wave * 1.6);
  vec3 soil = vec3(0.20, 0.14, 0.10) * (0.8 + 0.4 * layer);
  colour = mix(colour, soil, earth);
  colour = mix(colour, mix(vec3(0.33, 0.45, 0.17), soil, smoothstep(0.25, 0.8, deep)), uMelt * (1.0 - earth));
  float past = pastEdge(fieldAt(p).x);
  float under = 1.0 - smoothstep(-0.02, 0.02, past - 0.3 - max(0.0, deep - 0.55) * 0.7);
  vec3 gravel = mix(vec3(0.34, 0.34, 0.33), vec3(0.6, 0.59, 0.56), smoothstep(0.3, 0.7, grain(vec2(along * 7.0, high * 7.0))));
  vec3 slab = deep < 0.22 ? vec3(0.42, 0.66, 0.78) : deep < 0.7 ? vec3(0.07, 0.08, 0.09) : gravel;
  colour = mix(colour, slab, under * step(deep, 1.75));
  // It gets darker where it meets the wood.
  colour *= mix(0.62, 1.0, smoothstep(-${THICK.toFixed(1)}, -${(THICK - 1.1).toFixed(1)}, high));
  // Light from the room reaches the cut sides even though the lamp is behind them.
  return colour * 1.5;
}`;
