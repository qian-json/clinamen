/**
 * Lumps of snow, earth or gravel that a car tears out of the ground beside the road. They fly, land and stay there. Every
 * one knows when it was thrown, so when time runs backwards they all jump back into the ground.
 */
import { IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type Scene } from 'three';
import type { CarState } from '../../core/sim';
import { END } from '../../core/world/shade';
import { stageLight } from './light';
import type { Paved } from './path';

const MOST = 420;
const FALL = 9.81;
/** Lumps thrown by each wheel in the moment it leaves the road, and then for every metre it ploughs on. */
const BURST = 26, EACH_METRE = 1.5;
/** Slower than this, m/s, a wheel only sinks in. */
const SLOWEST = 2.5;

export interface Clods {
  /** Call it for every new moment of a live drive. `wheels` are where they stand from the car's middle, ahead and to the left. */
  add(state: CarState, wheels: readonly (readonly [number, number])[], paved: Paved, heightAt: (x: number, y: number, near?: number) => number): void;
  clear(): void;
  dispose(): void;
}

export function createClods(scene: Scene, low: boolean): Clods {
  const most = low ? MOST / 2 : MOST;
  const shape = new InstancedBufferGeometry();
  const lump = new IcosahedronGeometry(1, 0), corners = lump.getAttribute('position');
  // Not round: every corner is pulled in or pushed out, the same for faces that share it.
  for (let i = 0; i < corners.count; i++) {
    const [x, y, z] = [corners.getX(i), corners.getY(i), corners.getZ(i)], r = 0.62 + 0.5 * Math.abs(Math.sin(x * 12.3 + y * 45.1 + z * 78.7));
    corners.setXYZ(i, x * r, y * r * 0.8, z * r);
  }
  shape.setAttribute('position', corners);
  const birth = new InstancedBufferAttribute(new Float32Array(most * 4).fill(1e9), 4), thrown = new InstancedBufferAttribute(new Float32Array(most * 4), 4);
  const size = new InstancedBufferAttribute(new Float32Array(most * 2), 2);
  shape.setAttribute('birth', birth).setAttribute('thrown', thrown).setAttribute('size', size);
  shape.instanceCount = most;

  const material = stageLight(scene, low).material({
    vertexShader: /* glsl */ `
      attribute vec4 birth, thrown;
      attribute vec2 size;
      uniform float uNow, uWinter;
      varying vec3 vPos;
      varying float vSeed;
      void main() {
        float age = uNow - birth.w, flown = min(age, thrown.w);
        vSeed = size.y;
        if (age < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float turn = size.y * 40.0 + flown * (6.0 + 14.0 * fract(size.y * 7.3)), c = cos(turn), s = sin(turn);
        vec3 p = position * size.x * (1.0 - 0.3 * uWinter);
        p = vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
        p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
        vPos = p + birth.xyz + thrown.xyz * flown - vec3(0.0, ${(FALL / 2).toFixed(3)} * flown * flown, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uDust, uGrassDark;
      varying vec3 vPos;
      varying float vSeed;
      void main() {
        vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
        if (dot(n, cameraPosition - vPos) < 0.0) n = -n;
        // Snow lets light through, so its dark side isn't dark.
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.55 * uWinter));
        vec3 earth = mix(vec3(0.1, 0.07, 0.045), uGrassDark * 0.8, step(0.72, fract(vSeed * 13.7)));
        earth = mix(earth, uDust * 0.55, uGravel * 0.6) * (1.0 - 0.35 * uWet);
        vec3 albedo = mix(earth, vec3(0.8, 0.85, 0.92), uWinter) * (0.8 + 0.4 * vSeed);
        gl_FragColor = finish(throughHaze(albedo * (skyLight(n) + uKey * max(dot(n, uKeyDir), 0.0) + carLights(vPos, n) * 0.6), vPos), 1.0);
        ${END}
      }`,
  });
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  let next = 0;
  /** What each wheel still owes, and whether it's off the road already. */
  let owes = [0, 0, 0, 0], off = [false, false, false, false];
  let last: { x: number; y: number } | null = null;

  return {
    add(state, wheels, { right, left }, heightAt) {
      const moved = last ? Math.min(1.5, Math.hypot(state.x - last.x, state.y - last.y)) : 0;
      last = { x: state.x, y: state.y };
      const [c, q] = [Math.cos(state.psi), Math.sin(state.psi)], speed = Math.hypot(state.u, state.v);
      if (speed < SLOWEST) return;
      const [vx, vy] = [state.u * c - state.v * q, state.u * q + state.v * c];
      let threw = false;
      wheels.forEach(([ahead, aside], w) => {
        // Near enough: the road bends little over the length of a car.
        const n = state.n + aside, past = n > 0 ? n - left : right - n;
        if (past < 0.15) {
          off[w] = false;
          return;
        }
        if (!off[w]) owes[w] += BURST * Math.min(1, speed / 14);
        off[w] = true;
        owes[w] += moved * EACH_METRE * Math.min(1, speed / 8);
        const [x, y] = [state.x + c * ahead - q * aside, state.y + q * ahead + c * aside], out = Math.sign(n);
        for (; owes[w] >= 1; owes[w]--) {
          const i = next++ % most, [a, b, d, e] = [Math.random(), Math.random(), Math.random(), Math.random()];
          // Forward with the car, up, and away from the wheel on both sides, most of them outward.
          const side = (b < 0.7 ? out : -out) * (0.6 + 2.4 * a * a), keep = 0.25 + 0.5 * d;
          const [dx, dy] = [vx * keep - q * side, vy * keep + c * side], up = (1 + 3.4 * e * e) * Math.min(1.25, 0.45 + speed / 20);
          const from = heightAt(x, y, state.s) + 0.03, about = (2 * up) / FALL, to = heightAt(x + dx * about, y + dy * about, state.s);
          const fly = (up + Math.sqrt(Math.max(0, up * up + 2 * FALL * (from - to)))) / FALL;
          birth.setXYZW(i, x + (a - 0.5) * 0.3, from, -(y + (d - 0.5) * 0.3), state.t - e * 0.02);
          thrown.setXYZW(i, dx, up, -dy, fly);
          size.setXY(i, 0.035 + 0.12 * b ** 3 + 0.03 * e, a);
          threw = true;
        }
      });
      if (threw) birth.needsUpdate = thrown.needsUpdate = size.needsUpdate = true;
    },
    clear() {
      (birth.array as Float32Array).fill(1e9);
      birth.needsUpdate = true;
      [next, owes, off, last] = [0, [0, 0, 0, 0], [false, false, false, false], null];
    },
    dispose() {
      mesh.removeFromParent();
      shape.dispose();
      lump.dispose();
      material.dispose();
    },
  };
}
