/** The look of the land: low sun from the north west, cool shade, woods drawn tree by tree, and whatever season it is. */
import { seasonGlsl } from './seasons';

/** Shared by the painter, the ground and the roads, so all three agree on where the ground is. */
export const heightGlsl = /* glsl */ `
  uniform highp sampler2D uHeights0, uHeights1;
  uniform highp sampler2D uShown0, uShown1;
  /** Where the eye looks, in height points from the block's corner, then points per metre, then points along a side. */
  uniform highp vec4 uBlock0, uBlock1;
  /** Corner square of the block in its own wrapped grid, and how many squares it holds. */
  uniform highp vec3 uCorner0, uCorner1;
  /** Land that isn't here yet lies flat at uBlank. */
  uniform float uBase, uBlank, uLift;

  float point(highp sampler2D h, ivec2 p, vec3 corner, float size) {
    ivec2 q = ivec2(mod(vec2(p) + corner.xy * 256.0, size));
    return texelFetch(h, q, 0).r;
  }
  float smoothPoint(highp sampler2D h, vec2 at, vec3 corner, float size) {
    vec2 p = at - 0.5, f = fract(p);
    ivec2 i = ivec2(floor(p)), top = ivec2(size) - 1;
    float a = point(h, clamp(i, ivec2(0), top), corner, size), b = point(h, clamp(i + ivec2(1, 0), ivec2(0), top), corner, size);
    float c = point(h, clamp(i + ivec2(0, 1), ivec2(0), top), corner, size), d = point(h, clamp(i + ivec2(1, 1), ivec2(0), top), corner, size);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float shownAt(sampler2D shown, vec2 at, vec3 corner) {
    vec2 square = floor(at / 256.0);
    if (any(lessThan(square, vec2(0.0))) || any(greaterThanEqual(square, vec2(corner.z)))) return 0.0;
    return texelFetch(shown, ivec2(mod(square + corner.xy, corner.z)), 0).r;
  }
  /** Metres above the sea, for metres east and south of the spot looked at. */
  float realHeight(vec2 m) {
    float h = uBlank;
    vec2 a = uBlock0.xy + m * uBlock0.z, b = uBlock1.xy + m * uBlock1.z;
    float s0 = shownAt(uShown0, a, uCorner0), s1 = shownAt(uShown1, b, uCorner1);
    if (s0 > 0.0 && s1 < 1.0) h = mix(h, smoothPoint(uHeights0, a, uCorner0, uBlock0.w), s0);
    if (s1 > 0.0) h = mix(h, smoothPoint(uHeights1, b, uCorner1, uBlock1.w), s1);
    return h;
  }
  float asDrawn(float h) { return uBase + (h - uBase) * uLift; }
  float groundHeight(vec2 m) { return asDrawn(realHeight(m)); }`;

