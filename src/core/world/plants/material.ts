import { DoubleSide, type ShaderMaterial, type Texture } from 'three';
import { END, type Shade } from '../shade';
import { CAST } from '../shadows';

/** What a tree pass writes: the picture, its shadow, or the flat ingredients for far-away copies. */
export type TreePass = 'picture' | 'shadow' | 'bake';

const VERTEX = /* glsl */ `
attribute vec2 trait;
varying vec3 vPos, vNormal, vRoot;
varying vec2 vUv, vTrait;
varying float vFade;
void main() {
  vec4 p = vec4((instanceMatrix * vec4(position, 1.0)).xyz, 1.0);
  // A spare corner of the matrix says how far this copy has faded. See forest.ts.
  vFade = instanceMatrix[0][3];
  vPos = p.xyz;
  vRoot = instanceMatrix[3].xyz;
  vNormal = normalize(mat3(instanceMatrix) * normal);
  vUv = uv;
  vTrait = trait;
  gl_Position = projectionMatrix * viewMatrix * p;
}`;

const SURFACE = /* glsl */ `
uniform sampler2D uBough;
varying vec3 vPos, vNormal, vRoot;
varying vec2 vUv, vTrait;
varying float vFade;
float coverage;

/** Colour in rgb, snow in a. Sets coverage. */
vec4 tree(out float open, out vec3 N) {
  N = normalize(vNormal);
  open = vTrait.x;
  coverage = 1.0;
  float tint = fract(dot(vRoot.xz, vec2(0.371, 0.713)));
  if (vTrait.y < 0.5) {
    vec4 t = texture2D(uBough, vUv);
    coverage = clamp((t.b - 0.45) / max(fwidth(t.b), 0.001) + 0.5, 0.0, 1.0);
    float lit = gl_FrontFacing ? 1.0 : 0.0;
    float snow = smoothstep(0.3, 0.62, t.r) * mix(0.1, 1.0, lit) * smoothstep(0.05, 0.4, N.y);
    vec3 needles = mix(vec3(0.018, 0.034, 0.025), vec3(0.07, 0.115, 0.066), t.g) * mix(0.75, 1.2, tint);
    if (!gl_FrontFacing) { N.y *= -0.25; open *= 0.7; N = normalize(N); }
    open *= mix(0.7, 1.1, t.g);
    return vec4(mix(needles, vec3(0.86, 0.9, 0.94) * (0.62 + 0.42 * t.g), snow), snow);
  }
  if (vTrait.y > 1.5) {
    // Deep inside: the same boughs again, in their own shade.
    vec4 t = texture2D(uBough, vUv);
    float snow = smoothstep(0.3, 0.65, t.r) * 0.8;
    return vec4(mix(vec3(0.035, 0.058, 0.042) * (0.4 + t.g), vec3(0.5, 0.55, 0.62), snow), snow);
  }
  float bark = texture2D(uNoise, vec2(vUv.x * 0.35 + vRoot.x, vPos.y * 0.23)).b;
  vec3 wood = mix(vec3(0.035, 0.03, 0.027), vec3(0.12, 0.108, 0.1), bark);
  // Snow plastered on the weather side and along the top of every limb.
  float stuck = smoothstep(0.62, 0.9, N.y + bark * 0.5) + 0.75 * smoothstep(0.82, 1.2, dot(N.xz, vec2(0.75, 0.5)) + bark * 0.6);
  stuck = min(stuck, 1.0);
  return vec4(mix(wood, vec3(0.8, 0.85, 0.91), stuck), stuck);
}`;

