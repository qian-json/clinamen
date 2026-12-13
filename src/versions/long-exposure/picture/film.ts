/**
 * Developing the picture. The scene arrives as plain amounts of light, far brighter than a screen can show.
 * Here it gets what a lens and a frame of colour film do to it: light bleeds around bright spots, red most
 * of all, and each layer of the film fills up on its own, so a strong red burns to orange and then to
 * yellow-white instead of staying flat.
 */
import { HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, ShaderMaterial, Vector2, Vector4, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';

const LEVELS = 6;
const VERTEX = 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Thirteen looks at the bigger picture for each point of the smaller one. Steady, so small bright things don't twinkle. */
const SHRINK = /* glsl */ `
varying vec2 at; uniform sampler2D uFrom; uniform vec2 uStep; uniform float uFirst;
vec3 look(float x, float y) { vec3 c = texture2D(uFrom, at + uStep * vec2(x, y)).rgb; return uFirst > 0.0 ? min(c, vec3(60.0)) : c; }
void main() {
  vec3 c = look(0.0, 0.0) * 0.125;
  c += (look(-1.0, 1.0) + look(1.0, 1.0) + look(-1.0, -1.0) + look(1.0, -1.0)) * 0.125;
  c += (look(-2.0, 0.0) + look(2.0, 0.0) + look(0.0, 2.0) + look(0.0, -2.0)) * 0.0625;
  c += (look(-2.0, 2.0) + look(2.0, 2.0) + look(-2.0, -2.0) + look(2.0, -2.0)) * 0.03125;
  gl_FragColor = vec4(c, 1.0);
}`;
const GROW = /* glsl */ `
varying vec2 at; uniform sampler2D uFrom, uOver; uniform vec2 uStep; uniform float uKeep;
void main() {
  vec3 c = texture2D(uFrom, at).rgb * 4.0;
  for (int i = 0; i < 4; i++) { float a = float(i) * 1.5707963; vec2 d = vec2(cos(a), sin(a)); c += texture2D(uFrom, at + d * uStep).rgb * 2.0 + texture2D(uFrom, at + (d + d.yx * vec2(-1.0, 1.0)) * uStep).rgb; }
  gl_FragColor = vec4(mix(texture2D(uOver, at).rgb, c / 16.0, uKeep), 1.0);
}`;
const DEVELOP = /* glsl */ `
varying vec2 at; uniform sampler2D uPicture, uGlow; uniform vec2 uSize; uniform vec4 uPart; uniform float uExposure, uGrain;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  // The whole frame, also when only a part of it is being printed.
  vec2 whole = uPart.xy + at * uPart.zw;
  vec3 light = texture2D(uPicture, at).rgb, glow = texture2D(uGlow, whole).rgb;
  vec3 c = light * 0.9 + glow * vec3(0.17, 0.105, 0.075);
  vec2 off = (whole - 0.5) * vec2(uSize.x / uSize.y, 1.0);
  c *= uExposure / (1.0 + 0.42 * dot(off, off));
  // Dye layers aren't perfectly separate.
  c = mat3(0.93, 0.055, 0.012, 0.05, 0.9, 0.05, 0.02, 0.045, 0.94) * c;
  c = 1.0 - exp(-c * vec3(1.02, 1.0, 1.0));
  // A gentle toe keeps the night black.
  c = c * c * (c + 0.23) / (c * c + 0.2 * c + 0.0165) ;
  c = clamp(c, 0.0, 1.0);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  vec2 speck = floor(whole * uSize);
  float grain = hash(speck) + hash(speck + 71.3) - 1.0;
  c += grain * (uGrain + 0.004) * (0.35 + 0.65 * (1.0 - abs(2.0 * c.g - 0.9)));
  gl_FragColor = vec4(c, 1.0);
}`;

export interface Film {
  /** Works out the glow around everything bright in a picture. */
  glow(picture: Texture, width: number, height: number): void;
  /** Writes the finished picture, or the part of it given as left, bottom, width and height in shares of the frame. */
  develop(picture: Texture, to: WebGLRenderTarget | null, size: Vector2, part?: Vector4): void;
  exposure: number;
}

const WHOLE = new Vector4(0, 0, 1, 1);

export function makeFilm(renderer: WebGLRenderer): Film {
  const square = new OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new Mesh(new PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const make = (fragmentShader: string, uniforms: ShaderMaterial['uniforms']) => new ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const shrink = make(SHRINK, { uFrom: { value: null }, uStep: { value: new Vector2() }, uFirst: { value: 0 } });
  const grow = make(GROW, { uFrom: { value: null }, uOver: { value: null }, uStep: { value: new Vector2() }, uKeep: { value: 0.6 } });
  const develop = make(DEVELOP, { uPicture: { value: null }, uGlow: { value: null }, uSize: { value: new Vector2() }, uPart: { value: WHOLE }, uExposure: { value: 1 }, uGrain: { value: 0.022 } });
  const target = () => new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const small = Array.from({ length: LEVELS }, target), back = Array.from({ length: LEVELS - 1 }, target);
  const draw = (material: ShaderMaterial, to: WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(quad, square);
  };

  const film: Film = {
    exposure: 1,
    glow(picture, width, height) {
      let from = picture, w = width, h = height;
      small.forEach((to, i) => {
        shrink.uniforms.uStep.value.set(1 / w, 1 / h);
        shrink.uniforms.uFrom.value = from;
        shrink.uniforms.uFirst.value = i === 0 ? 1 : 0;
        w = Math.max(2, w >> 1);
        h = Math.max(2, h >> 1);
        if (to.width !== w || to.height !== h) to.setSize(w, h);
        draw(shrink, to);
        from = to.texture;
      });
      for (let i = LEVELS - 2; i >= 0; i--) {
        const to = back[i], over = small[i];
        if (to.width !== over.width || to.height !== over.height) to.setSize(over.width, over.height);
        const source = i === LEVELS - 2 ? small[LEVELS - 1] : back[i + 1];
        grow.uniforms.uFrom.value = source.texture;
        grow.uniforms.uOver.value = over.texture;
        grow.uniforms.uStep.value.set(1 / source.width, 1 / source.height);
        draw(grow, to);
      }
    },
    develop(picture, to, size, part = WHOLE) {
      const u = develop.uniforms;
      u.uPicture.value = picture;
      u.uGlow.value = back[0].texture;
      u.uSize.value.copy(size);
      u.uPart.value = part;
      u.uExposure.value = film.exposure;
      draw(develop, to);
    },
  };
  return film;
}