/** Works out the light on one square once: sun on the slope, how hollow it lies, how steep it is, and whether a ridge shades it. */
export const bakeShader = {
  vertexShader: /* glsl */ `
    in vec3 position;
    out vec2 vAt;
    void main() {
      vAt = position.xy * 0.5 + 0.5;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    precision highp int;
    uniform highp sampler2D uHeights;
    uniform float uSize, uTexel;
    uniform vec2 uSlot;
    uniform float uNear[9];
    in vec2 vAt;
    out vec4 result;

    /** Height at a point counted from this square's corner. Stays inside when the next square isn't here yet. */
    float h(ivec2 p) {
      ivec2 square = clamp(ivec2(floor(vec2(p) / 256.0)), ivec2(-1), ivec2(1));
      if (uNear[(square.y + 1) * 3 + square.x + 1] < 0.5) p = clamp(p, ivec2(0), ivec2(255));
      return texelFetch(uHeights, ivec2(mod(uSlot * 256.0 + vec2(p), uSize)), 0).r;
    }
    float flat_(vec2 at) {
      vec2 p = at - 0.5, f = fract(p);
      ivec2 i = ivec2(floor(p));
      return mix(mix(h(i), h(i + ivec2(1, 0)), f.x), mix(h(i + ivec2(0, 1)), h(i + ivec2(1, 1)), f.x), f.y);
    }
    /** A smooth surface through the points: height, then slope east and south. */
    vec3 curved(vec2 at) {
      vec2 p = at - 0.5, f = fract(p);
      ivec2 i = ivec2(floor(p));
      vec2 f2 = f * f, f3 = f2 * f;
      vec4 wx = vec4(1.0 - 3.0 * f.x + 3.0 * f2.x - f3.x, 4.0 - 6.0 * f2.x + 3.0 * f3.x, 1.0 + 3.0 * f.x + 3.0 * f2.x - 3.0 * f3.x, f3.x) / 6.0;
      vec4 wy = vec4(1.0 - 3.0 * f.y + 3.0 * f2.y - f3.y, 4.0 - 6.0 * f2.y + 3.0 * f3.y, 1.0 + 3.0 * f.y + 3.0 * f2.y - 3.0 * f3.y, f3.y) / 6.0;
      vec4 dx = vec4(-0.5 + f.x - 0.5 * f2.x, -2.0 * f.x + 1.5 * f2.x, 0.5 + f.x - 1.5 * f2.x, 0.5 * f2.x);
      vec4 dy = vec4(-0.5 + f.y - 0.5 * f2.y, -2.0 * f.y + 1.5 * f2.y, 0.5 + f.y - 1.5 * f2.y, 0.5 * f2.y);
      vec3 sum = vec3(0.0);
      for (int r = 0; r < 4; r++) {
        vec4 line = vec4(h(i + ivec2(-1, r - 1)), h(i + ivec2(0, r - 1)), h(i + ivec2(1, r - 1)), h(i + ivec2(2, r - 1)));
        float across = dot(line, wx);
        sum += vec3(across * wy[r], dot(line, dx) * wy[r], across * dy[r]);
      }
      return sum;
    }
    const vec2 TO_SUN = vec2(-0.82, -0.57);
    const float SUN_RISE = 0.5;

    void main() {
      vec2 at = vAt * 256.0;
      vec3 c = curved(at);
      vec2 slope = c.yz / uTexel;
      float steep = length(slope);
      // Gentle country still deserves a shape, so small slopes count for more than steep ones.
      vec2 drawn = slope * (1.25 + 2.4 / (1.0 + steep * 22.0));
      vec3 normal = normalize(vec3(-drawn, 1.0));
      vec3 sun = normalize(vec3(TO_SUN, SUN_RISE));
      float lit = max(0.0, dot(normal, sun)) / sun.z;

      // Walk toward the sun and see whether a ridge stands in the way.
      float blocked = 0.0;
      for (float t = 1.5; t < 72.0; t *= 1.16) {
        vec2 p = at + TO_SUN * t;
        blocked = max(blocked, (flat_(p) - c.x - t * uTexel * SUN_RISE) / (uTexel * (0.8 + t * 0.12)));
      }
      float sunlight = 1.0 - smoothstep(0.0, 1.0, blocked);

      // Valleys gather blue light, ridges catch white.
      float around = 0.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7854;
        around += flat_(at + vec2(cos(a), sin(a)) * 7.0);
      }
      float hollow = clamp((around / 8.0 - c.x) / (uTexel * 2.4), -1.0, 1.0);

      result = vec4(clamp(lit * 0.5, 0.0, 1.0), hollow * 0.5 + 0.5, clamp(steep / 1.5, 0.0, 1.0), sunlight);
    }`,
};

/** Soft lumps, the same everywhere on Earth. `uHome` wraps every 65536 metres, and so do these. */
const noiseGlsl = /* glsl */ `
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 at, float size) {
    vec2 p = at / size, i = floor(p), f = fract(p);
    float most = 65536.0 / size;
    f = f * f * (3.0 - 2.0 * f);
    vec2 a = mod(i, most), b = mod(i + 1.0, most);
    return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
  }`;

