import {
  Color, Matrix4, ShaderMaterial, Vector2, Vector3, Vector4, type IUniform, type ShaderMaterialParameters, type Texture,
} from 'three';
import type { Light } from './looks';
import { makeCarSize, type CarSize } from './carSize';
import type { Cover } from './place';
import type { Noise } from './textures';

/**
 * The light every surface shares. All materials in the world point at the same uniform objects, so
 * a change of look or a moving car is written once and seen everywhere.
 */
export type Uniforms = Record<string, IUniform>;

export interface Shade {
  uniforms: Uniforms;
  /** The light of the moment, and what lies on the ground and grows on the trees. */
  apply(light: Light, cover: Cover): void;
  /** `lightOnce`: the light rules are for the vertex shader too, for small things that get one colour each. */
  material(p: ShaderMaterialParameters & { own?: Uniforms; lightOnce?: boolean }): ShaderMaterial;
}

export function makeShade(noise: Noise, empty: Texture, low: boolean, car: CarSize = makeCarSize()): Shade {
  const uniforms: Uniforms = {
    uTime: { value: 0 },
    /** The moment of the drive being shown. */
    uNow: { value: 1e8 },
    /** How far the wind has carried the air so far. */
    uBlown: { value: new Vector3() },
    uScreen: { value: new Vector2(1, 1) },
    uRatio: { value: 1 },
    uGrip: { value: 0.12 },
    uTrailShade: { value: 0 },
    /** How much snow lies, how soaked everything is, and whether the road is gravel. 0 to 1. */
    uWinter: { value: 1 },
    uWet: { value: 0 },
    uGravel: { value: 0 },
    uGrass: { value: new Color() },
    uGrassDark: { value: new Color() },
    uNeedle: { value: new Color() },
    uNeedleDark: { value: new Color() },
    uLeaf: { value: new Color() },
    uLeafDark: { value: new Color() },
    uDust: { value: new Color() },
    uPuff: { value: new Vector4(1, 1, 1, 0) },
    /** How dry the country is, and how high the hills on the horizon are. 0 to 1. */
    uDry: { value: 0 },
    uHills: { value: 1 },
    /** 1 when the ground has the shape of the real land, so steep places are rock. */
    uReal: { value: 0 },
    uStones: { value: noise.stones },
    uBlades: { value: noise.blades },
    uNoise: { value: noise.noise },
    uBumps: { value: noise.bumps },
    uZenith: { value: new Color() },
    uSky: { value: new Color() },
    uHorizon: { value: new Color() },
    uGlow: { value: new Color() },
    uGlowDir: { value: new Vector3(1, 0, 0) },
    uGlowShape: { value: new Vector2() },
    uKey: { value: new Color() },
    uKeyDir: { value: new Vector3(0, 1, 0) },
    uAmbient: { value: new Color() },
    uFogColor: { value: new Color() },
    uFog: { value: new Vector2() },
    uStars: { value: 0 },
    uClouds: { value: 0 },
    /** Big clouds: how much of the sky they cover, and how dark they are underneath. */
    uHeaps: { value: new Vector2() },
    uGlitter: { value: 0 },
    uDrift: { value: new Vector3() },
    uWindows: { value: 0 },
    uHouse: { value: new Vector3(0, -1000, 0) },
    uShadowMap: { value: empty },
    uShadowMatrix: { value: new Matrix4() },
    uShadowShape: { value: new Vector2(1, 1) },
    uShadowOn: { value: 0 },
    uCar: { value: new Vector4(0, -1000, 0, 0) },
    uCarDir: { value: new Vector2(1, 0) },
    uLamps: { value: new Vector3() },
    ...car.uniforms,
  };
  const header = /* glsl */ `${low ? '#define LOW' : ''}\n${LIGHTING}\n`;

  return {
    uniforms,
    apply(light, cover) {
      const u = uniforms, n = light.n;
      u.uZenith.value.copy(light.zenith);
      u.uSky.value.copy(light.sky);
      u.uHorizon.value.copy(light.horizon);
      u.uGlow.value.copy(light.glow);
      u.uGlowDir.value.copy(light.glowDir);
      u.uGlowShape.value.set(n.glowTight, n.glowLow);
      u.uKey.value.copy(light.key);
      u.uKeyDir.value.copy(light.keyDir);
      u.uAmbient.value.copy(light.ambient);
      u.uFogColor.value.copy(light.fogColor);
      u.uFog.value.set(n.fog, n.fogOwn);
      u.uStars.value = n.stars;
      u.uClouds.value = n.clouds;
      u.uHeaps.value.set(n.heaps, n.heapsDark);
      u.uGlitter.value = n.glitter;
      u.uWindows.value = n.windows;
      u.uTrailShade.value = n.trailShade;
      u.uWinter.value = cover.winter;
      u.uWet.value = cover.wet;
      u.uGravel.value = cover.gravel;
      u.uGrass.value.copy(cover.grass);
      u.uGrassDark.value.copy(cover.grassDark);
      u.uNeedle.value.copy(cover.needle);
      u.uNeedleDark.value.copy(cover.needleDark);
      u.uLeaf.value.copy(cover.leaf);
      u.uLeafDark.value.copy(cover.leafDark);
      u.uDust.value.copy(cover.dust);
      u.uPuff.value.copy(cover.puff);
    },
    material({ own, lightOnce, vertexShader, fragmentShader, ...rest }) {
      return new ShaderMaterial({
        ...rest,
        uniforms: { ...uniforms, ...own },
        vertexShader: lightOnce ? header + vertexShader! : vertexShader!,
        fragmentShader: header + fragmentShader!,
      });
    },
  };
}

