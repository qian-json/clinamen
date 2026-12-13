import { BufferAttribute, BufferGeometry, Points } from 'three';
import { inkIndex } from './inks';
import { dice } from './line';
import type { Shade } from './shade';

const BOX = 34;

/** Falling snow as round dots of two sizes, always around the camera. */
export function makeFlakes(shade: Shade, amount: number) {
  const count = Math.round(amount * 1500), roll = dice(9), at = new Float32Array(count * 3).map(() => roll() * BOX);
  const shape = new BufferGeometry().setAttribute('position', new BufferAttribute(at, 3));
  const material = shade.material({
    vertex: /* glsl */ `
      uniform float uTime, uNow;
      uniform vec2 uScreen;
      void main() {
        float t = uTime + uNow, big = fract(position.x * 7.31);
        vec3 p = position + vec3(t * 2.6 + sin(t + position.z) * 0.4, -t * (2.6 + big * 1.6), t * 1.4);
        vec3 ahead = -vec3(viewMatrix[0][2], 0.0, viewMatrix[2][2]);
        vec3 middle = cameraPosition + ahead * ${(BOX * 0.62).toFixed(1)};
        p = middle + mod(p - middle, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
        vec4 v = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp((0.05 + big * big * 0.09) * uScreen.y / max(-v.z, 1.0), 1.5, uScreen.y * 0.02);
      }`,
    fragment: `void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; if (dot(q, q) > 1.0) discard; gl_FragColor = vec4(uInk[${inkIndex('snow')}], 1.0); }`,
  });
  const mesh = new Points(shape, material);
  mesh.frustumCulled = false;
  mesh.visible = count > 0;
  mesh.renderOrder = 5;
  return {
    mesh,
    dispose() {
      shape.dispose();
      material.dispose();
    },
  };
}
