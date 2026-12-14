import {
  BufferAttribute, Color, DataTexture, DoubleSide, GLSL3, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera,
  PlaneGeometry, RawShaderMaterial, RepeatWrapping, type Texture, type WebGLRenderer, WebGLRenderTarget,
} from 'three';

/** Four repeating textures drawn once on the GPU at start-up, so nothing has to be downloaded. */
export interface Noise {
  /** r: clouds, g: cracks, b: grain, a: white noise */
  noise: Texture;
  /** rg: slopes of soft lumps, ba: slopes of fine grain */
  bumps: Texture;
  /** Pebbles seen from above. r: height, g: a shade for each stone, ba: slopes */
  stones: Texture;
  /** Grass seen from above. r: dark between the blades to light at their tips, g: a shade for each blade, ba: slopes */
  blades: Texture;
  dispose(): void;
}

const LIB = /* glsl */ `
precision highp float; precision highp int;
in vec2 at; out vec4 color;
uvec2 pcg(uvec2 v) { v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; return v ^ (v >> 16u); }
vec2 hash(ivec2 c, int period, int seed) { c = (c % period + period) % period; return vec2(pcg(uvec2(c.x + seed * 131, c.y + seed * 977))) / 4294967295.0; }
float soft(vec2 p, int period, int seed) {
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float v[4];
  for (int k = 0; k < 4; k++) { ivec2 c = ivec2(k & 1, k >> 1); vec2 g = hash(i + c, period, seed) * 2.0 - 1.0; v[k] = dot(g, f - vec2(c)); }
  return mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y);
}
float clouds(vec2 uv, int period, int octaves, int seed) {
  float sum = 0.0, a = 0.5;
  for (int k = 0; k < octaves; k++) { sum += a * soft(uv * float(period), period, seed + k); period *= 2; a *= 0.5; }
  return sum;
}
float cracks(vec2 uv, int period, int seed) {
  vec2 p = uv * float(period) + 0.35 * vec2(soft(uv * 24.0, 24, 41), soft(uv * 24.0, 24, 42)) ; ivec2 i = ivec2(floor(p)); vec2 f = fract(p);
  float a = 9.0, b = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 d = vec2(x, y) + hash(i + ivec2(x, y), period, seed) - f; float l = length(d);
    if (l < a) { b = a; a = l; } else b = min(b, l);
  }
  return b - a;
}`;

const NOISE = /* glsl */ `${LIB}
void main() {
  float crack = min(cracks(at, 7, 11), cracks(at, 19, 23) * 1.6 + 0.04);
  color = vec4(0.5 + clouds(at, 4, 7, 1), clamp(crack * 2.5, 0.0, 1.0), 0.5 + clouds(at, 64, 4, 5) * 1.2, hash(ivec2(gl_FragCoord.xy), 4096, 9).x);
}`;

const BUMPS = /* glsl */ `${LIB}
float lumps(vec2 p) { return clouds(p, 10, 6, 13); }
float grain(vec2 p) { return clouds(p, 90, 3, 17); }
void main() {
  float e = 1.0 / 1024.0;
  vec2 a = vec2(lumps(at + vec2(e, 0)) - lumps(at - vec2(e, 0)), lumps(at + vec2(0, e)) - lumps(at - vec2(0, e)));
  vec2 b = vec2(grain(at + vec2(e, 0)) - grain(at - vec2(e, 0)), grain(at + vec2(0, e)) - grain(at - vec2(0, e)));
  color = vec4(0.5 + a * 7.0, 0.5 + b * 1.6);
}`;

const STONES = /* glsl */ `${LIB}
vec2 pebbles(vec2 uv, int period, int seed) {
  vec2 p = uv * float(period); ivec2 i = ivec2(floor(p)); vec2 f = fract(p);
  float a = 9.0, b = 9.0; vec2 who = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 h = hash(i + ivec2(x, y), period, seed), d = vec2(x, y) + 0.1 + h * 0.8 - f;
    // Stretched a little, each its own way.
    float turn = h.x * 40.0; d = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * d; d.x *= 1.0 + 0.5 * h.y;
    float l = length(d) * (0.8 + 0.5 * h.y);
    if (l < a) { b = a; a = l; who = h; } else b = min(b, l);
  }
  // Round on top, and lying apart from each other, or it would look like cracked mud.
  return vec2(smoothstep(0.0, 0.3, b - a) * (1.0 - smoothstep(0.12, 0.62, a)) * (0.6 + 0.4 * who.y), who.x);
}
vec2 ground(vec2 uv) {
  vec2 big = pebbles(uv, 22, 3), small = pebbles(uv, 58, 19);
  // A big one only here and there, the rest is small stuff.
  float on = step(0.62, big.y) * smoothstep(0.1, 0.3, big.x);
  return mix(vec2(small.x * 0.55, small.y), vec2(0.35 + big.x * 0.65, fract(big.y * 7.3)), on);
}
void main() {
  float e = 1.0 / 1024.0; vec2 c = ground(at);
  vec2 d = vec2(ground(at + vec2(e, 0)).x - ground(at - vec2(e, 0)).x, ground(at + vec2(0, e)).x - ground(at - vec2(0, e)).x);
  color = vec4(c, 0.5 - d * 1.4);
}`;

