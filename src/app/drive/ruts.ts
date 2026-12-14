/** Two furrows torn into whatever lies beside the road, with what came out of them heaped up on both sides. They fill in again when time runs back. */
import { BufferAttribute, BufferGeometry, Mesh, type Scene } from 'three';
import type { CarState } from '../../core/sim';
import { END } from '../../core/world/shade';
import { stageLight } from './light';
import type { Paved } from './path';

/** Across one furrow: how far from its middle, and how high, in metres. */
const WIDE = 0.42;
const SHAPE = [[-WIDE, 0], [-0.21, 0.13], [0, 0.04], [0.21, 0.13], [WIDE, 0]] as const;
const ACROSS = SHAPE.length, MOST = 260;
/** Metres between two rows of points. */
const STEP = 0.28;

export interface Ruts {
  /** Call it for every new moment of a live drive. `axle` is where the rear wheels are from the car's middle, `aside` how far apart by half. */
  add(state: CarState, axle: number, aside: number, paved: Paved, heightAt: (x: number, y: number, near?: number) => number): void;
  clear(): void;
  dispose(): void;
}

export function createRuts(scene: Scene, low: boolean): Ruts {
  const material = stageLight(scene, low).material({
    transparent: true, side: 2,
    vertexShader: /* glsl */ `
      attribute vec3 rut;
      varying vec3 vPos, vRut;
      void main() {
        vPos = position;
        vRut = rut;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNow;
      uniform vec3 uDust;
      varying vec3 vPos, vRut;
      void main() {
        // x is when, y how far from the middle, z how deep.
        if (vRut.x > uNow) discard;
        float crumbs = texture2D(uNoise, vPos.xz * 1.3).r, grit = texture2D(uNoise, vPos.xz * 4.3).b, fine = texture2D(uNoise, vPos.zx * 9.0).b;
        // Torn, not cut: whole bites are missing from the sides.
        float edge = abs(vRut.y) + (crumbs - 0.5) * 1.5 + (grit - 0.5) * 0.9 + (1.0 - vRut.z) * 1.1;
        if (edge > 0.8) discard;
        vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
        n = normalize((n.y < 0.0 ? -n : n) * 0.7 + vec3(0.0, 0.5, 0.0) + vec3(grit - 0.5, 0.0, fine - 0.5) * 2.6);
        vec3 earth = mix(vec3(0.062, 0.047, 0.033), uDust * 0.42, uGravel * 0.6) * (1.0 - 0.4 * uWet);
        vec3 albedo = mix(earth, vec3(0.7, 0.77, 0.87), uWinter) * (0.45 + 1.1 * fine) * mix(0.55, 1.0, smoothstep(0.0, 0.45, abs(vRut.y)));
        vec2 car = carShadow(vPos);
        vec3 light = skyLight(n) * car.x + uKey * max(dot(n, uKeyDir), 0.0) * car.y * treeShadow(vPos) + carLights(vPos, n);
        gl_FragColor = finish(throughHaze(albedo * light, vPos), smoothstep(0.8, 0.62, edge));
        ${END}
      }`,
  });
  const sides = [1, -1].map((side) => {
    const g = new BufferGeometry(), index: number[] = [];
    for (let i = 0; i < MOST - 1; i++) for (let k = 0; k < ACROSS - 1; k++) {
      const v = i * ACROSS + k;
      index.push(v, v + 1, v + ACROSS, v + ACROSS, v + 1, v + ACROSS + 1);
    }
    const position = new BufferAttribute(new Float32Array(MOST * ACROSS * 3), 3), rut = new BufferAttribute(new Float32Array(MOST * ACROSS * 3).fill(1e9), 3);
    g.setAttribute('position', position).setAttribute('rut', rut).setIndex(index);
    g.setDrawRange(0, 0);
    const mesh = new Mesh(g, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 12.5;
    scene.add(mesh);
    return { side, g, position, rut, mesh, rows: 0, last: null as { x: number; y: number } | null };
  });

  return {
    add(state, axle, aside, { right, left }, heightAt) {
      const [c, q] = [Math.cos(state.psi), Math.sin(state.psi)], drift = Math.atan2(state.v, Math.max(1, state.u));
      const [wx, wy] = [Math.cos(state.psi + drift), Math.sin(state.psi + drift)], speed = Math.hypot(state.u, state.v);
      for (const one of sides) {
        const away = aside * one.side, n = state.n + away, past = n > 0 ? n - left : right - n;
        const [x, y] = [state.x + c * axle - q * away, state.y + q * axle + c * away];
        if (past < -0.1 || speed < 0.6 || one.rows >= MOST) {
          one.last = null;
          continue;
        }
        if (one.last && Math.hypot(x - one.last.x, y - one.last.y) < STEP) continue;
        const deep = Math.min(1, Math.max(0, past / 0.5)) * Math.min(1, 0.4 + speed / 12), broken = !one.last;
        SHAPE.forEach(([out, up], k) => {
          const v = one.rows * ACROSS + k, [px, py] = [x - wy * out, y + wx * out];
          one.position.setXYZ(v, px, heightAt(px, py, state.s) + 0.03 + up * deep * (0.4 + 1.2 * Math.random()), -py);
          one.rut.setXYZ(v, broken ? 1e9 : state.t, out / WIDE, deep);
        });
        one.rows++;
        one.last = { x, y };
        one.g.setDrawRange(0, Math.max(0, one.rows - 1) * (ACROSS - 1) * 6);
        one.position.needsUpdate = one.rut.needsUpdate = true;
      }
    },
    clear() {
      for (const one of sides) {
        [one.rows, one.last] = [0, null];
        one.g.setDrawRange(0, 0);
      }
    },
    dispose() {
      for (const { mesh, g } of sides) {
        mesh.removeFromParent();
        g.dispose();
      }
      material.dispose();
    },
  };
}
