/** A few bright points of light: your guess, and the place where the last line ends. */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three';

const MOST = 4;

export interface Glints {
  object: Points;
  /** Puts one somewhere. `light` 0 turns it off, `size` is in CSS pixels. */
  set(which: number, x: number, high: number, y: number, colour: readonly [number, number, number], light: number, size: number): void;
  measure(ratio: number): void;
}

export function makeGlints(): Glints {
  const geometry = new BufferGeometry();
  const position = new BufferAttribute(new Float32Array(MOST * 3), 3), light = new BufferAttribute(new Float32Array(MOST * 4), 4);
  geometry.setAttribute('position', position);
  geometry.setAttribute('light', light);
  const material = new ShaderMaterial({
    uniforms: { uRatio: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec4 light; uniform float uRatio; varying vec3 vLight;
      void main() {
        vLight = light.rgb;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        gl_PointSize = light.a * uRatio;
        if (light.a <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vLight;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float edge = max(0.0, 1.0 - r);
        gl_FragColor = vec4(vLight * (exp(-r * r * 60.0) * 5.0 + edge * edge * edge * 0.5), 1.0);
      }`,
    blending: AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
  });
  const object = new Points(geometry, material);
  object.frustumCulled = false;
  object.renderOrder = 30;
  return {
    object,
    set(which, x, high, y, [r, g, b], bright, size) {
      position.setXYZ(which, x, high, -y);
      light.setXYZW(which, r * bright, g * bright, b * bright, bright > 0.001 ? size : 0);
      position.needsUpdate = light.needsUpdate = true;
    },
    measure(ratio) {
      material.uniforms.uRatio.value = ratio;
    },
  };
}