/** One blade per copy, drawn four times so it carries on at the opposite edge. Higher ones cover lower ones. */
const BLADE_VERTEX = /* glsl */ `
precision highp float; precision highp int;
in vec3 position; out vec4 look;
float dice(inout uint s) { s = s * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return float((w >> 22u) ^ w) / 4294967295.0; }
void main() {
  uint s = uint(gl_InstanceID / 4) * 1973u + 9277u; int part = gl_InstanceID & 3;
  vec2 root = vec2(dice(s), dice(s)); float turn = dice(s) * 6.2832, tall = dice(s), tone = dice(s), bend = dice(s) - 0.5;
  // Tufts lean the same way, so there is something to see from farther off.
  vec2 tuft = floor(root * 11.0); float lean = fract(sin(dot(tuft, vec2(12.99, 78.23))) * 43758.5) * 6.2832;
  turn = mix(turn, lean, 0.45);
  float long_ = 0.028 + 0.06 * tall, t = position.y;
  vec2 dir = vec2(cos(turn), sin(turn)), side = vec2(-dir.y, dir.x);
  vec2 p = root + dir * long_ * t + side * (bend * 0.05 * t * t + position.x * 0.0021 * (1.0 - t * 0.8));
  p -= vec2(root.x > 0.5 ? part & 1 : -(part & 1), root.y > 0.5 ? part >> 1 : -(part >> 1));
  look = vec4((0.12 + 0.88 * t) * (0.62 + 0.38 * tall), tone, 0.5 + 0.5 * (side * position.x * 0.75 + dir * 0.45));
  gl_Position = vec4(p * 2.0 - 1.0, 0.9 - t * (0.5 + tall) * 1.1, 1.0);
}`;
const BLADE_FRAGMENT = 'precision highp float; in vec4 look; out vec4 color; void main() { color = look; }';
const BLADES = 15000;

export function makeNoise(renderer: WebGLRenderer): Noise {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const sheet = (depthBuffer: boolean) => {
    const target = new WebGLRenderTarget(1024, 1024, {
      depthBuffer, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 2,
    });
    return target;
  };
  const bake = (fragmentShader: string) => {
    const target = sheet(false);
    const material = new RawShaderMaterial({
      glslVersion: GLSL3, fragmentShader, depthTest: false,
      vertexShader: 'in vec3 position; in vec2 uv; out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    });
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quad, camera);
    renderer.setRenderTarget(null);
    material.dispose();
    return target;
  };
  const noise = bake(NOISE), bumps = bake(BUMPS), stones = bake(STONES), blades = mow(renderer, camera, sheet(true));
  quad.geometry.dispose();
  return {
    noise: noise.texture, bumps: bumps.texture, stones: stones.texture, blades: blades.texture,
    dispose() { for (const one of [noise, bumps, stones, blades]) one.dispose(); },
  };
}

function mow(renderer: WebGLRenderer, camera: OrthographicCamera, target: WebGLRenderTarget): WebGLRenderTarget {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -0.8, 0.55, 0, 0.8, 0.55, 0, 0, 1, 0]), 3));
  g.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4]);
  g.instanceCount = BLADES * 4;
  const blades = new Mesh(g, new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: BLADE_VERTEX, fragmentShader: BLADE_FRAGMENT, side: DoubleSide }));
  blades.frustumCulled = false;
  const before = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha();
  renderer.setClearColor(new Color(0.06, 0.5, 0.5), 1);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(blades, camera);
  renderer.setRenderTarget(null);
  renderer.setClearColor(before, alpha);
  g.dispose();
  blades.material.dispose();
  return target;
}

/** One white pixel, for slots that have nothing to show yet. */
export function blank(): Texture {
  const t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}
