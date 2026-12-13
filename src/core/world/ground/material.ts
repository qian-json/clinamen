import { Matrix4, type ShaderMaterial, type Texture } from 'three';
import { END, type Shade } from '../shade';

/**
 * Road and snow in one material. The strip and the wide terrain both wear it, and everything it
 * draws depends only on where a point is in the world, so where they overlap you can't tell.
 *
 * What the road is made of follows from grip: glare ice up to about 0.15, packed snow around 0.3,
 * bare wheel tracks around 0.5, dry asphalt from about 0.65.
 */
export function groundMaterial(shade: Shade, edges: { right: number; left: number; lane: number }, mirror: Texture): ShaderMaterial {
  return shade.material({
    own: {
      uEdges: { value: [edges.right, edges.left, edges.lane] },
      uMirror: { value: mirror },
      uMirrorMatrix: { value: new Matrix4() },
      uMirrorOn: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec2 road;
      varying vec3 vPos, vNormal;
      varying vec2 vRoad;
      void main() {
        vPos = position;
        vNormal = normal;
        vRoad = road;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: FRAGMENT,
  });
}

const FRAGMENT = /* glsl */ `
uniform vec3 uEdges;
uniform float uGrip, uMirrorOn;
uniform vec3 uBlown;
uniform sampler2D uMirror;
uniform mat4 uMirrorMatrix;
varying vec3 vPos, vNormal;
varying vec2 vRoad;

vec2 slope(vec4 t) { return t.rg * 2.0 - 1.0; }
float stripe(float n, float mid, float half_) {
  float w = max(fwidth(n), 1e-4);
  return clamp((half_ - abs(n - mid)) / w + 0.5, 0.0, 1.0) * min(1.0, half_ * 2.0 / w);
}

void main() {
  vec3 toEye = cameraPosition - vPos;
  float dist = length(toEye);
  vec3 V = toEye / dist;
  vec2 w = vPos.xz;
  float s = vRoad.x, n = vRoad.y;
  float past = n < 0.0 ? uEdges.x - n : n - uEdges.y;

  // The same two textures at scales that never line up, so no repeat is visible.
  mat2 turn = mat2(0.79, 0.61, -0.61, 0.79);
  vec4 wide = texture2D(uNoise, w * 0.0083);
  vec4 mid = texture2D(uNoise, turn * w * 0.057 + 0.31);
  vec4 fine = texture2D(uNoise, w * 0.31);
  vec4 grit = texture2D(uNoise, turn * w * 1.27);
  vec2 lumps = slope(texture2D(uBumps, w * 0.071)) * 0.6 + slope(texture2D(uBumps, turn * w * 0.37)) * 0.5;
  vec2 crumbs = vec2(0.0);
  if (dist < 45.0) {
    vec4 t = texture2D(uBumps, turn * w * 1.13);
    crumbs = (slope(t) * 0.5 + (t.ba * 2.0 - 1.0) * 0.6) * smoothstep(45.0, 25.0, dist);
  }

  vec3 up = normalize(vNormal);
  float berm = smoothstep(0.0, 0.5, past) * (1.0 - smoothstep(1.8, 4.2, past));

  // ---- snow ----
  vec2 dent = lumps * mix(0.32, 0.46, berm) + crumbs * mix(0.18, 0.3, berm);
  vec3 N = normalize(up + vec3(dent.x, 0.0, dent.y));
  vec3 albedo = vec3(0.86, 0.895, 0.94) * (0.93 + 0.1 * wide.r);
  // Ploughed snow is a little grey from the road.
  albedo *= mix(1.0, 0.8 + 0.22 * fine.r, berm * 0.7) * (0.9 + 0.12 * grit.r + 0.1 * (fine.r - 0.4));
  float gloss = 0.0, cloudy = 1.0, sheen = 1.0, hollow = 1.0 - 0.22 * smoothstep(0.45, 0.0, abs(past - 0.05));

  // ---- road ----
  // The field thins out into the road: a ragged edge, a dusting, then loose crumbs.
  float edge = past + (mid.r - 0.5) * 0.85 + (fine.r - 0.5) * 0.3;
  float dusting = smoothstep(-0.75, 0.12, edge);
  float road = 1.0 - smoothstep(0.3, 0.75, dusting + (grit.r - 0.5) * 0.8 * (1.0 - abs(dusting * 2.0 - 1.0)));
  road *= 1.0 - 0.7 * smoothstep(0.66, 0.72, grit.r * 0.7 + fine.b * 0.3) * smoothstep(-1.4, -0.3, edge);
  if (road > 0.0) {
    float lane = uEdges.z, g = uGrip;
    float wander = n + (wide.r - 0.5) * 0.4 + (mid.r - 0.5) * 0.16;
    float a = abs(abs(wander) - 0.77), b = abs(abs(wander - lane) - 0.77);
    float wheel = min(1.0, exp(-a * a * 13.0) + exp(-b * b * 13.0) * 0.9);
    vec4 scuffs = texture2D(uNoise, vec2(s * 0.14, n * 0.62));
    float blotch = mid.r * 0.55 + fine.r * 0.3 + scuffs.r * 0.15;

    float ice = 1.0 - smoothstep(0.17, 0.36, g);
    float dry = smoothstep(0.52, 0.72, g);
    float cover = smoothstep(0.1, 0.26, g) * (1.0 - smoothstep(0.34, 0.66, g));
    float ragged = (blotch - 0.5) * 2.6 + (grit.r - 0.5) * 0.5 + (wide.r - 0.5) * 0.5;
    float heap = cover * 2.2 - 0.95 + ragged - wheel * 0.75 * smoothstep(0.24, 0.5, g) + smoothstep(-1.1, 0.0, past) * 0.5 * (1.0 - dry);
    float snow = smoothstep(-0.07, 0.1, heap);

    // Asphalt: dark stone, worn smooth in the wheel tracks, pale with salt when dry.
    float stone = grit.b * 0.6 + texture2D(uNoise, w * 3.7).b * 0.4;
    float salt = smoothstep(0.36, 0.62, blotch + (1.0 - wheel) * 0.1);
    vec3 tar = vec3(0.05, 0.052, 0.056) * (0.35 + 1.3 * stone);
    tar = mix(tar * 0.45, tar * 1.2 + vec3(0.034, 0.035, 0.037) * salt, dry);
    float seam = smoothstep(0.03, 0.0, texture2D(uNoise, w * 0.019).g) * smoothstep(0.5, 0.56, wide.r);
    tar = mix(tar, vec3(0.012), 0.7 * seam);

    // Ice: the wet road seen through a skin that is clear in places and clouded with trapped air in others.
    float milk = smoothstep(0.44, 0.62, blotch + (scuffs.r - 0.5) * 0.12);
    float bubbles = smoothstep(0.6, 0.78, grit.b) * 0.5;
    vec3 frozen = mix(tar * 0.9 + vec3(0.005, 0.01, 0.017), vec3(0.26, 0.34, 0.42), milk * (0.42 + 0.3 * bubbles) + 0.035);
    frozen += vec3(0.12, 0.15, 0.18) * smoothstep(0.02, 0.0, texture2D(uNoise, turn * w * 0.09).g) * smoothstep(0.45, 0.6, fine.r);
    vec3 base = mix(tar, frozen, ice);

    // Paint, worn by tyres.
    float worn = clamp(0.95 - smoothstep(0.5, 0.75, grit.b * 0.6 + fine.r * 0.5) * 0.6, 0.0, 1.0);
    float yellow = stripe(n, lane * 0.5 - 0.11, 0.055) + stripe(n, lane * 0.5 + 0.11, 0.055);
    float white = stripe(n, -lane * 0.5 + 0.06, 0.06) + stripe(n, lane * 1.5 - 0.06, 0.06);
    float through = worn * mix(0.62 - 0.3 * milk, 1.0, 1.0 - ice);
    base = mix(base, vec3(0.6, 0.385, 0.045), yellow * through);
    base = mix(base, vec3(0.64, 0.65, 0.64), white * through);

    // Packed snow: pressed grey and slightly glassy where tyres run, crumbly between.
    vec3 packed = mix(vec3(0.76, 0.805, 0.86), vec3(0.47, 0.54, 0.62), wheel * (0.4 + 0.5 * scuffs.r));
    packed *= 0.8 + 0.22 * blotch + 0.18 * grit.r;
    packed = mix(packed, vec3(0.5, 0.39, 0.17), yellow * worn * 0.42);
    packed = mix(packed, vec3(0.4, 0.45, 0.52), white * worn * 0.36);

    vec2 onIce = lumps * 0.013 + crumbs * mix(0.002, 0.03, milk);
    vec2 onTar = crumbs * 0.2;
    vec2 onSnow = lumps * 0.2 + crumbs * 0.3;
    vec2 rough = mix(mix(onTar, onIce, ice), onSnow, snow);
    vec3 roadN = normalize(up + vec3(rough.x, 0.0, rough.y));

    albedo = mix(albedo, mix(base, packed, snow), road);
    N = normalize(mix(N, roadN, road));
    float wet = (1.0 - ice) * (1.0 - dry) * 0.55;
    gloss = road * (1.0 - snow) * max(ice, wet) + road * snow * wheel * 0.16 * smoothstep(0.5, 0.2, g);
    cloudy = mix(0.12 + 0.6 * milk, 0.9, snow);
    sheen = mix(1.0, mix(0.1, 0.8, snow), road);
    hollow = mix(hollow, 1.0, road * 0.6);
  }

  // Loose snow streaming low over the road and the field.
  if (uDrift.z > 0.0 && dist < 140.0) {
    vec2 blow = w - uBlown.xz * 1.6, dir = normalize(uDrift.xy + 1e-4);
    vec2 stream = vec2(dot(blow, dir) * 0.035, dot(blow, vec2(-dir.y, dir.x)) * 0.21);
    float snake = smoothstep(0.5, 0.78, texture2D(uNoise, stream).r * 0.75 + texture2D(uNoise, stream * 2.7 + 0.4).r * 0.3);
    snake *= uDrift.z * smoothstep(140.0, 20.0, dist);
    albedo = mix(albedo, vec3(0.84, 0.88, 0.93), snake * 0.55);
    gloss *= 1.0 - snake * 0.7;
  }

  // ---- light ----
  vec2 car = carShadow(vPos);
  float sun = treeShadow(vPos) * car.y;
  float facing = dot(N, uKeyDir);
  // Light bleeds through the top of the snow, so the edge of shade is soft and blue.
  vec3 direct = uKey * mix(vec3(max(facing, 0.0)), max(vec3(0.0), (facing + vec3(0.12, 0.17, 0.26)) / vec3(1.12, 1.17, 1.26)), sheen) * sun;
  vec3 sky = skyLight(N) * hollow * car.x;
  vec3 near = carLights(vPos, N) * mix(0.25, 1.0, car.x) + houseLight(vPos, N);
  vec3 c = albedo * (sky + direct + near);

  float grazing = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  c += uKey * sun * sheen * pow(grazing, 4.0) * 0.1 * max(0.0, dot(-V, uKeyDir));

  if (gloss > 0.01) {
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(dot(up, V), 0.0, 1.0), 4.2);
    vec3 seen = vec3(0.0);
    if (uMirrorOn < 1.0) {
      // Trees along the road darken the low part of what the ice shows.
      float woods = smoothstep(0.3, 0.04, R.y + (texture2D(uNoise, vec2(atan(R.z, R.x) * 1.3, 0.2)).r - 0.5) * 0.25);
      seen = mix(skyColor(R), hazeColor(R) * 0.38, woods * 0.75);
    }
    if (uMirrorOn > 0.0) {
      vec4 q = uMirrorMatrix * vec4(vPos, 1.0);
      vec2 uv = q.xy / q.w + (N.xz - up.xz) * vec2(0.5, 1.2);
      seen = mix(seen, textureLod(uMirror, uv, 0.6 + cloudy * 3.4).rgb, uMirrorOn);
    }
    c = mix(c, seen, gloss * fresnel * (1.0 - cloudy * 0.45) * mix(0.04, 1.0, car.x * car.x));
    c += uKey * sun * gloss * pow(max(dot(R, uKeyDir), 0.0), mix(900.0, 90.0, cloudy)) * mix(9.0, 1.2, cloudy);
  }

  #ifndef LOW
  // Single crystals that catch the light and wink as you move.
  float close = smoothstep(26.0, 3.0, dist) * sheen;
  if (close > 0.0) {
    float grains = texture2D(uNoise, w * 3.1 + V.xz * 0.35).a * texture2D(uNoise, turn * w * 2.7 - V.zx * 0.3).a;
    c += smoothstep(0.86, 0.97, grains) * close * (direct * 1.6 + near * 1.1 + sky * 0.5);
  }
  #endif

  gl_FragColor = finish(throughHaze(c, vPos), 1.0);
  ${END}
}`;
