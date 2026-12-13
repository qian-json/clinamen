/** Soft halos in front of the lamps, so a lit lamp looks bright and not just coloured. One draw. */
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial } from 'three';
import type { Lamp, Lights } from './types';

interface Halo {
  lamp: Lamp;
  /** Forward, up, and out to the right. */
  at: [number, number, number];
  /** 1 faces forward, -1 back. */
  way: 1 | -1;
  /** Metres across. */
  size: number;
}
const HALOS: Halo[] = [
  ...[1, -1].flatMap((side): Halo[] => [
    { lamp: 'head', at: [1.99, 0.785, 0.66 * side], way: 1, size: 0.95 },
    { lamp: 'tail', at: [-2.34, 0.93, 0.68 * side], way: -1, size: 0.5 },
    { lamp: 'brake', at: [-2.34, 0.93, 0.68 * side], way: -1, size: 0.95 },
    { lamp: 'reverse', at: [-2.36, 0.895, 0.56 * side], way: -1, size: 0.4 },
  ]),
  { lamp: 'brake', at: [-2.14, 1.446, 0], way: -1, size: 0.5 },
  { lamp: 'left', at: [1.86, 0.8, -0.87], way: 1, size: 0.45 }, { lamp: 'right', at: [1.86, 0.8, 0.87], way: 1, size: 0.45 },
  { lamp: 'left', at: [-2.34, 0.895, -0.74], way: -1, size: 0.45 }, { lamp: 'right', at: [-2.34, 0.895, 0.74], way: -1, size: 0.45 },
];
const TINT: Record<Lamp, number> = { head: 0xfff3df, day: 0xffffff, tail: 0xa80502, brake: 0xff0804, reverse: 0xfff6e8, left: 0xffa030, right: 0xffa030 };

const vertexShader = /* glsl */ `
  uniform float halfHeight;
  attribute vec2 look;
  attribute vec3 light;
  varying vec3 vLight;
  #include <common>
  #include <fog_pars_vertex>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vec3 eye = normalize(-mvPosition.xyz), way = normalize(mat3(modelViewMatrix) * vec3(look.x, 0.0, 0.0));
    vLight = light * smoothstep(-0.05, 0.75, dot(eye, way));
    mvPosition.xyz += eye * 0.12;
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = min(480.0, look.y * projectionMatrix[1][1] * halfHeight / gl_Position.w);
    if (vLight == vec3(0.0)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    #include <logdepthbuf_vertex>
    #include <fog_vertex>
  }`;
// Haze dims the halo but must not add its own colour to it.
const fragmentShader = /* glsl */ `
  varying vec3 vLight;
  #include <common>
  #include <fog_pars_fragment>
  #include <logdepthbuf_pars_fragment>
  void main() {
    #include <logdepthbuf_fragment>
    float f = max(0.0, 1.0 - length(gl_PointCoord - 0.5) * 2.0), clear = 1.0;
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        clear = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        clear = 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
      #endif
    #endif
    gl_FragColor = vec4(vLight * clear * (0.5 * f * f * f + 0.15 * pow(f, 8.0)), 1.0);
  }`;

export function lampGlow() {
  const geometry = new BufferGeometry(), light = new BufferAttribute(new Float32Array(HALOS.length * 3), 3), c = new Color();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(HALOS.flatMap((h) => h.at)), 3));
  geometry.setAttribute('look', new BufferAttribute(new Float32Array(HALOS.flatMap((h) => [h.way, h.size])), 2));
  geometry.setAttribute('light', light);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, fog: true, vertexShader, fragmentShader,
    uniforms: { halfHeight: { value: 400 }, fogColor: { value: new Color() }, fogNear: { value: 1 }, fogFar: { value: 1000 }, fogDensity: { value: 0 } },
  });
  const mesh = new Points(geometry, material);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.onBeforeRender = (renderer) => {
    material.uniforms.halfHeight.value = (renderer.getRenderTarget()?.height ?? renderer.domElement.height) / 2;
  };
  return {
    mesh,
    set(lights: Lights) {
      HALOS.forEach(({ lamp }, i) => c.set(TINT[lamp]).multiplyScalar(lights[lamp] ?? 0).toArray(light.array, i * 3));
      light.needsUpdate = true;
      mesh.visible = light.array.some((v) => v > 0);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
