import { BufferAttribute, BufferGeometry, Mesh } from 'three';
import { inkIndex } from './inks';
import type { Shade } from './shade';

/** Where a try left the lane, which way the car was going, and when its stake comes up. */
export interface Stake { x: number; y: number; psi: number; when: number }

/** Height and width of a stake, and of its dark rim. */
const TALL = 1.2, WIDE = 0.12, RIM = 0.05;

/** Thin stakes in the snow, one for every try that failed. They come up one after another, and go down flat when the car gets there. */
export function makeStakes(shade: Shade) {
  const own = { uUntil: { value: 1 } };
  const material = shade.material({
    own,
    options: { side: 2 },
    vertex: /* glsl */ `
      attribute vec4 aFoot;
      attribute float aInk;
      uniform vec4 uCar;
      uniform float uUntil;
      varying vec3 vAt;
      flat varying int vInk;
      void main() {
        float up = clamp((uUntil - aFoot.w) * 16.0, 0.0, 1.0) * smoothstep(2.4, 4.6, distance(aFoot.xz, uCar.xy));
        vAt = vec3(position.x, position.y * up, position.z);
        vInk = int(aInk + 0.5);
        gl_Position = projectionMatrix * viewMatrix * vec4(vAt, up > 0.02 ? 1.0 : 0.0);
      }`,
    fragment: /* glsl */ `
      varying vec3 vAt;
      flat varying int vInk;
      void main() { gl_FragColor = vec4(mix(uInk[vInk], printed(vInk, vInk, 1.0, vAt), 0.25), 1.0); }`,
  });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return {
    mesh,
    set(stakes: Stake[]) {
      mesh.geometry.dispose();
      mesh.visible = stakes.length > 0;
      const at: number[] = [], foot: number[] = [], ink: number[] = [], index: number[] = [];
      for (const { x, y, psi, when } of stakes) {
        for (const [wide, tall, back, lit] of [[WIDE + RIM * 2, TALL + RIM, 0.03, 'dark'], [WIDE, TALL, 0, 'band']] as const) {
          const i = at.length / 3, bx = x + Math.cos(psi) * back, by = y + Math.sin(psi) * back, nx = (-Math.sin(psi) * wide) / 2, ny = (Math.cos(psi) * wide) / 2;
          at.push(bx + nx, 0, -(by + ny), bx - nx, 0, -(by - ny), bx + nx, tall, -(by + ny), bx - nx, tall, -(by - ny));
          for (let k = 0; k < 4; k++) {
            foot.push(x, 0, -y, when);
            ink.push(inkIndex(lit));
          }
          index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
        }
      }
      mesh.geometry = new BufferGeometry()
        .setAttribute('position', new BufferAttribute(new Float32Array(at), 3))
        .setAttribute('aFoot', new BufferAttribute(new Float32Array(foot), 4))
        .setAttribute('aInk', new BufferAttribute(new Float32Array(ink), 1))
        .setIndex(index);
    },
    /** Shows the ones that are due by now. */
    until(t: number) { own.uUntil.value = t; },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