/** The sky in one direction. Far land fades into the same colours. Needs `season()` first. */
const skyGlsl = /* glsl */ `
  /** Toward the sun, on the flat: east and south. */
  uniform vec2 uSun;
  vec3 skyline(vec2 way) {
    return mix(look(SKY), look(GLOW), 0.55 * pow(max(0.0, dot(way, uSun) * 0.5 + 0.5), 3.0));
  }
  vec3 skyAt(vec3 way) {
    float up = max(0.0, way.y);
    return mix(skyline(normalize(way.xz)), look(TOP), 1.0 - exp(-up * 5.5));
  }`;

export const skyShader = {
  vertexShader: /* glsl */ `
    in vec3 position;
    uniform mat4 uBack;
    out vec3 vWay;
    void main() {
      vec4 far = uBack * vec4(position.xy, 1.0, 1.0);
      vWay = far.xyz / far.w;
      gl_Position = vec4(position.xy, 1.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    precision highp int;
    ${seasonGlsl}
    ${skyGlsl}
    in vec3 vWay;
    out vec4 result;
    void main() {
      season();
      result = vec4(skyAt(normalize(vWay)), 1.0);
    }`,
};

export const groundShader = {
  vertexShader: /* glsl */ `
    precision highp float;
    precision highp int;
    in vec3 position;
    uniform mat4 projectionMatrix, viewMatrix;
    uniform vec3 uGrid;
    ${heightGlsl}
    out vec2 vGround;
    out float vHigh;
    void main() {
      vec2 m = position.xy * uGrid.z + uGrid.xy;
      vGround = m;
      vHigh = realHeight(m);
      gl_Position = projectionMatrix * viewMatrix * vec4(m.x, asDrawn(vHigh), m.y, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    precision highp int;
    uniform sampler2D uPicture0, uPicture1;
    /** What lies there: water, woods, houses, fields. */
    uniform sampler2D uCover0, uCover1;
    ${heightGlsl}
    ${seasonGlsl}
    ${skyGlsl}
    ${noiseGlsl}
    uniform float uDistance;
    /** Size of a tree's cell in metres, how far it is toward the next size, how squeezed the ground looks from here, and 0 while the rows are set anew. */
    uniform vec4 uTrees;
    /** The trees stand in rows across the view. Where the middle is, in cells, and which way the view faces: its cosine and sine. */
    uniform vec2 uTreeHome, uFacing;
    /** What's level in the picture, as the rows count. */
    uniform vec2 uLevel;
    /** Where the middle of the view is, for the noise, in metres. */
    uniform vec2 uHome;
    uniform float uTreeline;
    uniform vec3 uEye;
    in vec2 vGround;
    in float vHigh;
    out vec4 result;

    /** One little tree to a cell, its left side in the sun: a pointed one, or a round one when \`leafy\` says so. */
    vec2 tree(vec2 p, vec2 up_, float squat, float thick, float leafy) {
      vec2 cell = floor(p), f = fract(p) - 0.5;
      // Straight up in the picture is straight away from the eye, and its foot is level.
      f = vec2(f.x * up_.y - f.y * up_.x, uLevel.y * f.x - uLevel.x * f.y) / (uLevel.x * up_.y - uLevel.y * up_.x) - vec2(0.0, 0.46);
      float a = hash(cell), b = hash(cell + 71.7), c = hash(cell + 19.3);
      if (c > thick) return vec2(0.0);
      float soft = fwidth(p.x) * 0.8 + 0.02;
      if (hash(cell + 43.1) < leafy) {
        vec2 r = vec2(0.27 + 0.08 * a, (0.3 + 0.1 * b) * squat);
        f -= vec2((a - 0.5) * 0.3, -r.y - (0.9 - 2.0 * r.y) * fract(b * 7.3));
        float from = length(f / r) + 0.07 * sin(atan(f.y, f.x) * 5.0 + a * 40.0);
        float body = smoothstep(1.0 + soft * 2.0, 1.0 - soft * 2.0, from);
        return vec2(body, body * smoothstep(0.25, -0.75, f.x / r.x + f.y / r.y * 0.8));
      }
      float tall = (0.62 + 0.3 * b) * squat, wide = 0.2 + 0.1 * a;
      f -= vec2((a - 0.5) * (0.96 - 2.0 * wide), -(0.94 - tall) * fract(b * 7.3));
      float up = -f.y / tall;
      float edge = wide * (1.0 - up) * (0.82 + 0.18 * sin(up * 19.0)) - abs(f.x);
      float body = smoothstep(-soft, soft, edge) * step(0.0, up) * step(up, 1.0);
      return vec2(body, body * smoothstep(0.1, -0.06, f.x));
    }
    /** Four loose rows laid over each other, so no grid shows. */
    vec2 forest(vec2 p, vec2 up_, float squat, float thick, float leafy) {
      vec2 all = vec2(0.0);
      for (int i = 0; i < 4; i++) {
        float n = float(i);
        vec2 one = tree(p * vec2(1.0, uTrees.z) + vec2(n * 0.37 + 11.0 * n, n * 0.25), up_, squat, thick, leafy);
        if (one.x > 0.0) all = mix(all, vec2(1.0, one.y), one.x);
      }
      return all;
    }

    void main() {
      season();
      vec2 a = uBlock0.xy + vGround * uBlock0.z, b = uBlock1.xy + vGround * uBlock1.z;
      float s0 = shownAt(uShown0, a, uCorner0), s1 = shownAt(uShown1, b, uCorner1);
      vec4 light = vec4(0.5, 0.5, 0.0, 1.0), cover = vec4(0.0);
      if (s0 > 0.0 && s1 < 1.0) {
        vec2 at = (a / 256.0 + uCorner0.xy) / uCorner0.z;
        light = mix(light, texture(uPicture0, at), s0);
        cover = mix(cover, texture(uCover0, at), s0);
      }
      if (s1 > 0.0) {
        vec2 at = (b / 256.0 + uCorner1.xy) / uCorner1.z;
        light = mix(light, texture(uPicture1, at), s1);
        cover = mix(cover, texture(uCover1, at), s1);
      }
      vec3 mood = look(MOOD), extra = look(EXTRA);
      float lit = light.r * 2.0, hollow = light.g * 2.0 - 1.0, steep = light.b * 1.5;

      // Lumps of four sizes. Those smaller than a pixel are left out, or they'd sparkle.
      vec2 w = uHome + vGround;
      float point = max(length(dFdx(vGround)), length(dFdy(vGround)) * 0.6);
      float n1 = mix(0.5, noise(w, 2048.0), smoothstep(700.0, 250.0, point));
      float n2 = mix(0.5, noise(w + 60.0 * n1 * vec2(6.0, 4.0), 512.0), smoothstep(240.0, 90.0, point));
      float n3 = mix(0.5, noise(w + n2 * 70.0, 128.0), smoothstep(90.0, 30.0, point));
      float n4 = mix(0.5, noise(w, 16.0), smoothstep(11.0, 3.5, point));
      float n5 = mix(0.5, noise(w, 4.0), smoothstep(2.6, 0.8, point));
      float rough = n3 * 0.5 + n4 * 0.3 + n5 * 0.2;

      // ---- what the ground is made of ----
      float blotch = n1 * 0.35 + n2 * 0.4 + rough * 0.25;
      vec3 earth = mix(look(GROUND), look(GROUND_DARK), smoothstep(0.38, 0.78, blotch + hollow * 0.16) * 0.75 * mood.y);
      earth = mix(earth, look(PATCH), smoothstep(0.52, 0.2, n2 * 0.55 + n3 * 0.45 + hollow * 0.1) * 0.6 * mood.y);
      float alpine = smoothstep(-260.0, 160.0, vHigh - uTreeline + (n2 + n3 - 1.0) * 320.0) * (1.0 - extra.x);
      earth = mix(earth, look(HIGH) * (0.9 + 0.2 * n3), alpine * 0.85);
      // Each field has a colour of its own, and rows in it up close.
      if (cover.a > 0.02) {
        vec2 plot = floor((w + vec2(0.0, hash(floor(w.xx / 512.0)) * 300.0)) / vec2(512.0, 384.0));
        float crop = hash(plot);
        vec3 grown = mix(look(FIELD), look(GROUND_DARK), smoothstep(0.35, 0.9, crop) * 0.8);
        grown = mix(grown, look(GROUND), smoothstep(0.2, 0.0, abs(crop - 0.5)) * 0.6);
        earth = mix(earth, grown, smoothstep(0.3, 0.7, cover.a) * 0.7 * mood.y);
      }
      // Scree and bare rock. Snow doesn't hold on the steepest faces either.
      float bare = smoothstep(mix(0.5, 0.62, extra.x), mix(0.85, 1.0, extra.x), steep + alpine * 0.22 + (rough - 0.5) * 0.7);
      earth = mix(earth, look(ROCK) * (0.82 + 0.36 * n3), bare * mix(0.8, 0.62, extra.x));
      // A few drifts stay all summer where the sun doesn't reach.
      float drift = smoothstep(0.1, 0.32, hollow + steep * 0.16 + (n3 - 0.5) * 0.35 - 0.12) * smoothstep(0.75, 1.0, alpine) * smoothstep(60.0, 320.0, vHigh - uTreeline);
      earth = mix(earth, vec3(0.97, 0.97, 0.98), drift * 0.8);
      earth = mix(earth, look(TOWN), smoothstep(0.2, 0.8, cover.b) * 0.62);

      // ---- the light on it ----
      float cloud = 1.0 - 0.5 * smoothstep(0.52, 0.74, noise(w + vec2(900.0, 300.0) + n2 * 500.0, 4096.0)) * (1.0 - extra.x);
      float sunlight = light.a * mood.x * cloud;
      float hollowed = clamp(hollow, 0.0, 1.0);
      vec3 shade = mix(look(SHADE_DEEP), look(SHADE), clamp(lit * 0.6 + 0.3 - hollow * 0.4, 0.0, 1.0));
      vec3 sunny = lit < 1.0 ? mix(shade, look(LEVEL), smoothstep(0.12, 1.0, lit)) : mix(look(LEVEL), look(BRIGHT), smoothstep(1.0, 1.8, lit));
      sunny *= 1.0 - 0.07 * smoothstep(0.15, 0.6, steep) * (1.0 - smoothstep(1.0, 2.0, lit)) - 0.05 * hollowed;
      vec3 tone = mix(shade, sunny, sunlight);
      // The woods throw a shadow on the open ground beside them.
      vec2 toward = uSun * mix(28.0, 60.0, smoothstep(4.0, 30.0, point));
      float above = s1 > 0.5 ? texture(uCover1, ((b + toward * uBlock1.z) / 256.0 + uCorner1.xy) / uCorner1.z).g : texture(uCover0, ((a + toward * uBlock0.z) / 256.0 + uCorner0.xy) / uCorner0.z).g;
      tone *= 1.0 - 0.3 * mood.x * clamp(above - cover.g, 0.0, 1.0);
      tone *= 1.0 + (rough - 0.5) * mix(0.3, 0.05, extra.x) * (1.0 + bare);
      vec3 colour = earth * tone;

      // ---- woods ----
      float bright = dot(tone, vec3(0.3, 0.5, 0.2));
      float wood = smoothstep(0.25, 0.75, cover.g + (rough - 0.5) * 0.5) * (1.0 - smoothstep(0.42, 0.58, cover.r));
      if (wood > 0.01) {
        vec2 p = uTreeHome + vec2(dot(vGround, uFacing), dot(vGround, vec2(-uFacing.y, uFacing.x))) / uTrees.x;
        vec2 away_ = vGround - uEye.xz;
        vec2 up_ = normalize(vec2(dot(away_, uFacing), dot(away_, vec2(-uFacing.y, uFacing.x)) * uTrees.z) + vec2(0.0, -0.001));
        // High up and in the cold it's all needles.
        float leafy = extra.y * smoothstep(-200.0, -1100.0, vHigh - uTreeline + (n2 - 0.5) * 500.0);
        // A slope that faces the eye stretches the rows, and the trees on it shouldn't grow with them.
        float squat = min(1.0, 1.7 * uTrees.z * length(dFdy(vGround)) / length(dFdx(vGround)));
        // Far off, a tree is smaller than a point of the picture, so only the tone of the forest is left.
        float clear = uTrees.w * (1.0 - smoothstep(0.22, 0.6, fwidth(p.y) * uTrees.z * mix(1.0, 2.0, uTrees.y)));
        vec2 trees = mix(forest(p, up_, squat, wood * 0.86, leafy), forest(p * 2.0, up_, squat, wood * 0.86, leafy), uTrees.y);
        trees = mix(vec2(0.72, 0.26) * wood, trees, clear);
        float stand = 0.8 + 0.4 * mix(n2, n3, 0.5);
        vec3 dark = look(TREES) * mix(1.22, 1.0, extra.x) * (0.48 + 0.5 * bright) * stand;
        vec3 sunlit = mix(look(TREES) * 1.7, look(LEAF), mix(0.55, 1.0, max(leafy, extra.x))) * (0.42 + 0.66 * bright) * stand;
        // Between the trees it's dark, or white with shade on it.
        vec3 floor_ = mix(mix(dark * 0.62, colour * 0.5, 0.25), colour * vec3(0.8, 0.85, 0.91), extra.x);
        colour = mix(mix(colour, floor_, wood * 0.92), mix(dark, sunlit, trees.y * mix(0.45, 1.0, sunlight)), trees.x * 0.95);
      }

      // ---- water ----
      vec3 toEye = normalize(uEye - vec3(vGround.x, 0.0, vGround.y));
      float shore = 0.07 + fwidth(cover.r);
      float water = smoothstep(0.5 - shore, 0.5 + shore, cover.r);
      if (water > 0.0) {
        float ripple = noise(vec2(w.x * 0.9 + w.y * 0.5, w.y * 2.2 - w.x * 0.4), 64.0);
        vec3 wet = mix(look(SHALLOW), look(DEEP), smoothstep(0.5, 0.95, cover.r));
        wet = mix(wet, skyAt(vec3(-toEye.x, toEye.y, -toEye.z)), 0.12 + 0.5 * pow(1.0 - toEye.y, 3.0));
        wet *= mix(0.94 + 0.1 * ripple, 0.95 + 0.1 * smoothstep(0.2, 0.85, ripple), extra.x) * mix(0.84, 1.0, light.a);
        colour = mix(colour, wet, water);
      }

      // ---- windows with a light on ----
      if (extra.z > 0.01 && cover.b > 0.1) {
        vec2 q = (uHome + vGround) / 48.0, cell = floor(q);
        vec2 f = fract(q) - 0.2 - 0.6 * vec2(hash(cell + 5.1), hash(cell + 9.7));
        float on = step(hash(cell + 31.0), 0.34 * cover.b) * extra.z;
        colour += vec3(1.0, 0.66, 0.26) * on * (0.75 * smoothstep(0.1, 0.02, length(f)) + 0.16 * smoothstep(0.42, 0.0, length(f)));
      }

      float away = length(vGround) / uDistance;
      vec3 far = skyline(-toEye.xz / max(1e-4, length(toEye.xz)));
      colour = mix(colour, far, smoothstep(mood.z * 0.42, mood.z * 1.55, away));
      // A little grain, so soft skies and shadows never show bands.
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      result = vec4(colour + (grain - 0.5) / 220.0, 1.0);
    }`,
};
