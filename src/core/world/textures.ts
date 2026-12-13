import {
  DataTexture, GLSL3, LinearFilter, LinearMipmapLinearFilter, Mesh, OrthographicCamera, PlaneGeometry, RawShaderMaterial,
  RepeatWrapping, type Texture, type WebGLRenderer, WebGLRenderTarget,
} from 'three';

/** Two repeating textures drawn once on the GPU at start-up, so nothing has to be downloaded. */
export interface Noise {
  /** r: clouds, g: cracks, b: grain, a: white noise */
  noise: Texture;
  /** rg: slopes of soft lumps, ba: slopes of fine grain */
  bumps: Texture;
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

export function makeNoise(renderer: WebGLRenderer): Noise {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const bake = (fragmentShader: string) => {
    const target = new WebGLRenderTarget(1024, 1024, {
      depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter,
      wrapS: RepeatWrapping, wrapT: RepeatWrapping, anisotropy: 2,
    });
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
  const noise = bake(NOISE), bumps = bake(BUMPS);
  quad.geometry.dispose();
  return {
    noise: noise.texture, bumps: bumps.texture,
    dispose() { noise.dispose(); bumps.dispose(); },
  };
}

/** One white pixel, for slots that have nothing to show yet. */
export function blank(): Texture {
  const t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}
