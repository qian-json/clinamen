/** The look of the land: low morning sun from the north west, blue shade, dark spruce, pale lake ice. */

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
  /** Height as drawn, for metres east and south of the spot looked at. */
  float groundHeight(vec2 m) {
    float h = uBlank;
    vec2 a = uBlock0.xy + m * uBlock0.z, b = uBlock1.xy + m * uBlock1.z;
    float s0 = shownAt(uShown0, a, uCorner0), s1 = shownAt(uShown1, b, uCorner1);
    if (s0 > 0.0 && s1 < 1.0) h = mix(h, smoothPoint(uHeights0, a, uCorner0, uBlock0.w), s0);
    if (s1 > 0.0) h = mix(h, smoothPoint(uHeights1, b, uCorner1, uBlock1.w), s1);
    return uBase + (h - uBase) * uLift;
  }`;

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
    uniform sampler2D uCover;
    uniform float uSize, uTexel;
    uniform vec2 uSlot;
    uniform float uNear[9];
    uniform vec3 uPlace;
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
    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * 0.1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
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

      vec2 world = (mod(uPlace.xy, 16.0) + vAt) * 64.0;
      float grain = noise(world * 4.0) * 0.6 + noise(world * 9.0) * 0.4;

      vec3 shade = mix(vec3(0.535, 0.645, 0.815), vec3(0.735, 0.815, 0.915), clamp(lit * 0.6 + 0.3 - hollow * 0.4, 0.0, 1.0));
      vec3 level = vec3(0.905, 0.932, 0.965), bright = vec3(1.0, 0.99, 0.965);
      vec3 sunny = lit < 1.0 ? mix(shade, level, smoothstep(0.12, 1.0, lit)) : mix(level, bright, smoothstep(1.0, 1.8, lit));
      // A little of the land's finer shape, even where the sun is full on.
      sunny *= 1.0 - 0.07 * smoothstep(0.15, 0.6, steep) * (1.0 - smoothstep(1.0, 2.0, lit)) - 0.035 * (grain - 0.5);
      sunny -= vec3(0.05, 0.035, 0.012) * clamp(hollow, 0.0, 1.0);
      sunny += vec3(0.03) * clamp(-hollow, 0.0, 1.0);
      vec3 colour = mix(shade, sunny, sunlight);

      // Snow doesn't hold on the steepest faces.
      float rock = smoothstep(0.62, 1.0, steep + (grain - 0.5) * 0.45);
      colour = mix(colour, mix(vec3(0.33, 0.38, 0.47), vec3(0.60, 0.585, 0.57), sunlight * clamp(lit, 0.0, 1.0)), rock * 0.62);

      vec2 cover = texture(uCover, vAt).rg;
      float water = smoothstep(0.42, 0.58, cover.r);
      float woods = smoothstep(0.25, 0.75, cover.g + (grain - 0.5) * 0.5) * (1.0 - water);
      float shine = noise(vec2(world.x * 0.9 + world.y * 0.5, world.y * 2.2 - world.x * 0.4));
      vec3 ice = mix(vec3(0.60, 0.755, 0.875), vec3(0.70, 0.83, 0.925), smoothstep(0.3, 0.75, shine)) * mix(0.9, 1.0, sunlight);
      ice = mix(ice, vec3(0.52, 0.69, 0.83), smoothstep(0.42, 0.5, cover.r) * (1.0 - smoothstep(0.5, 0.72, cover.r)));
      result = vec4(mix(colour, ice, water), woods);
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
    void main() {
      vec2 m = position.xy * uGrid.z + uGrid.xy;
      vGround = m;
      gl_Position = projectionMatrix * viewMatrix * vec4(m.x, groundHeight(m), m.y, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    precision highp int;
    uniform sampler2D uPicture0, uPicture1;
    ${heightGlsl}
    uniform float uDistance;
    uniform vec3 uTrees;
    uniform vec2 uTreeHome, uUp;
    uniform vec3 uHaze;
    uniform float uHazeStart;
    in vec2 vGround;
    out vec4 result;

    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * 0.1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    /** One little spruce to a cell: a pointed dark shape its left side in the sun. */
    vec2 spruce(vec2 p, float thick) {
      vec2 cell = floor(p), f = fract(p) - 0.5;
      // Trees point up the page, whichever way the map is turned.
      f = vec2(f.x * uUp.x + f.y * uUp.y, f.y * uUp.x - f.x * uUp.y) - vec2(0.0, 0.46);
      float a = hash(cell), b = hash(cell + 71.7), c = hash(cell + 19.3);
      if (c > thick) return vec2(0.0);
      float tall = 0.62 + 0.3 * b, wide = 0.2 + 0.1 * a;
      f -= vec2((a - 0.5) * (0.96 - 2.0 * wide), -(0.94 - tall) * fract(b * 7.3));
      float up = -f.y / tall;
      float edge = wide * (1.0 - up) * (0.82 + 0.18 * sin(up * 19.0)) - abs(f.x);
      float soft = fwidth(p.x) * 0.8 + 0.02;
      float body = smoothstep(-soft, soft, edge) * step(0.0, up) * step(up, 1.0);
      return vec2(body, body * smoothstep(0.05, -0.12, f.x));
    }
    /** Four loose rows laid over each other, so no grid shows. */
    vec2 forest(vec2 p, float thick) {
      vec2 all = vec2(0.0);
      for (int i = 0; i < 4; i++) {
        float n = float(i);
        vec2 one = spruce(p * vec2(1.0, 0.82) + vec2(n * 0.37 + 11.0 * n, n * 0.25), thick);
        if (one.x > 0.0) all = mix(all, vec2(1.0, one.y), one.x);
      }
      return all;
    }

    void main() {
      vec2 a = uBlock0.xy + vGround * uBlock0.z, b = uBlock1.xy + vGround * uBlock1.z;
      float s0 = shownAt(uShown0, a, uCorner0), s1 = shownAt(uShown1, b, uCorner1);
      vec4 land = vec4(0.925, 0.945, 0.972, 0.0);
      if (s0 > 0.0 && s1 < 1.0) land = mix(land, texture(uPicture0, (a / 256.0 + uCorner0.xy) / uCorner0.z), s0);
      if (s1 > 0.0) land = mix(land, texture(uPicture1, (b / 256.0 + uCorner1.xy) / uCorner1.z), s1);
      vec3 colour = land.rgb;
      if (land.a > 0.01) {
        vec2 p = uTreeHome + vGround / uTrees.x;
        // Far off, a tree is smaller than a point of the picture, so only the tone of the forest is left.
        float clear = 1.0 - smoothstep(0.22, 0.6, fwidth(p.y) * mix(1.0, 2.0, uTrees.y));
        vec2 wood = mix(forest(p, land.a * 0.8), forest(p * 2.0, land.a * 0.8), uTrees.y);
        wood = mix(vec2(0.62, 0.22) * land.a, wood, clear);
        float light = dot(colour, vec3(0.3, 0.5, 0.2));
        vec3 snowy = mix(colour, colour * vec3(0.80, 0.86, 0.92), land.a * 0.7);
        vec3 dark = vec3(0.20, 0.30, 0.36) * (0.45 + 0.75 * light), sunny = vec3(0.47, 0.585, 0.61) * (0.35 + 0.75 * light);
        colour = mix(snowy, mix(dark, sunny, wood.y), wood.x * 0.94);
      }
      float away = length(vGround) / uDistance;
      colour = mix(colour, uHaze, smoothstep(uHazeStart, uHazeStart * 2.1, away));
      result = vec4(colour, 1.0);
    }`,
};
