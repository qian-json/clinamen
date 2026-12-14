import { CustomBlending, DoubleSide, OneFactor, type ShaderMaterial, type Texture, ZeroFactor } from 'three';
import { END, type Shade } from '../shade';
import { CAST } from '../shadows';

/** What a tree pass writes: the picture, its shadow, or the ingredients for far-away copies. */
export type TreePass = 'picture' | 'shadow' | 'bake';

/**
 * Multisampling smooths the edges of needles and leaves without blending or sorting: alpha says how much of a
 * pixel is covered. It must not end up in the canvas, or the page would shine through there.
 */
const CUTOUT = { alphaToCoverage: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: ZeroFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const;

/** When a tree is there: always, only while there's snow, or only without. Added to how far it has faded, times two. */
export const ALWAYS = 0, WINTER = 1, SUMMER = 2;

/** How far a copy shows, from its fade and its season. Trees that take turns melt into each other. */
const SHOWN = /* glsl */ `
float shown(float told) {
  float season = floor(told * 0.5 + 0.001), fade = told - season * 2.0;
  if (season > 1.5) return fade * clamp(2.0 - uWinter * 2.0, 0.0, 1.0);
  return season > 0.5 ? fade * clamp(uWinter * 2.0, 0.0, 1.0) : fade;
}`;

/**
 * The colours everything that grows is dressed in. `stuff` is 0 for needles, half for wood and 1 for leaves,
 * `tint` makes each tree a little different. Models and far-away pictures both go through here.
 */
const DRESS = /* glsl */ `
uniform vec3 uNeedle, uNeedleDark, uLeaf, uLeafDark;
vec3 dress(float shade, float stuff, float snow, float tint) {
  vec3 needles = mix(uNeedleDark * 0.55, uNeedle * 0.95, shade) * mix(0.75, 1.2, tint);
  vec3 wood = mix(vec3(0.035, 0.03, 0.027), vec3(0.12, 0.108, 0.1), shade);
  vec3 leaves = mix(uLeafDark * 0.5, uLeaf * 0.85, shade) * mix(vec3(0.82, 0.9, 0.85), vec3(1.2, 1.08, 0.9), tint);
  vec3 c = stuff < 0.5 ? mix(needles, wood, stuff * 2.0) : mix(wood, leaves, stuff * 2.0 - 1.0);
  return mix(c * (1.0 - 0.25 * uWet), vec3(0.86, 0.9, 0.94) * (0.62 + 0.42 * shade), snow);
}
/** Snow slides off a tree from the bottom up, and unevenly. */
float left(float snow, float shade) { return snow * smoothstep(shade * 0.55, shade * 0.55 + 0.45, uWinter); }

vec3 lit(vec3 p, vec3 N, float open, float stuff) {
  // Light leaks through needles, leaves and snow.
  float behind = pow(max(dot(normalize(p - cameraPosition), uKeyDir), 0.0), 4.0) * max(0.0, stuff * 2.0 - 1.0);
  vec3 direct = uKey * (max(vec3(0.0), (dot(N, uKeyDir) + vec3(0.2, 0.24, 0.32)) / 1.3) + behind * 0.45) * open;
  return skyLight(N) * open + direct + carLights(p, N) * mix(0.6, 1.0, open) + houseLight(p, N);
}`;

const VERTEX = /* glsl */ `
attribute vec2 trait;
uniform float uLeafOut, uTime, uWinter;
varying vec3 vPos, vNormal, vRoot;
varying vec2 vUv, vTrait;
varying float vFade;
${SHOWN}
void main() {
  vec4 p = vec4((instanceMatrix * vec4(position, 1.0)).xyz, 1.0);
  // A spare corner of the matrix says how far this copy has faded. See forest.ts.
  vFade = shown(instanceMatrix[0][3]);
  vRoot = instanceMatrix[3].xyz;
  vNormal = normalize(mat3(instanceMatrix) * normal);
  bool hidden = trait.y > 1.1 && trait.y < 1.5 && uLeafOut > 0.8;
  if (trait.y > 2.5) {
    // A card of leaves, turned to whoever looks. Every one comes out at its own moment.
    float tall = length(instanceMatrix[1].xyz), dice = fract(dot(position, vec3(37.1, 91.7, 53.3)));
    float spin = dice * 6.283 + sin(uTime * 1.6 + dice * 40.0 + vRoot.x) * 0.05;
    vec2 q = fract(uv * 2.0) * 2.0 - 1.0;
    q = vec2(q.x * cos(spin) - q.y * sin(spin), q.x * sin(spin) + q.y * cos(spin)) * (trait.y - 3.0) * tall * smoothstep(dice * 0.5, dice * 0.5 + 0.5, uLeafOut);
    p.xyz += vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * q.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * q.y;
  }
  vPos = p.xyz;
  vUv = uv;
  vTrait = trait;
  gl_Position = vFade <= 0.0 || hidden ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * p;
}`;

const SURFACE = /* glsl */ `
uniform sampler2D uBough, uLeaves;
varying vec3 vPos, vNormal, vRoot;
varying vec2 vUv, vTrait;
varying float vFade;
float coverage;

/** How light it is, what it is and how much snow could lie on it. Sets coverage. */
vec3 tree(out float open, out vec3 N) {
  N = normalize(vNormal);
  open = vTrait.x;
  coverage = 1.0;
  if (vTrait.y < 0.5) {
    vec4 t = texture2D(uBough, vUv);
    coverage = clamp((t.b - 0.45) / max(fwidth(t.b), 0.001) + 0.5, 0.0, 1.0);
    float above = gl_FrontFacing ? 1.0 : 0.0;
    float snow = smoothstep(0.3, 0.62, t.r) * mix(0.1, 1.0, above) * smoothstep(0.05, 0.4, N.y);
    if (!gl_FrontFacing) { N.y *= -0.25; open *= 0.7; N = normalize(N); }
    open *= mix(0.7, 1.1, t.g);
    return vec3(t.g, 0.0, snow);
  }
  if (vTrait.y > 2.5) {
    vec4 t = texture2D(uLeaves, vUv);
    coverage = clamp((t.b - 0.45) / max(fwidth(t.b), 0.001) + 0.5, 0.0, 1.0);
    open *= mix(0.6, 1.1, t.g);
    return vec3(t.g, 1.0, 0.0);
  }
  if (vTrait.y > 1.5) {
    // Deep inside: the same boughs again, in their own shade.
    vec4 t = texture2D(uBough, vUv);
    return vec3(t.g * 0.45, 0.0, smoothstep(0.3, 0.65, t.r) * 0.55);
  }
  float bark = texture2D(uNoise, vec2(vUv.x * 0.35 + vRoot.x, vPos.y * 0.23)).b;
  // Snow plastered on the weather side and along the top of every limb.
  float stuck = smoothstep(0.62, 0.9, N.y + bark * 0.5) + 0.75 * smoothstep(0.82, 1.2, dot(N.xz, vec2(0.75, 0.5)) + bark * 0.6);
  return vec3(bark, 0.5, min(stuck, 1.0) * 0.95);
}`;

const FRAGMENT: Record<TreePass, string> = {
  picture: /* glsl */ `${DRESS}${SURFACE}
void main() {
  vec3 N; float open;
  vec3 t = tree(open, N);
  // Multisampling turns this into a share of each pixel, so one model melts into the next.
  coverage *= vFade;
  if (coverage < 0.05) discard;
  vec3 c = dress(t.x, t.y, left(t.z, t.x), fract(dot(vRoot.xz, vec2(0.371, 0.713)))) * lit(vPos, N, open, t.y);
  gl_FragColor = finish(throughHaze(c, vPos), coverage);
  ${END}
}`,
  shadow: /* glsl */ `${SURFACE}
void main() {
  vec3 N; float open;
  tree(open, N);
  if (coverage < 0.5 || vFade < 0.5) discard;
  float height = vPos.y - vRoot.y;
  ${CAST}
}`,
  bake: /* glsl */ `${SURFACE}
layout(location = 1) out highp vec4 bakedNormal;
void main() {
  vec3 N; float open;
  vec3 t = tree(open, N);
  if (coverage < 0.5) discard;
  gl_FragColor = vec4(t, 1.0);
  bakedNormal = vec4(N * 0.5 + 0.5, open);
}`,
};

export function treeMaterial(shade: Shade, bough: Texture, leaves: Texture, pass: TreePass, leafOut: { value: number }): ShaderMaterial {
  return shade.material({
    own: { uBough: { value: bough }, uLeaves: { value: leaves }, uLeafOut: leafOut },
    side: DoubleSide,
    ...(pass === 'picture' && CUTOUT),
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT[pass],
  });
}

/** The sheet of tree pictures, in pixels: a row seen from the side, a gap so they never bleed together, a row seen from above. */
export const SHEET = { wide: 320, tall: 512, gap: 48, height: 512 + 48 + 320 } as const;
const SIDE_TOP = (SHEET.tall / SHEET.height).toFixed(6), ABOVE_FROM = ((SHEET.tall + SHEET.gap) / SHEET.height).toFixed(6);

/** Far trees: one flat card each, showing a picture of the real model taken at start-up. */
export function cardMaterial(shade: Shade, parts: Texture, normal: Texture, kinds: number, pass: 'picture' | 'shadow'): ShaderMaterial {
  return shade.material({
    own: { uParts: { value: parts }, uNormal: { value: normal }, uKinds: { value: kinds } },
    ...(pass === 'picture' && CUTOUT),
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 spot; // where it stands, and its height
      attribute vec3 kind; // which picture, whether it is mirrored, and how far it has faded
      uniform float uKinds, uWinter;
      varying vec3 vPos, vSide, vFront;
      varying vec2 vUv;
      varying float vHeight, vFade, vTint;
      ${SHOWN}
      void main() {
        vFade = shown(kind.z);
        vHeight = position.y * spot.w;
        vTint = fract(dot(spot.xz, vec2(0.371, 0.713)));
        vec3 to = ${pass === 'shadow' ? 'vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2])' : 'cameraPosition - spot.xyz'};
        vSide = normalize(vec3(to.z, 0.0, -to.x)) * kind.y;
        // Seen steeply from above, the card lies flat and shows the tree from the top.
        if (normalize(to).y > 0.8) {
          float turn = fract(dot(spot.xz, vec2(0.37, 0.71))) * 6.283;
          vSide = vec3(cos(turn), 0.0, sin(turn));
          vFront = vec3(-vSide.z, 0.0, vSide.x);
          vPos = spot.xyz + (vSide * position.x * 0.62 + vFront * (0.5 - position.y) * 0.62 + vec3(0.0, 0.45, 0.0)) * spot.w;
          vUv = vec2((kind.x + position.x + 0.5) / uKinds, mix(${ABOVE_FROM}, 1.0, position.y));
        } else {
          vFront = normalize(vec3(to.x, 0.0, to.z));
          vPos = spot.xyz + (vSide * position.x * 0.62 + vec3(0.0, position.y * 1.04 - 0.02, 0.0)) * spot.w;
          vUv = vec2((kind.x + position.x + 0.5) / uKinds, position.y * ${SIDE_TOP});
        }
        gl_Position = vFade <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vPos, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uParts, uNormal;
      varying float vHeight, vFade, vTint;
      varying vec3 vPos, vSide, vFront;
      varying vec2 vUv;
      ${pass === 'picture' ? DRESS : ''}
      void main() {
        vec4 t = texture2D(uParts, vUv);
        // Small copies lose thin branches, so let more through the farther away it is.
        float cut = mix(0.5, 0.28, clamp(fwidth(vUv.y) * 60.0, 0.0, 1.0));
        float a = clamp((t.a - cut) / max(fwidth(t.a), 0.001) + 0.5, 0.0, 1.0);
        ${pass === 'shadow' ? `if (a < 0.5 || vFade < 0.5) discard; float height = vHeight; ${CAST}` : /* glsl */ `
        a *= vFade;
        if (a < 0.05) discard;
        // Nothing was painted behind the edges, so take that share back out.
        t.rgb /= max(t.a, 0.05);
        vec4 n = texture2D(uNormal, vUv) / max(t.a, 0.05);
        vec3 f = n.xyz * 2.0 - 1.0;
        vec3 N = normalize(vSide * f.x + vec3(0.0, f.y, 0.0) + vFront * f.z);
        vec3 c = dress(t.x, t.y, left(t.z, t.x), vTint) * lit(vPos, N, n.a, t.y);
        gl_FragColor = finish(throughHaze(c, vPos), a);
        ${END}`}
      }`,
  });
}
