import { Color, DepthTexture, LessEqualCompare, LinearFilter, Matrix4, OrthographicCamera, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, type IUniform, type Scene, type WebGLRenderer } from 'three';
import { INKS, type PosterColours } from './inks';

/** The light rules every surface shares: lit or shaded, inside the headlights or not, near or far. No blends. */
export interface Shade {
  uniforms: Record<string, IUniform>;
  material(parts: { vertex: string; fragment: string; own?: Record<string, IUniform>; options?: object }): ShaderMaterial;
  paint(colours: PosterColours, heading: number): void;
  /** Turns the road's inks towards ice, 0 to 1. Does nothing on posters that are icy already. */
  freeze(colours: PosterColours, k: number): void;
  /** Draws what blocks the light, once per road, for the stretch around a spot. */
  castShadows(renderer: WebGLRenderer, scene: Scene, x: number, z: number, reach: number): void;
  dispose(): void;
}

/** Plain numbers from a hex colour. The inks go to the screen exactly as written. */
export function rgb(hex: string, out = new Vector3()): Vector3 {
  const n = parseInt(hex.slice(1), 16);
  return out.set((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const COMMON = /* glsl */ `
  uniform vec3 uInk[${INKS.length}];
  uniform vec3 uLitInk[${INKS.length}];
  uniform vec3 uSun, uHaze;
  uniform float uHazeBy, uLamps, uReach;
  uniform vec4 uCar;
  uniform mat4 uShadowMatrix;
  uniform highp sampler2DShadow uShadowMap;
  uniform float uShadowTexel;

  /** A hard edge, one pixel soft. */
  float edge(float at, float v) { float w = max(fwidth(v), 1e-5); return clamp((v - at) / w + 0.5, 0.0, 1.0); }

  float sunReaches(vec3 p) {
    vec4 q = uShadowMatrix * vec4(p, 1.0);
    if (any(lessThan(q.xy, vec2(0.002))) || any(greaterThan(q.xy, vec2(0.998)))) return 1.0;
    q.z -= 0.0009;
    float t = uShadowTexel, sum = 0.0;
    sum += texture(uShadowMap, vec3(q.xy + vec2(-t, -t), q.z)) + texture(uShadowMap, vec3(q.xy + vec2(t, -t), q.z));
    sum += texture(uShadowMap, vec3(q.xy + vec2(-t, t), q.z)) + texture(uShadowMap, vec3(q.xy + vec2(t, t), q.z));
    return clamp((sum * 0.25 - 0.5) / max(fwidth(sum) * 0.25, 0.08) + 0.5, 0.0, 1.0);
  }

  /** One flat wedge of light with a round end. */
  float lamps(vec3 p) {
    if (uLamps <= 0.0) return 0.0;
    vec2 d = p.xz - uCar.xy;
    float ahead = dot(d, uCar.zw) - 1.9, side = dot(d, vec2(-uCar.w, uCar.z));
    float wide = abs(side) - 0.75 - ahead * 0.21;
    float shape = min(-wide, min(ahead, uReach - length(vec2(ahead, side))));
    float low = 0.95 + ahead * 0.035 - p.y;
    return edge(0.0, min(shape, low)) * uLamps;
  }

  vec3 hazed(vec3 c, vec3 p) {
    float d = length(p.xz - cameraPosition.xz), far = 1.0 - exp(-d * uHazeBy);
    float steps = far * 7.0, whole = floor(steps);
    return mix(c, uHaze, min(1.0, (whole + edge(0.5, fract(steps)) * step(0.02, fract(steps))) / 7.0));
  }

  vec3 printed(int lit, int shade, float sun, vec3 p) {
    vec3 c = mix(uInk[shade], uInk[lit], sun);
    vec3 l = mix(uLitInk[shade], uLitInk[lit], sun);
    return hazed(mix(c, l, lamps(p)), p);
  }
`;

const SIZE = 4096;

export function makeShade(small: boolean): Shade {
  const size = small ? SIZE / 2 : SIZE;
  const map = new WebGLRenderTarget(size, size, { depthBuffer: true });
  const depth = (map.depthTexture = new DepthTexture(size, size, UnsignedIntType));
  depth.compareFunction = LessEqualCompare;
  depth.magFilter = depth.minFilter = LinearFilter;
  const light = new OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  const caster = new ShaderMaterial({
    vertexShader: /* glsl */ `
      void main() {
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    side: 2,
  });
  const list = () => INKS.map(() => new Vector3());
  const uniforms: Record<string, IUniform> = {
    uInk: { value: list() }, uLitInk: { value: list() }, uSun: { value: new Vector3(0, 1, 0) }, uHaze: { value: new Vector3() }, uHazeBy: { value: 0 },
    uLamps: { value: 0 }, uReach: { value: 40 }, uCar: { value: new Vector4(0, 0, 1, 0) }, uShadowMatrix: { value: new Matrix4() }, uShadowMap: { value: depth }, uShadowTexel: { value: 0.35 / size },
    /** Steepest slope from the eye to a treetop, and how strictly that holds, 0 to 1. */
    uTreeTop: { value: new Vector2(1, 0) },
    /** Moment of the drive on show, and time that just passes. */
    uNow: { value: 0 }, uTime: { value: 0 }, uScreen: { value: new Vector2(1, 1) },
  };
  return {
    uniforms,
    material({ vertex, fragment, own, options }) {
      return new ShaderMaterial({ uniforms: { ...uniforms, ...own }, vertexShader: vertex, fragmentShader: COMMON + fragment, ...options });
    },
    paint(c, heading) {
      INKS.forEach((ink, i) => {
        rgb(c.inks[ink], uniforms.uInk.value[i]);
        rgb(c.litInks?.[ink] ?? c.inks[ink], uniforms.uLitInk.value[i]);
      });
      const a = heading + (c.lightAt * Math.PI) / 180, h = (c.lightHigh * Math.PI) / 180;
      uniforms.uSun.value.set(Math.cos(a) * Math.cos(h), Math.sin(h), -Math.sin(a) * Math.cos(h));
      rgb(c.haze, uniforms.uHaze.value);
      uniforms.uHazeBy.value = c.hazeBy;
      uniforms.uLamps.value = c.headlights;
    },
    freeze({ inks, frozen }, k) {
      if (!frozen) return;
      for (const ink of ['road', 'roadShade', 'shine'] as const) uniforms.uInk.value[INKS.indexOf(ink)].lerpVectors(rgb(inks[ink]), rgb(frozen[ink]), k);
    },
    castShadows(renderer, scene, x, z, reach) {
      light.left = light.bottom = -reach;
      light.right = light.top = reach;
      light.position.set(x, 0, z).addScaledVector(uniforms.uSun.value, 400);
      light.lookAt(x, 0, z);
      light.updateProjectionMatrix();
      light.updateMatrixWorld();
      const clear = new Color();
      renderer.getClearColor(clear);
      scene.overrideMaterial = caster;
      renderer.setRenderTarget(map);
      renderer.clear();
      renderer.render(scene, light);
      renderer.setRenderTarget(null);
      scene.overrideMaterial = null;
      uniforms.uShadowMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(light.projectionMatrix).multiply(light.matrixWorldInverse);
    },
    dispose() {
      map.dispose();
      depth.dispose();
      caster.dispose();
    },
  };
}