const FRAGMENT: Record<TreePass, string> = {
  picture: /* glsl */ `${SURFACE}
void main() {
  vec3 N; float open;
  vec4 t = tree(open, N);
  // Multisampling turns this into a share of each pixel, so one model melts into the next.
  coverage *= vFade;
  if (coverage < 0.05) discard;
  float facing = dot(N, uKeyDir);
  // Light leaks through needles and through snow.
  vec3 direct = uKey * max(vec3(0.0), (facing + vec3(0.2, 0.24, 0.32)) / 1.3) * open;
  vec3 c = t.rgb * (skyLight(N) * open + direct + carLights(vPos, N) * mix(0.6, 1.0, open) + houseLight(vPos, N));
  gl_FragColor = finish(throughHaze(c, vPos), coverage);
  ${END}
}`,
  shadow: /* glsl */ `${SURFACE}
void main() {
  vec3 N; float open;
  tree(open, N);
  if (coverage < 0.5) discard;
  float height = vPos.y - vRoot.y;
  ${CAST}
}`,
  bake: /* glsl */ `${SURFACE}
layout(location = 1) out highp vec4 bakedNormal;
void main() {
  vec3 N; float open;
  vec4 t = tree(open, N);
  if (coverage < 0.5) discard;
  gl_FragColor = vec4(sqrt(t.rgb), 1.0);
  bakedNormal = vec4(N * 0.5 + 0.5, open);
}`,
};

export function treeMaterial(shade: Shade, bough: Texture, pass: TreePass): ShaderMaterial {
  return shade.material({
    own: { uBough: { value: bough } },
    side: DoubleSide,
    // Multisampling smooths the needles' edges without blending or sorting.
    alphaToCoverage: pass === 'picture',
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT[pass],
  });
}

/** The sheet of tree pictures, in pixels: a row seen from the side, a gap so they never bleed together, a row seen from above. */
export const SHEET = { wide: 320, tall: 512, gap: 48, height: 512 + 48 + 320 } as const;
const SIDE_TOP = (SHEET.tall / SHEET.height).toFixed(6), ABOVE_FROM = ((SHEET.tall + SHEET.gap) / SHEET.height).toFixed(6);

/** Far trees: one flat card each, showing a picture of the real model taken at start-up. */
export function cardMaterial(shade: Shade, color: Texture, normal: Texture, kinds: number, pass: 'picture' | 'shadow'): ShaderMaterial {
  return shade.material({
    own: { uColor: { value: color }, uNormal: { value: normal }, uKinds: { value: kinds } },
    alphaToCoverage: pass === 'picture',
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 spot; // where it stands, and its height
      attribute vec3 kind; // which picture, whether it is mirrored, and how far it has faded
      uniform float uKinds;
      varying vec3 vPos, vSide, vFront;
      varying vec2 vUv;
      varying float vHeight, vFade;
      void main() {
        vFade = kind.z;
        vHeight = position.y * spot.w;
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
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uColor, uNormal;
      varying float vHeight, vFade;
      varying vec3 vPos, vSide, vFront;
      varying vec2 vUv;
      void main() {
        vec4 t = texture2D(uColor, vUv);
        // Small copies lose thin branches, so let more through the farther away it is.
        float cut = mix(0.5, 0.28, clamp(fwidth(vUv.y) * 60.0, 0.0, 1.0));
        float a = clamp((t.a - cut) / max(fwidth(t.a), 0.001) + 0.5, 0.0, 1.0);
        ${pass === 'shadow' ? `if (a < 0.5) discard; float height = vHeight; ${CAST}` : /* glsl */ `
        a *= vFade;
        if (a < 0.05) discard;
        vec4 n = texture2D(uNormal, vUv);
        vec3 f = n.xyz * 2.0 - 1.0;
        vec3 N = normalize(vSide * f.x + vec3(0.0, f.y, 0.0) + vFront * f.z);
        float open = n.a;
        vec3 direct = uKey * max(vec3(0.0), (dot(N, uKeyDir) + vec3(0.2, 0.24, 0.32)) / 1.3) * open;
        vec3 c = t.rgb * t.rgb * (skyLight(N) * open + direct + carLights(vPos, N) + houseLight(vPos, N));
        gl_FragColor = finish(throughHaze(c, vPos), a);
        ${END}`}
      }`,
  });
}
