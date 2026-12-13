/** The line a car leaves on the road, in its own colour. It grows as the car drives, and stays afterwards. */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial } from 'three';
import { F, STRIDE, type Drive } from '../../../core/sim';

/** One row for every few pictures of the drive, and at most this many. */
const [SKIP, MOST] = [3, 900];

export interface Trail {
  readonly mesh: Mesh;
  /** `aside` is how far left of the car's middle it runs, and `wide` its width, in metres. */
  lay(drive: Drive, aside: number, wide: number, heightAt: (x: number, y: number, near: number) => number): void;
  /** Shows it up to one moment of the drive, starting this far along the road. */
  show(seconds: number, from: number, strength: number): void;
  hide(): void;
}

export function createTrail(colour: string): Trail {
  const position = new BufferAttribute(new Float32Array(MOST * 6), 3).setUsage(DynamicDrawUsage);
  /** Seconds into the drive, metres along the road, and which edge this is. */
  const about = new BufferAttribute(new Float32Array(MOST * 6), 3).setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('about', about);
  const index = new Uint16Array((MOST - 1) * 6);
  for (let i = 0; i < MOST - 1; i++) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], i * 6);
  geometry.setIndex(new BufferAttribute(index, 1));

  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    uniforms: { uColour: { value: new Color().setStyle(colour, '') }, uNow: { value: 0 }, uFrom: { value: 0 }, uStrength: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec3 about;
      varying vec3 vAbout;
      void main() {
        vAbout = about;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColour;
      uniform float uNow, uFrom, uStrength;
      varying vec3 vAbout;
      void main() {
        if (vAbout.x > uNow || vAbout.y < uFrom) discard;
        float edge = 1.0 - abs(vAbout.z);
        gl_FragColor = vec4(uColour, smoothstep(0.0, max(0.12, fwidth(vAbout.z)), edge) * 0.95 * uStrength);
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  mesh.visible = false;

  return {
    mesh,
    lay({ data, frames, dt }, aside, wide, heightAt) {
      const rows = Math.min(MOST, Math.ceil(frames / SKIP));
      let used = 0;
      let [lastX, lastY] = [Infinity, Infinity];
      for (let i = 0; i < rows; i++) {
        const f = i * SKIP * STRIDE;
        const [x, y, psi, s] = [data[f + F.x], data[f + F.y], data[f + F.psi], data[f + F.s]];
        // A car that has stopped has nothing more to draw.
        if (Math.hypot(x - lastX, y - lastY) < 0.12) continue;
        [lastX, lastY] = [x, y];
        const way = psi + Math.atan2(data[f + F.v], Math.max(0.5, data[f + F.u]));
        const [ax, ay] = [-Math.sin(way), Math.cos(way)];
        for (const side of [1, -1]) {
          const n = aside + side * wide * 0.5;
          const [px, py] = [x + ax * n, y + ay * n];
          const k = used * 2 + (side < 0 ? 1 : 0);
          position.setXYZ(k, px, heightAt(px, py, s) + 0.05, -py);
          about.setXYZ(k, i * SKIP * dt, s, side);
        }
        used++;
      }
      geometry.setDrawRange(0, Math.max(0, used - 1) * 6);
      position.needsUpdate = about.needsUpdate = true;
    },
    show(seconds, from, strength) {
      mesh.visible = strength > 0.01;
      material.uniforms.uStrength.value = strength;
      material.uniforms.uNow.value = seconds;
      material.uniforms.uFrom.value = from;
    },
    hide() {
      mesh.visible = false;
    },
  };
}
