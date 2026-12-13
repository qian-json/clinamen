import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry } from 'three';
import { CAR, F, STRIDE, type Drive, type Road } from '../../../core/sim';
import { inkIndex } from './inks';
import { clamp, dice } from './line';
import type { Shade } from './shade';

const MOST = 420;

/** Snow thrown up by the car: flat round puffs, light on top and shaded below, as in a comic. */
export function makePuffs(shade: Shade) {
  const square = new PlaneGeometry(2, 2), shape = new InstancedBufferGeometry();
  shape.index = square.index;
  shape.setAttribute('position', square.getAttribute('position'));
  const born = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4), push = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  shape.setAttribute('aBorn', born);
  shape.setAttribute('aPush', push);
  shape.instanceCount = 0;
  const material = shade.material({
    options: { side: 2 },
    vertex: /* glsl */ `
      attribute vec4 aBorn, aPush;
      uniform float uNow;
      varying vec2 vDisc;
      varying vec3 vAt;
      void main() {
        float age = uNow - aBorn.w, life = 0.75 + aPush.w * 0.6, t = age / life;
        vec3 at = aBorn.xyz + aPush.xyz * (1.0 - exp(-age * 2.2)) / 2.2;
        at.y = max(0.05, at.y - age * age * 1.5);
        float size = (age < 0.0 || t > 1.0) ? 0.0 : aPush.w * (0.35 + 0.65 * min(1.0, t * 3.5)) * (1.0 - t * t);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vAt = at + (right * position.x + vec3(0.0, 1.0, 0.0) * position.y) * size;
        vDisc = position.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
        // Big ones count as nearer than they are, so they cover the car as whole discs and never cut it into slices.
        vec4 nearer = projectionMatrix * (viewMatrix * vec4(vAt, 1.0) + vec4(0.0, 0.0, smoothstep(0.35, 0.6, aPush.w) * 4.5, 0.0));
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
      }`,
    fragment: /* glsl */ `
      varying vec2 vDisc;
      varying vec3 vAt;
      void main() {
        if (dot(vDisc, vDisc) > 1.0) discard;
        float lit = step(length(vDisc - vec2(-0.22, 0.34)), 0.98);
        gl_FragColor = vec4(printed(${inkIndex('snow')}, ${inkIndex('snowShade')}, lit, vAt), 1.0);
      }`,
  });
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  let next = 0;
  const roll = dice(5);

  function throwUp(x: number, y: number, t: number, vx: number, vy: number, up: number, size: number) {
    const k = next % MOST;
    next++;
    born.setXYZW(k, x, 0.2, -y, t);
    push.setXYZW(k, vx, up, -vy, size);
  }
  /** Puffs for one moment of a drive: a little when sliding, a lot when ploughing through deep snow. */
  function moment(c: ArrayLike<number>, k: number, t: number, lane: number) {
    const u = c[k + F.u], v = c[k + F.v], psi = c[k + F.psi], speed = Math.hypot(u, v);
    const deep = clamp((Math.abs(c[k + F.n]) + CAR.width / 2 - lane / 2 - 0.5) / 2, 0, 1), slide = clamp(Math.abs(v) / 2.2, 0, 1);
    const many = deep > 0 ? deep * Math.min(1, speed / 5) * 3 : slide * 0.7 + (c[k + F.brake] > 0.2 && speed > 3 ? 0.35 : 0);
    for (let i = 0; i < many; i++) {
      if (roll() > many - i) break;
      const front = deep > 0 ? 1.9 : -1.6, side = roll() < 0.5 ? -0.8 : 0.8;
      const x = c[k + F.x] + Math.cos(psi) * front - Math.sin(psi) * side, y = c[k + F.y] + Math.sin(psi) * front + Math.cos(psi) * side;
      const go = psi + Math.atan2(v, Math.max(u, 0.1)), out = (roll() - 0.5) * 2 * (1 + deep * 3);
      const fast = speed * (deep > 0 ? 0.75 : 0.25);
      throwUp(x, y, t, Math.cos(go) * fast - Math.sin(go) * out, Math.sin(go) * fast + Math.cos(go) * out, 0.6 + deep * (1.5 + roll() * 3.5), 0.16 + deep * (0.35 + roll() * 0.75) + roll() * 0.12);
    }
  }
  const done = () => {
    shape.instanceCount = Math.min(next, MOST);
    born.needsUpdate = push.needsUpdate = true;
  };
  return {
    mesh,
    clear() {
      next = 0;
      done();
    },
    set(drive: Drive | null, road: Road) {
      next = 0;
      if (drive) for (let f = 0; f < drive.frames; f += 2) moment(drive.data, f * STRIDE, f * drive.dt, road.lane);
      done();
    },
    add(c: ArrayLike<number>, t: number, road: Road) {
      moment(c, 0, t, road.lane);
      done();
    },
    dispose() {
      square.dispose();
      shape.dispose();
      material.dispose();
    },
  };
}
