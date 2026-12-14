import { BackSide, Mesh, SphereGeometry } from 'three';
import { END, type Shade } from './shade';

/** The dome: gradient, warm horizon, thin cloud, big cloud, stars, and ranges of hills fading into the haze. */
export function makeSky(shade: Shade): Mesh {
  const material = shade.material({
    side: BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
      }`,
    fragmentShader: FRAGMENT,
  });
  const mesh = new Mesh(new SphereGeometry(1, 48, 32), material);
  mesh.frustumCulled = false;
  // After everything solid, so hidden sky costs nothing.
  mesh.renderOrder = 10;
  return mesh;
}

const FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform vec2 uHeaps;
uniform vec3 uNeedle, uGrass;
uniform float uHills, uDry;

/** How thick the big clouds are at a place on their sheet. */
float heap(vec2 p) {
  float big = texture2D(uNoise, p * 0.031 + 0.4).r, small = texture2D(uNoise, p * 0.12 + 0.1).r;
  return big * 0.66 + small * 0.26 + texture2D(uNoise, p * 0.47).r * 0.08;
}

float ridge(float angle, float scale, float seed) {
  float a = texture2D(uNoise, vec2(angle * scale, seed)).r - 0.5;
  float b = texture2D(uNoise, vec2(angle * scale * 3.7, seed + 0.37)).r - 0.5;
  // The saw-tooth of far treetops.
  float tips = texture2D(uNoise, vec2(angle * scale * 46.0, seed + 0.11)).r - 0.5;
  return a + b * 0.3 + tips * 0.035;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d);
  // atan jumps at the back of the circle; fold the angle so the hills close on themselves.
  float angle = abs(atan(d.z, d.x)) / 6.2831853;

  if (d.y > 0.0) {
    vec2 sheet = d.xz / (d.y + 0.16);
    float veil = texture2D(uNoise, sheet * vec2(0.045, 0.11) + uTime * 0.0004).r * 0.65 + texture2D(uNoise, sheet * vec2(0.16, 0.31) + 0.3).r * 0.35;
    float cloud = smoothstep(0.46, 0.78, veil) * uClouds * smoothstep(0.02, 0.16, d.y);
    float lit = pow(max(dot(d, normalize(uGlowDir + vec3(0.0, 0.12, 0.0))), 0.0), 3.0);
    c = mix(c, uHorizon * 1.12 + uGlow * (0.2 + 0.75 * lit) + uKey * 0.06, cloud * 0.55);

    if (uHeaps.x > 0.0) {
      vec2 p = d.xz / (d.y + 0.11) + uTime * 0.003;
      float here = heap(p), least = mix(0.7, 0.2, uHeaps.x);
      float thick = smoothstep(least, least + mix(0.07, 0.34, uHeaps.x), here);
      // One more look a step towards the light: less cloud there means this side is lit.
      float rim = clamp((here - heap(p + normalize(uGlowDir.xz) * 0.9)) * 5.0 + 0.55, 0.0, 1.0);
      vec3 under = mix(uAmbient * 0.72 + uHorizon * 0.12, uAmbient * 0.34 + uZenith * 0.5, uHeaps.y);
      vec3 over = uHorizon * 0.62 + uAmbient * 0.35 + uKey * 0.16 + uGlow * lit * 0.8;
      vec3 puff = mix(under, over, rim * mix(1.0, 1.15 - smoothstep(0.35, 0.75, here), uHeaps.y));
      float show = thick * smoothstep(0.0, mix(0.22, 0.1, uHeaps.x), d.y);
      c = mix(c, puff, show * mix(0.9, 0.94, uHeaps.x));
      cloud = max(cloud, show);
    }

    if (uStars > 0.0) {
      vec2 p = vec2(atan(d.z, d.x) * 34.0, asin(d.y) * 34.0);
      vec2 cell = floor(p), at = fract(p) - 0.5;
      vec4 r = texture2D(uNoise, (cell + 0.5) * 0.3137);
      vec4 q = texture2D(uNoise, (cell + 0.5) * 0.1713 + 0.5);
      float gap = length((at - (vec2(r.a, q.a) - 0.5) * 0.7) * vec2(cos(asin(d.y)), 1.0));
      float bright = smoothstep(0.62, 1.0, q.a * 0.6 + r.b * 0.5);
      c += vec3(0.8, 0.88, 1.0) * uStars * bright * smoothstep(0.045, 0.0, gap) * smoothstep(0.02, 0.35, d.y) * (1.0 - cloud);
    }
    c += uKey * (smoothstep(0.99975, 0.99996, dot(d, uKeyDir)) * 14.0 + pow(max(dot(d, uKeyDir), 0.0), 420.0) * 0.35) * step(0.6, uKey.r + uStars * 2.0) * (1.0 - uHeaps.x * uHeaps.y);
  }

  // Three ranges, each paler than the one in front.
  vec3 haze = hazeColor(d);
  float clear_ = exp(-uFog.x * 900.0);
  float w = fwidth(d.y) + 1e-5;
  if (d.y < 0.17 && uHills > 0.0) for (int i = 2; i >= 0; i--) {
    float k = float(i);
    float top = 0.02 + k * 0.022 + ridge(angle, 2.0 + k, 0.13 + k * 0.29) * (0.075 + k * 0.03);
    top *= uHills;
    float on = clamp((top - d.y) / w + 0.5, 0.0, 1.0);
    vec3 hill = (uAmbient + uKey * 0.16) * mix(mix(uNeedle * 0.9, uGrass * 0.6, uDry), vec3(0.3, 0.34, 0.39), uWinter);
    float depth = 1.0 - clear_ * (0.42 - k * 0.13);
    c = mix(c, mix(hill, haze, depth), on);
  }
  if (d.y < 0.0) c = mix(c, haze, smoothstep(0.0, -0.02, d.y));

  gl_FragColor = finish(c, 1.0);
  ${END}
}`;
