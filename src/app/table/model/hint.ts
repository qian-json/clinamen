/** Ink dashes on the car's own tracks that run back from its bumper, to say which way to pull it. */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial } from 'three';
import { F, STRIDE, type Drive } from '../../../core/sim';
import { INK } from '../palette';
import type { Heights } from './heights';

const LONG = 17;
const STEPS = 60;

export interface Hint {
  mesh: Mesh;
  /** Draw it along the last part of a drive, or take it away. */
  show(drive: Drive | null, heights: Heights): void;
  step(seconds: number, moving: boolean): boolean;
}

export function makeHint(): Hint {
  const at = new Float32Array((STEPS + 1) * 6);
  const along = new Float32Array((STEPS + 1) * 4);
  const index: number[] = [];
  for (let i = 0; i <= STEPS; i++) {
    along.set([-1, i / STEPS, 1, i / STEPS], i * 4);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(at, 3));
  geometry.setAttribute('along', new BufferAttribute(along, 2));
  geometry.setIndex(index);
  const uniforms = { uFade: { value: 0 }, uRun: { value: 0 }, uInk: { value: new Color(INK) } };
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
    vertexShader: /* glsl */ `attribute vec2 along; varying vec2 vAlong;
      void main() { vAlong = along; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform float uFade, uRun; uniform vec3 uInk; varying vec2 vAlong;
      void main() {
        float far = vAlong.y * ${LONG.toFixed(1)};
        float head = ${LONG.toFixed(1)} - far;
        float wide = head < 2.6 ? head / 2.6 : 0.2;
        float edge = fwidth(vAlong.x);
        float a = smoothstep(wide + edge, wide - edge, abs(vAlong.x));
        if (head >= 2.6) { float dash = fract((far - uRun) / 2.2); a *= smoothstep(0.0, 0.06, dash) * smoothstep(0.62, 0.56, dash); }
        gl_FragColor = linearToOutputTexel(vec4(uInk, a * uFade * smoothstep(0.0, 1.5, far) * 0.9));
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  let wanted = 0;

  return {
    mesh,
    show(drive, heights) {
      wanted = drive ? 1 : 0;
      if (!drive) return;
      const d = drive.data;
      let f = drive.frames - 1;
      let gone = 0;
      // Start behind the bumper, then walk back along the path.
      const start = 3.4;
      for (let i = 0; i <= STEPS; i++) {
        const goal = start + (LONG * i) / STEPS;
        while (f > 0 && gone < goal) {
          gone += Math.hypot(d[f * STRIDE] - d[(f - 1) * STRIDE], d[f * STRIDE + 1] - d[(f - 1) * STRIDE + 1]);
          f--;
        }
        const k = f * STRIDE;
        const next = Math.min(drive.frames - 1, f + 6) * STRIDE;
        const way = Math.atan2(d[next + 1] - d[k + 1], d[next] - d[k]);
        const [x, y, n] = [d[k + F.x], d[k + F.y], d[k + F.n]];
        for (const e of [0, 1]) {
          const side = (e * 2 - 1) * 1.25;
          const [px, py] = [x - Math.sin(way) * side, y + Math.cos(way) * side];
          at.set([px, heights.on(px, py, n) + 0.14, -py], i * 6 + e * 3);
        }
      }
      geometry.getAttribute('position').needsUpdate = true;
    },
    step(seconds, moving) {
      const { uFade, uRun } = uniforms;
      uFade.value += (wanted - uFade.value) * Math.min(1, seconds * 6);
      if (Math.abs(wanted - uFade.value) < 0.01) uFade.value = wanted;
      mesh.visible = uFade.value > 0;
      if (moving) uRun.value += seconds * 3.4;
      return mesh.visible && (moving || uFade.value !== wanted);
    },
  };
}
