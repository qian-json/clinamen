/** Straight strokes of light: marks across the lane, the threads that hang from the sculpture, the edges of a stretch of road. */
import { AdditiveBlending, BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2 } from 'three';

export type Colour = readonly [number, number, number];
export interface Spot {
  x: number;
  y: number;
  high: number;
}

export interface Strokes {
  object: Mesh;
  clear(): void;
  /** From one spot to another, `thick` CSS pixels wide. `end` is the share of its light left at the far end. */
  add(from: Spot, to: Spot, colour: Colour, light: number, thick?: number, end?: number): void;
  measure(pixels: Vector2, ratio: number): void;
}

const MOST = 160;

const VERTEX = /* glsl */ `
attribute vec4 from, to;
attribute vec4 paint;
uniform vec2 uScreen;
uniform float uRatio;
varying vec3 vLight;
varying float vSide;
void main() {
  mat4 m = projectionMatrix * viewMatrix;
  vec4 a = m * vec4(from.xyz, 1.0), b = m * vec4(to.xyz, 1.0);
  vec2 along = (b.xy / max(b.w, 0.1) - a.xy / max(a.w, 0.1)) * uScreen;
  float l = length(along);
  vec2 side = l > 1e-4 ? vec2(-along.y, along.x) / l : vec2(0.0, 1.0);
  vec4 c = mix(a, b, position.x);
  c.xy += side * position.y * from.w * 1.6 * uRatio / uScreen * c.w;
  gl_Position = min(a.w, b.w) < 0.3 || paint.a <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : c;
  vLight = paint.rgb * paint.a * mix(1.0, to.w, position.x);
  vSide = position.y;
}`;
const FRAGMENT = /* glsl */ `
varying vec3 vLight;
varying float vSide;
void main() { gl_FragColor = vec4(vLight * max(0.0, exp(-vSide * vSide * 4.0) - 0.018), 1.0); }`;

export function makeStrokes(): Strokes {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  const [from, to, paint] = ['from', 'to', 'paint'].map((name) => {
    const attribute = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
    geometry.setAttribute(name, attribute);
    return attribute;
  });
  const uniforms = { uScreen: { value: new Vector2(1, 1) }, uRatio: { value: 1 } };
  const object = new Mesh(geometry, new ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, blending: AdditiveBlending, transparent: true, depthWrite: false, side: 2,
  }));
  object.frustumCulled = false;
  object.renderOrder = 25;
  let count = 0;
  const strokes: Strokes = {
    object,
    clear() {
      geometry.instanceCount = count = 0;
    },
    add(a, b, [red, green, blue], light, thick = 1.4, end = 1) {
      if (count >= MOST || light <= 0.001) return;
      from.setXYZW(count, a.x, a.high, -a.y, thick);
      to.setXYZW(count, b.x, b.high, -b.y, end);
      paint.setXYZW(count, red, green, blue, light);
      from.needsUpdate = to.needsUpdate = paint.needsUpdate = true;
      geometry.instanceCount = ++count;
    },
    measure(pixels, ratio) {
      uniforms.uScreen.value.copy(pixels);
      uniforms.uRatio.value = ratio;
    },
  };
  strokes.clear();
  return strokes;
}
