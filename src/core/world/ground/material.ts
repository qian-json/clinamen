import { Matrix4, type ShaderMaterial, type Texture } from 'three';
import { END, type Shade } from '../shade';
import { MEADOW } from './meadow';

/**
 * Road and land in one material. The strip and the wide terrain both wear it, and everything it
 * draws depends only on where a point is in the world, so where they overlap you can't tell.
 *
 * There are two sets of rules, under snow and bare. While snow melts both are worked out and a patchy
 * mask picks between them. The rest of the time only one of them runs. What a winter road is made of
 * follows from grip: glare ice up to about 0.15, packed snow around 0.3, bare wheel tracks around 0.5,
 * dry asphalt from about 0.65.
 */
export interface GroundMaterial {
  /** Does every road and every mix of two. */
  all: ShaderMaterial;
  /** The quickest one for what lies there now. While the land isn't changing, that's one that can do nothing else. */
  now(cover: { winter: number; wet: number; gravel: number }): ShaderMaterial;
  each: ShaderMaterial[];
}

export function groundMaterial(shade: Shade, mirror: Texture): GroundMaterial {
  const all = make(shade, mirror, '');
  // With plain numbers in their place, the compiler throws out everything that doesn't apply.
  const settled = new Map([[1, 0, 0], [0, 0, 0], [0, 1, 0], [0, 0, 1]].map(([winter, wet, gravel]) => {
    const numbers = `#define uWinter ${winter}.0\n#define uWet ${wet}.0\n#define uGravel ${gravel}.0\n`, one = make(shade, mirror, numbers);
    one.uniforms = all.uniforms;
    return [`${winter} ${wet} ${gravel}`, one] as const;
  }));
  return { all, now: ({ winter, wet, gravel }) => settled.get(`${winter} ${wet} ${gravel}`) ?? all, each: [...settled.values(), all] };
}