export const LIGHTING = /* glsl */ `
uniform float uTime;
uniform sampler2D uNoise, uBumps, uShadowMap;
uniform vec3 uZenith, uSky, uHorizon, uGlow, uGlowDir, uKey, uKeyDir, uAmbient, uFogColor, uDrift, uHouse, uLamps;
uniform vec2 uGlowShape, uFog, uCarDir, uShadowShape;
uniform vec4 uCar, uBody, uRoof; // the last two: middle, half length, half width and top
uniform vec3 uHead, uTail; // how far ahead or behind, how high, and how far to each side
uniform float uStars, uClouds, uWindows, uShadowOn, uWinter, uWet, uGravel;
uniform mat4 uShadowMatrix;

vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uSky, 1.0 - exp(-h * 6.5));
  c = mix(c, uZenith, smoothstep(0.06, 0.85, h));
  float side = 0.5 + 0.5 * dot(d.xz, uGlowDir.xz);
  return c + uGlow * pow(side, uGlowShape.x) * exp(-h * uGlowShape.y);
}

// Haze thins out with height, so valleys fill up and hilltops stay clear.
const float THIN = 1.0 / 90.0;
float hazeAmount(vec3 p) {
  vec3 v = p - cameraPosition;
  float a = max(cameraPosition.y, 0.0) * THIN, b = max(p.y, 0.0) * THIN, d = b - a;
  float mean = abs(d) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / d;
  return 1.0 - exp(-length(v) * uFog.x * mean);
}
vec3 hazeColor(vec3 d) { return mix(skyColor(vec3(d.x, 0.015, d.z)), uFogColor, mix(1.0, uFog.y, length(d.xz))); }
vec3 throughHaze(vec3 c, vec3 p) {
  vec3 d = normalize(p - cameraPosition);
  return mix(c, hazeColor(d), hazeAmount(p));
}

/** Light from the whole sky: blue from above, tinted towards the bright horizon, snow light from below. */
vec3 skyLight(vec3 n) {
  vec3 above = uAmbient * (0.5 + 0.5 * n.y);
  vec3 warm = uGlow * 0.13 * max(0.0, dot(n, uGlowDir) * 0.8 + 0.2);
  return above + warm;
}

float treeShadow(vec3 p) {
  vec2 q = (uShadowMatrix * vec4(p, 1.0)).xy;
  vec2 edge = min(q, 1.0 - q);
  float inside = smoothstep(0.0, 0.08, min(edge.x, edge.y)) * uShadowOn;
  if (inside <= 0.0) return 1.0;
  // What covers this spot, then how high it is, then look again with an edge that wide.
  vec2 first = textureLod(uShadowMap, q, 4.6).rg;
  float height = first.g / max(first.r, 0.02) * uShadowShape.y;
  float lod = log2(1.0 + uShadowShape.x * (0.12 + height * 0.16));
  return 1.0 - inside * clamp(textureLod(uShadowMap, q, lod).r * 1.05, 0.0, 1.0);
}

float boxGap(vec2 p, vec2 half_, float r) { vec2 q = abs(p) - half_ + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
/** How far outside the shadow of a box a point on the ground is. 's' is how far the shadow reaches per metre of height. */
float boxShade(vec2 p, vec2 half_, float from, float to, vec2 s) {
  vec2 q = abs(p + s * (from + to) * 0.5), reach = abs(s) * (to - from) * 0.5;
  vec2 across = normalize(vec2(-s.y, s.x) + 1e-5);
  float side = abs(dot(p, across)) - dot(half_, abs(across));
  return max(max(q.x - half_.x - reach.x, q.y - half_.y - reach.y), side);
}
vec2 inCar(vec3 p) { vec2 d = p.xz - uCar.xz; return vec2(dot(d, uCarDir), dot(d, vec2(-uCarDir.y, uCarDir.x))); }

/** x: how much sky reaches the ground beside and under the car. y: how much of the sun does. */
vec2 carShadow(vec3 p) {
  vec2 q = inCar(p);
  if (uCar.w <= 0.0 || dot(q, q) > 130.0) return vec2(1.0);
  // A tall car stands higher, so light reaches farther in under its ends.
  float gap = boxGap(q - vec2(uBody.x, 0.0), uBody.yz - max(uBody.w - 0.9, 0.0) * vec2(1.8, 0.6), 0.5);
  float open = 1.0 - 0.9 * exp(-max(gap + 0.16, 0.0) * 4.6) - 0.2 * exp(-max(gap, 0.0) * 1.3);
  vec2 sun = vec2(dot(uKeyDir.xz, uCarDir), dot(uKeyDir.xz, vec2(-uCarDir.y, uCarDir.x))) / max(uKeyDir.y, 0.12);
  // Right down to the ground: a low sun reaching in under the floor looks like a lamp left on there.
  float body = boxShade(q - vec2(uBody.x, 0.0), uBody.yz + 0.02, 0.0, uBody.w, sun);
  float cabin = boxShade(q - vec2(uRoof.x, 0.0), uRoof.yz, uBody.w - 0.02, uRoof.w, sun);
  // Edges soften the farther the shadow falls from what casts it. Never razor sharp, because a car is no box:
  // a soft edge hides the square corners of the two boxes the shadow is made from.
  float away = max(0.0, gap), soft = 0.12 + away * 0.09;
  float lit = min(smoothstep(-soft, soft, body), smoothstep(-soft, soft, cabin));
  return mix(vec2(1.0), vec2(clamp(open, 0.0, 1.0), lit), uCar.w);
}

/** Dipped beams: bright below a soft cut-off, a warm pool that thins with distance. */
float beam(vec3 fromLamp) {
  float x = dot(fromLamp.xz, uCarDir), y = dot(fromLamp.xz, vec2(-uCarDir.y, uCarDir.x));
  if (x < 0.05) return 0.0;
  float wide = y / x, up = fromLamp.y / x;
  float shape = exp(-wide * wide * 7.0) * 0.55 + exp(-wide * wide * 42.0);
  float low = smoothstep(0.035, -0.035, up) * mix(1.0, 0.35, smoothstep(0.02, 0.5, -up)) + 0.035 * smoothstep(0.35, 0.0, up);
  float d2 = dot(fromLamp, fromLamp);
  // Held back close to the lamps, the way an eye or a camera would adjust, so a bank right in front keeps its texture.
  return shape * low * smoothstep(0.05, 0.8, x) * 95.0 / (d2 * 0.7 + 62.0 + 220.0 * exp(-d2 * 0.02));
}
vec3 lampOffset(float side) { return vec3(uCarDir.x * uHead.x - uCarDir.y * side, uHead.y, uCarDir.y * uHead.x + uCarDir.x * side); }
/** Light arriving at a point from both headlights, before the surface angle. */
float headlights(vec3 p) {
  if (uLamps.x <= 0.0) return 0.0;
  vec3 d = p - uCar.xyz;
  if (dot(d, d) > 14400.0) return 0.0;
  return (beam(d - lampOffset(uHead.z)) + beam(d - lampOffset(-uHead.z))) * uLamps.x;
}
const vec3 WARM = vec3(1.0, 0.86, 0.66);
const vec3 RED = vec3(1.0, 0.055, 0.03);

vec3 carLights(vec3 p, vec3 n) {
  if (uCar.w <= 0.0) return vec3(0.0);
  vec3 d = p - uCar.xyz;
  vec3 toLamp = normalize(lampOffset(0.0) - d);
  // Snow is rough close up, so even grazing light finds something to hit.
  vec3 sum = WARM * headlights(p) * (0.16 + 0.84 * max(dot(n, toLamp), 0.0));
  vec2 q = inCar(p) + vec2(uTail.x, 0.0);
  if (q.x < 0.4 && uLamps.y + uLamps.z > 0.0) {
    vec3 t = vec3(q.x, d.y - uTail.y, max(abs(q.y) - uTail.z + 0.12, 0.0));
    float d2 = dot(t, t);
    sum += RED * (uLamps.y * 0.42 + uLamps.z * 0.95) * smoothstep(0.4, -2.2, q.x) / (d2 + 1.1);
  }
  return sum;
}

vec3 houseLight(vec3 p, vec3 n) {
  vec3 d = uHouse - p; float r = length(d);
  if (r > 90.0) return vec3(0.0);
  return vec3(1.0, 0.52, 0.2) * uWindows * 5.0 * smoothstep(90.0, 30.0, r) / (r * r + 30.0) * max(0.0, dot(n, d / r) * 0.6 + 0.4);
}

vec4 finish(vec3 c, float a) { return vec4(max(c, 0.0), a); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

/** Ends every material: tone mapping, screen colours, and a touch of noise so dark skies don't band. */
export const END = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
`;