function make(shade: Shade, mirror: Texture, numbers: string): ShaderMaterial {
  return shade.material({
    own: {
      /** Edges of the paved road and width of a lane, in metres from the middle of yours. */
      uEdges: { value: [-2.35, 5.95, 3.6] },
      uMirror: { value: mirror },
      uMirrorMatrix: { value: new Matrix4() },
      uMirrorOn: { value: 0 },
      /** Two yellow lines down the middle, or else one of white dashes. */
      uYellow: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 road; // along it, metres left of your lane's middle, and how much of a town it is, with 2 more where the other lane is on the right
      attribute vec4 bare; // the ground under the snow, see bareAt
      uniform float uWinter;
      varying vec3 vPos, vNormal, vRoad;
      void main() {
        vPos = position;
        vNormal = normal;
        if (bare.x > 0.5) {
          // Where something was dug out before, that stays.
          vPos.y = mix(min(position.y, bare.y), position.y, uWinter);
          if (position.y > bare.y) vNormal = mix(vec3(bare.z, sqrt(1.0 - dot(bare.zw, bare.zw)), bare.w), normal, uWinter);
        }
        float other = step(1.5, road.z);
        vRoad = vec3(road.x, mix(road.y, -road.y, other), road.z - 2.0 * other);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vPos, 1.0);
      }`,
    fragmentShader: numbers + FRAGMENT,
  });
}

const FRAGMENT = /* glsl */ `
uniform vec3 uEdges, uDust;
uniform float uGrip, uMirrorOn, uGlitter, uYellow, uDry, uReal;
uniform vec3 uBlown;
uniform sampler2D uMirror, uStones, uBlades;
uniform mat4 uMirrorMatrix;
varying vec3 vPos, vNormal, vRoad;
${MEADOW}

vec2 slope(vec4 t) { return t.rg * 2.0 - 1.0; }
float stripe(float n, float mid, float half_) {
  float w = max(fwidth(n), 1e-4);
  return clamp((half_ - abs(n - mid)) / w + 0.5, 0.0, 1.0) * min(1.0, half_ * 2.0 / w);
}

/** Rings from raindrops in standing water, as a slope. One drop after another in every small square. */
vec2 rings(vec2 w, float scale, float shift) {
  vec2 p = w * scale + shift, cell = floor(p);
  vec4 dice = textureLod(uNoise, (cell + 0.5) * 0.1313 + shift, 0.0);
  float clock = uTime * (1.1 + dice.b * 0.5) + dice.a * 9.0, life = fract(clock);
  vec2 from = fract(p) - 0.5 - (fract(vec2(dice.a, dice.b) * (floor(clock) * 7.31 + 3.7)) - 0.5) * 0.5;
  float r = length(from), wave = (r - life * 0.42) * 34.0;
  return from / max(r, 0.02) * sin(wave) * exp(-wave * wave * 0.12) * (1.0 - life) * smoothstep(0.5, 0.36, r);
}

/** The car's own lamps in a wet road: long soft streaks on rough stone, short bright ones in a puddle. */
vec3 lampStreaks(vec3 R, float rough) {
  vec3 d = uCar.xyz - vPos;
  if (dot(d, d) > 3600.0) return vec3(0.0);
  vec3 sum = vec3(0.0);
  float tight = mix(900.0, 130.0, rough), strength = mix(2.2, 0.75, rough);
  for (int k = 0; k < 2; k++) {
    float side = k == 0 ? 1.0 : -1.0;
    vec3 across = vec3(-uCarDir.y, 0.0, uCarDir.x) * side, along = vec3(uCarDir.x, 0.0, uCarDir.y);
    vec3 tail = normalize(d - along * uTail.x + across * uTail.z + vec3(0.0, uTail.y, 0.0)) - R, head = normalize(d + along * uHead.x + across * uHead.z + vec3(0.0, uHead.y, 0.0)) - R;
    tail.y *= 0.2 + 0.5 * (1.0 - rough);
    head.y *= 0.2 + 0.5 * (1.0 - rough);
    sum += RED * (uLamps.y * 0.7 + uLamps.z * 1.6) * exp(-dot(tail, tail) * tight) * step(0.0, dot(vPos - uCar.xyz, -along) - 2.0);
    sum += WARM * uLamps.x * 2.0 * exp(-dot(head, head) * tight) * step(0.0, dot(vPos - uCar.xyz, along) - 2.0);
  }
  return sum * strength;
}

/**
 * Bare rock: layers that tilt a little, broken up by cracks. It's painted from two sides, whichever the face looks to,
 * so nothing is drawn out along a slope. n is how much it turns the surface.
 */
vec3 rock(vec3 p, vec3 up, vec4 broad, vec4 fine, out vec2 n) {
  vec2 side = up.xz * up.xz;
  side /= side.x + side.y + 1e-4;
  // The face seen from the east or west, and from the north or south.
  vec2 a = vec2(p.z, p.y * 1.25), b = vec2(p.x + 7.3, p.y * 1.25);
  vec4 bump = texture2D(uBumps, a * 0.11) * side.x + texture2D(uBumps, b * 0.11) * side.y;
  vec4 stone = texture2D(uNoise, a * vec2(0.045, 0.16)) * side.x + texture2D(uNoise, b * vec2(0.045, 0.16)) * side.y;
  vec4 chips = texture2D(uBumps, a.yx * 0.47) * side.x + texture2D(uBumps, b.yx * 0.47) * side.y;
  // Big slabs turn the light, small chips only a little: strong small bumps read as black speckles in a low sun.
  n = slope(bump) * 0.95 + slope(chips) * 0.3 + (bump.ba * 2.0 - 1.0) * 0.2;
  // Warm grey beds of stone, lighter ledges standing out of darker ones, bands where the layers lie.
  float ledge = smoothstep(0.32, 0.68, stone.r * 0.7 + fine.r * 0.3), crack = smoothstep(0.1, 0.0, stone.g);
  float beds = 0.86 + 0.14 * smoothstep(-0.6, 0.9, sin(p.y * 1.7 + stone.b * 4.0 + broad.g * 3.0));
  vec3 c = mix(vec3(0.12, 0.112, 0.102), vec3(0.27, 0.258, 0.236), ledge) * (0.8 + 0.36 * broad.r) * beds;
  return mix(c, uGrass * 0.62, uDry * 0.6) * (1.0 - 0.3 * crack) * mix(1.0, 0.55, uWet);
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
  // Open grass needs none of the small stuff, and there is a lot of it in the picture.
  bool field = uWinter == 0.0 && past > 2.4;
  vec4 grit = vec4(0.5), scuffs = vec4(0.5);
  if (!field) grit = texture2D(uNoise, turn * w * 1.27);
  vec2 lumps = slope(texture2D(uBumps, w * 0.071)) * 0.6 + slope(texture2D(uBumps, turn * w * 0.37)) * 0.5;
  vec2 crumbs = vec2(0.0);
  if (dist < 45.0 && !field) {
    vec4 t = texture2D(uBumps, turn * w * 1.13);
    crumbs = (slope(t) * 0.5 + (t.ba * 2.0 - 1.0) * 0.6) * smoothstep(45.0, 25.0, dist);
  }

  vec3 up = normalize(vNormal);
  // Below 0 it's a side street's verge: the town's lawn, without a kerb or a pavement.
  float town = abs(vRoad.z), paved = smoothstep(0.4, 0.6, vRoad.z);
  // Too steep for earth or for much snow to stay on.
  float cliff = uReal > 0.0 ? uReal * smoothstep(0.83, 0.71, up.y + (mid.r - 0.5) * 0.3 + (fine.r - 0.5) * 0.2) * smoothstep(1.5, 4.0, past) : 0.0;
  float berm = smoothstep(0.0, 0.5, past) * (1.0 - smoothstep(1.8, 4.2, past));

  // Where tyres run, in your lane and in the other one.
  float lane = uEdges.z;
  float wander = n + (wide.r - 0.5) * 0.4 + (mid.r - 0.5) * 0.16;
  float a = abs(abs(wander) - 0.77), b = abs(abs(wander - lane) - 0.77);
  float ours = exp(-a * a * 13.0), theirs = exp(-b * b * 13.0), wheel = min(1.0, ours + theirs * 0.9);
  if (past < 1.0) scuffs = texture2D(uNoise, vec2(s * 0.14, n * 0.62));
  float blotch = mid.r * 0.55 + fine.r * 0.3 + scuffs.r * 0.15;

  // Paint, worn by tyres.
  float worn = clamp(0.95 - smoothstep(0.5, 0.75, grit.b * 0.6 + fine.r * 0.5) * 0.6, 0.0, 1.0);
  float dash = abs(fract(s / 6.0) - 0.5) * 6.0, dashed = stripe(n, lane * 0.5, 0.06) * (1.0 - smoothstep(1.97, 2.03, dash));
  float middle_ = mix(dashed, stripe(n, lane * 0.5 - 0.11, 0.055) + stripe(n, lane * 0.5 + 0.11, 0.055), uYellow);
  float white = stripe(n, -lane * 0.5 + 0.06, 0.06) + stripe(n, lane * 1.5 - 0.06, 0.06);

  // Snow goes in patches: thin places first, the ploughed bank last.
  float lying = uWinter;
  if (uWinter > 0.0 && uWinter < 1.0) {
    float thick = clamp((wide.r * 0.25 + mid.r * 0.35 + fine.r * 0.3 + grit.r * 0.1 - 0.3) * 2.2, 0.0, 0.8);
    lying = smoothstep(0.0, 0.14, uWinter * 0.94 - max(0.0, thick - berm * 0.2));
  }

  // What the light needs to know about this spot: its colour and the way it faces, how much of a mirror it
  // is and how blurred a one, how much light bleeds through it, how much sky gets in, and how light shows from behind.
  vec3 albedo = vec3(0.0), N = up;
  float gloss = 0.0, cloudy = 1.0, sheen = 0.0, hollow = 1.0, leafy = 0.0, pool = 0.0;

  if (lying > 0.0) {
    // ---- snow ----
    vec2 dent = lumps * mix(0.32, 0.46, berm) + crumbs * mix(0.18, 0.3, berm);
    N = normalize(up + vec3(dent.x, 0.0, dent.y));
    albedo = vec3(0.86, 0.895, 0.94) * (0.93 + 0.1 * wide.r);
    // Ploughed snow is a little grey from the road.
    albedo *= mix(1.0, 0.8 + 0.22 * fine.r, berm * 0.7) * (0.9 + 0.12 * grit.r + 0.1 * (fine.r - 0.4));
    sheen = 1.0;
    hollow = 1.0 - 0.22 * smoothstep(0.45, 0.0, abs(past - 0.05));

    if (cliff > 0.0) {
      vec2 face;
      vec3 stone = rock(vPos, up, mid, fine, face);
      // It stays on the ledges.
      float shows = cliff * smoothstep(0.34, 0.56, fine.r * 0.3 + mid.r * 0.3 + 0.2 + face.y * 0.14);
      albedo = mix(albedo, stone * 0.85, shows);
      N = normalize(mix(N, normalize(up + vec3(face.x, 0.0, face.y)), shows));
      sheen *= 1.0 - shows;
    }

    // ---- road ----
    // The field thins out into the road in long uneven waves, then a dusting, then loose crumbs.
    float rim = past + (wide.r - 0.5) * 0.9 + (texture2D(uNoise, w * 0.045, 1.5).r - 0.5) * 1.1 + (texture2D(uNoise, turn * w * 0.16, 2.0).r - 0.5) * 0.6;
    float powder = smoothstep(-0.8, 0.3, rim);
    float loose_ = powder + ((fine.r - 0.5) * 0.4 + (grit.r - 0.5) * 0.3) * (1.0 - abs(powder * 2.0 - 1.0));
    float road = (1.0 - smoothstep(0.12, 0.88, loose_)) * (1.0 - 0.6 * smoothstep(0.66, 0.72, grit.r * 0.7 + fine.b * 0.3) * smoothstep(-1.4, -0.3, rim));
    if (road > 0.0) {
      float g = uGrip;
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
      float through = worn * mix(0.62 - 0.3 * milk, 1.0, 1.0 - ice);
      base = mix(base, mix(vec3(0.64, 0.65, 0.64), vec3(0.6, 0.385, 0.045), uYellow), middle_ * through);
      base = mix(base, vec3(0.64, 0.65, 0.64), white * through);

      // Packed snow: pressed grey and slightly glassy where tyres run, crumbly between.
      vec3 packed = mix(vec3(0.76, 0.805, 0.86), vec3(0.4, 0.465, 0.54), wheel * (0.55 + 0.6 * scuffs.r));
      packed *= 0.8 + 0.22 * blotch + 0.18 * grit.r;
      packed = mix(packed, mix(vec3(0.4, 0.45, 0.52), vec3(0.5, 0.39, 0.17), uYellow), middle_ * worn * 0.42);
      packed = mix(packed, vec3(0.4, 0.45, 0.52), white * worn * 0.36);

      vec2 onIce = lumps * 0.013 + crumbs * mix(0.002, 0.03, milk);
      vec2 rough = mix(mix(crumbs * 0.2, onIce, ice), lumps * 0.2 + crumbs * 0.3, snow);
      albedo = mix(albedo, mix(base, packed, snow), road);
      N = normalize(mix(N, normalize(up + vec3(rough.x, 0.0, rough.y)), road));
      float damp = (1.0 - ice) * (1.0 - dry) * 0.55;
      gloss = road * (1.0 - snow) * max(ice, damp) + road * snow * wheel * 0.16 * smoothstep(0.5, 0.2, g);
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
  }

  if (lying < 1.0) {
    // ---- bare ground ----
    vec3 color, M = up;
    float shine = 0.0, blur = 1.0, sky = 1.0, green = 0.0;
    float near = smoothstep(30.0, 8.0, dist);
    // Where the road crumbles away into the verge, and where the grass begins.
    float brink = past + ((fine.r - 0.5) * mix(0.2, 0.5, uGravel) + (mid.r - 0.5) * mix(0.24, 0.7, uGravel)) * (1.0 - paved);
    float crumbled = smoothstep(-0.03, mix(0.05, 0.3, uGravel), brink), road = 1.0 - crumbled;
    float grass = smoothstep(0.1, 0.75, past + (mid.r - 0.5) * 1.5 + (fine.r - 0.5) * 0.9 - 0.12 - 0.2 * uGravel);
    grass = mix(grass, 1.0, paved);
    // In dry country most of it is sand and stones, with scrub here and there.
    grass *= 1.0 - uDry * (1.0 - 0.6 * scrub(mid.r, fine.r));
    vec4 pebbles = vec4(0.5);
    if (grass < 1.0) pebbles = texture2D(uStones, turn * w * 0.83);

    if (road < 1.0) {
      vec3 light, dark;
      meadow(w, wide.r, mid.r, past, town, light, dark);
      // Blades at two sizes: real ones close by, and tufts that still show from a hill.
      vec4 blades = texture2D(uBlades, w * 0.47), tufts = texture2D(uBlades, turn * w * 0.11);
      float tip = mix(tufts.r * 1.15, blades.r * 0.62 + tufts.r * 0.5, 0.35 + 0.45 * near);
      color = mix(dark, light, clamp(tip * 1.25, 0.0, 1.2)) * (0.86 + 0.3 * mix(tufts.g, blades.g, near * 0.6));
      // Between tufts you look into shade.
      sky = mix(0.72, 1.0, clamp(tip * 1.6, 0.0, 1.0));
      vec2 lean = (tufts.ba - 0.5) * 1.1 + (blades.ba - 0.5) * 0.7 * near + lumps * 0.22;
      M = normalize(up + vec3(lean.x, 0.0, lean.y));
      green = 1.0;
      if (grass < 1.0) {
        // Worn earth with stones the road has lost.
        vec3 earth = mix(vec3(0.15, 0.135, 0.105), uDust * 0.62, uGravel * 0.8) * (0.62 + 0.5 * mid.r) * (0.75 + 0.9 * pebbles.r);
        earth = mix(earth, mix(vec3(0.3, 0.295, 0.27), uDust * 0.8, uGravel) * (0.5 + 0.8 * pebbles.g), smoothstep(0.35, 0.6, pebbles.r) * 0.8);
        vec3 sand = uGrass * (0.66 + 0.3 * mid.r + 0.14 * wide.r) * (0.84 + 0.3 * fine.r * near) * mix(1.0, 0.82 + 0.5 * pebbles.r, near);
        // Far off, the scrub is only dots.
        sand = mix(sand, uLeafDark * 0.9, smoothstep(0.56, 0.68, fine.r * 0.6 + mid.r * 0.4) * 0.4 * smoothstep(14.0, 50.0, dist));
        earth = mix(earth, sand, uDry * smoothstep(-0.2, 1.6, past + (mid.r - 0.5) * 2.0));
        color = mix(earth, color, grass);
        M = normalize(mix(up + vec3(pebbles.b - 0.5, 0.0, pebbles.a - 0.5) * 1.3 * near, M, grass));
        green = grass;
        sky = mix(0.95, sky, grass);
      }
      if (cliff > 0.0) {
        vec2 face;
        vec3 stone = rock(vPos, up, mid, fine, face);
        color = mix(color, stone, cliff);
        M = normalize(mix(M, normalize(up + vec3(face.x, 0.0, face.y)), cliff));
        green *= 1.0 - cliff;
        sky = mix(sky, 0.9, cliff);
      }
      color *= mix(vec3(1.0), vec3(0.62, 0.7, 0.66), uWet * (1.0 - cliff));
      shine = uWet * 0.1;
      if (paved > 0.0 && past < 2.4) {
        // A kerb of long stones, then slabs, then the lawn.
        float soft = fwidth(past) + 0.004, behind = smoothstep(2.05 + soft, 2.05 - soft, past) * paved, kerb = smoothstep(0.17 + soft, 0.17 - soft, past);
        float each_ = mix(1.55, 0.92, kerb), along = abs(fract(s / each_) - 0.5) * each_, joint = smoothstep(0.012 + fwidth(s), 0.0, each_ * 0.5 - along);
        joint = max(joint * 0.6, smoothstep(0.02 + soft, 0.0, abs(past - 0.17)));
        float slab = fract(sin(floor(s / each_) * 91.7 + kerb * 13.0) * 437.5);
        vec3 stone = mix(vec3(0.36, 0.352, 0.33), vec3(0.43, 0.425, 0.405), kerb) * (0.86 + 0.16 * slab) * (0.8 + 0.28 * fine.r + 0.16 * grit.r) * (1.0 - 0.5 * joint * smoothstep(40.0, 12.0, dist));
        color = mix(color, stone * mix(1.0, 0.5, uWet), behind);
        M = normalize(mix(M, normalize(up + vec3(crumbs.x, 0.0, crumbs.y) * 0.08), behind));
        green *= 1.0 - behind;
        sky = mix(sky, 1.0, behind);
        shine = mix(shine, uWet * 0.45, behind);
        blur = mix(blur, 0.7, behind);
      }
    }

    if (road > 0.0) {
      vec3 base = vec3(0.0);
      vec2 rough = vec2(0.0);
      float polish = 0.0, smear = 0.6;
      if (uGravel < 1.0) {
        // Asphalt: pale stone chips in grey binder, polished where tyres run, with a darker line of drips between.
        vec4 chips = texture2D(uStones, w * 2.3);
        float stone = mix(grit.b * 1.05, 0.36 + chips.r * 0.6 + chips.g * 0.22, smoothstep(22.0, 6.0, dist));
        float drips = exp(-wander * wander * 9.0) + exp(-(wander - lane) * (wander - lane) * 9.0);
        vec3 tar = vec3(0.112, 0.133, 0.155) * (0.5 + 1.0 * stone) * (0.78 + 0.44 * blotch);
        tar *= 1.0 - 0.13 * wheel - 0.16 * drips * scuffs.r;
        tar *= 1.0 - 0.2 * smoothstep(-0.7, 0.0, past) * fine.r;
        // Cracks sealed with tar. Thinner than a pixel far off, they fade instead of flickering.
        float cracked = texture2D(uNoise, w * 0.027).g, blur_ = max(fwidth(cracked), 0.003);
        float crack = (1.0 - smoothstep(0.009, 0.009 + blur_ * 1.5, cracked)) * min(1.0, 0.012 / blur_) * smoothstep(0.49, 0.54, wide.r);
        // Now and then a stretch of one lane was dug up and filled again, along the lane: a long strip in a wheel track or
        // the whole lane, darker while it's new and faded when it's old, with ragged edges and a seam of tar around it.
        float part = floor(s / 43.0), where_ = fract(sin(part * 91.7) * 4375.5), kind = fract(where_ * 17.0);
        float track_ = step(0.84, kind), reach_ = mix(3.0, 13.0, fract(where_ * 5.3));
        vec2 q = vec2(fract(s / 43.0) * 43.0 - 21.5 + (where_ - 0.5) * 12.0, n - (where_ > 0.5 ? 0.0 : lane) - track_ * (fract(where_ * 3.1) > 0.5 ? 0.77 : -0.77));
        float frayed = (mid.r - 0.5) * 0.7 + (fine.r - 0.5) * 0.45 + (grit.r - 0.5) * 0.12;
        float box = max(abs(q.x) - reach_, (abs(q.y) - mix(1.45, 0.55, track_)) * 2.2) + frayed;
        float patch_ = step(0.5, kind) * (1.0 - smoothstep(-0.12, 0.12, box));
        float seam_ = step(0.5, kind) * (1.0 - smoothstep(0.02, 0.02 + max(fwidth(box), 0.01) * 1.5, abs(box))) * smoothstep(45.0, 12.0, dist) * smoothstep(0.35, 0.55, grit.g + 0.25);
        tar = mix(tar, tar * mix(0.72, 0.92, fract(where_ * 7.3)) * (0.94 + 0.12 * grit.b), patch_);
        tar = mix(tar, tar * 0.45, 0.5 * seam_);
        tar = mix(tar, tar * 0.4, 0.75 * crack);
        rough = (chips.ba - 0.5) * 0.7 * near + crumbs * 0.08;

        if (uWet > 0.0) {
          tar *= mix(1.0, 0.17, uWet);
          // Water stands in the ruts, along the edges and wherever the road has sunk a little.
          float low = mid.r * 0.42 + wide.r * 0.3 + scuffs.r * 0.16 + fine.r * 0.12 + wheel * 0.05 + smoothstep(-1.3, -0.1, past) * 0.07;
          pool = smoothstep(0.545, 0.59, low) * uWet;
          rough = mix(rough * 0.5 + lumps * 0.02, vec2(0.0), pool);
          if (pool > 0.0 && dist < 34.0) rough += (rings(w, 2.9, 0.0) + rings(turn * w, 4.3, 0.37)) * 0.16 * pool * smoothstep(34.0, 14.0, dist);
          polish = uWet * mix(0.86, 1.0, pool);
          smear = mix(0.62, 0.03, pool);
        }
        tar = mix(tar, mix(vec3(0.62, 0.63, 0.61), vec3(0.62, 0.4, 0.035), uYellow) * mix(1.0, 0.5, uWet), middle_ * worn * (1.0 - 0.6 * pool));
        base = mix(tar, vec3(0.62, 0.63, 0.61) * mix(1.0, 0.5, uWet), white * worn * (1.0 - 0.6 * pool));
      }
      if (uGravel > 0.0) {
        // Gravel: pressed flat and pale where tyres run, loose in between and heaped along the edges.
        float track = clamp(ours * 1.15 + theirs * 0.75, 0.0, 1.0) * (0.75 + 0.5 * scuffs.r);
        float loose = clamp(1.05 - track * 1.25 + (blotch - 0.5) * 0.9 + smoothstep(-0.9, 0.0, past) * 0.35, 0.0, 1.0);
        vec4 small_ = texture2D(uStones, w * 1.9), big = texture2D(uStones, w * 0.62 + 0.21);
        float heap = mix(0.5 + 0.25 * fine.r, 0.22 + small_.r * 0.6 + pebbles.r * 0.55, loose * (0.35 + 0.65 * smoothstep(60.0, 12.0, dist)));
        float shade = mix(small_.g, pebbles.g, 0.5);
        vec3 tan_ = uDust * vec3(0.78, 0.84, 0.98);
        vec3 pressed = tan_ * vec3(1.08, 1.05, 1.0) * (0.9 + 0.2 * fine.r + 0.12 * (small_.g - 0.5));
        vec3 stones = mix(tan_ * vec3(0.8, 0.76, 0.72), tan_ * vec3(1.15, 1.16, 1.2), shade) * (0.5 + 0.72 * heap);
        vec3 gravel = mix(pressed, stones, loose) * (0.84 + 0.32 * mid.r);
        // A few stones big enough to pick up, most of them kicked to the side.
        float lone = smoothstep(0.5, 0.6, big.r) * step(0.82 - 0.5 * smoothstep(-1.0, 0.1, past), big.g) * loose;
        gravel = mix(gravel, tan_ * vec3(1.0, 1.12, 1.3) * (0.6 + 0.6 * big.g), lone * 0.7);
        vec2 bumpy = ((small_.ba - 0.5) * 0.7 + (pebbles.ba - 0.5) * 1.0) * loose * near + (big.ba - 0.5) * 1.3 * lone + lumps * 0.12 + crumbs * 0.12;
        base = mix(base, gravel, uGravel);
        rough = mix(rough, bumpy, uGravel);
      }
      color = mix(color, base, road);
      M = normalize(mix(M, normalize(up + vec3(rough.x, 0.0, rough.y)), road));
      shine = mix(shine, polish, road);
      blur = mix(blur, smear, road);
      sky = mix(sky, 1.0, road);
      green *= 1.0 - road;
      pool *= road;
    }

    float share = 1.0 - lying;
    albedo = mix(albedo, color, share);
    N = normalize(mix(N, M, share));
    gloss = mix(gloss, shine, share);
    cloudy = mix(cloudy, blur, share);
    sheen *= lying;
    hollow = mix(hollow, sky, share);
    leafy = green * share;
  }

  // ---- light ----
  vec2 car = carShadow(vPos);
  float sun = treeShadow(vPos) * car.y;
  float facing = dot(N, uKeyDir);
  // Light bleeds through the top of the snow, so the edge of shade is soft and blue. It comes through grass too.
  vec3 soft_ = max(vec3(0.0), (facing + vec3(0.12, 0.17, 0.26)) / vec3(1.12, 1.17, 1.26));
  vec3 blade = vec3(max(facing * 0.75 + 0.2, 0.0) + 0.5 * pow(max(dot(-V, uKeyDir), 0.0), 3.0));
  vec3 direct = uKey * mix(mix(vec3(max(facing, 0.0)), soft_, sheen), blade, leafy) * sun;
  vec3 sky = skyLight(N) * hollow * car.x;
  vec3 lamps = carLights(vPos, N) * mix(0.25, 1.0, car.x) + houseLight(vPos, N);
  vec3 c = albedo * (sky + direct + lamps);

  float grazing = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  c += uKey * sun * sheen * pow(grazing, 4.0) * 0.1 * max(0.0, dot(-V, uKeyDir));

  if (gloss > 0.01) {
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(dot(up, V), 0.0, 1.0), 4.2);
    vec3 seen = vec3(0.0);
    float mirrored = uMirrorOn * (1.0 - leafy);
    if (mirrored < 1.0) {
      // Trees along the road darken the low part of what the ice shows.
      float woods = smoothstep(0.3, 0.04, R.y + (texture2D(uNoise, vec2(atan(R.z, R.x) * 1.3, 0.2)).r - 0.5) * 0.25);
      seen = mix(skyColor(R), hazeColor(R) * 0.38, woods * 0.75);
    }
    if (mirrored > 0.0) {
      vec4 q = uMirrorMatrix * vec4(vPos, 1.0);
      vec2 uv = q.xy / q.w + (N.xz - up.xz) * vec2(0.5, 1.2);
      vec3 shown = textureLod(uMirror, uv, 0.6 + cloudy * 3.4).rgb;
      // Rough wet stone draws lights out into long streaks towards you.
      if (uWet > 0.0 && cloudy > 0.1) {
        float reach = cloudy * 0.085;
        shown = shown * 0.55 + 0.45 * textureLod(uMirror, uv - vec2(0.0, reach), 1.4 + cloudy * 2.8).rgb;
      }
      seen = mix(seen, shown, mirrored);
    }
    c = mix(c, seen, gloss * fresnel * (1.0 - cloudy * 0.45) * mix(0.04, 1.0, car.x * car.x));
    if (uWet > 0.0 && uCar.w > 0.0) c += uWet * gloss * (1.0 - leafy) * lampStreaks(R, cloudy);
    c += uKey * sun * gloss * (1.0 - leafy) * pow(max(dot(R, uKeyDir), 0.0), mix(900.0, 90.0, cloudy)) * mix(9.0, 1.2, cloudy);
  }

  #ifndef LOW
  // Single crystals that catch the light and wink as you move.
  float close = smoothstep(26.0, 3.0, dist) * max(sheen, uGlitter * 0.5 * lying);
  if (close > 0.0) {
    float grains = texture2D(uNoise, w * 3.1 + V.xz * 0.35).a * texture2D(uNoise, turn * w * 2.7 - V.zx * 0.3).a;
    c += smoothstep(0.86, 0.97, grains) * close * (direct * 1.6 + lamps * 1.1 + sky * 0.5) * (1.0 + 2.5 * uGlitter);
  }
  #endif

  gl_FragColor = finish(throughHaze(c, vPos), 1.0);
  ${END}
}`;
