/**
 * Crumbs of snow the car throws up when it leaves the road. Where each one is depends only on the time in
 * the drive, so they fly back into place when somebody pulls the car back.
 */
import { BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three';
import { CAR, F, STRIDE, type Drive } from '../../../core/sim';
import type { Heights } from './heights';

const MOST = 1100;
/** Crumbs in the burst when it first ploughs into the snow, and the frames they come out over. */
const BURST = 46;
const FIRST = 9;

export interface Spray {
  points: Points;
  setDrive(drive: Drive | null, heights: Heights): void;
  setTime(seconds: number): void;
  resize(height: number): void;
}

export function makeSpray(): Spray {
  const geometry = new BufferGeometry();
  const [start, speed, birth] = [new Float32Array(MOST * 3), new Float32Array(MOST * 3), new Float32Array(MOST * 2)];
  geometry.setAttribute('position', new BufferAttribute(start, 3));
  geometry.setAttribute('speed', new BufferAttribute(speed, 3));
  geometry.setAttribute('birth', new BufferAttribute(birth, 2));
  const uniforms = { uTime: { value: 0 }, uPixels: { value: 1000 } };
  const points = new Points(geometry, new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `attribute vec3 speed; attribute vec2 birth; uniform float uTime, uPixels; varying float vShow;
      void main() {
        float age = uTime - birth.x;
        float fall = 4.9 * age * age;
        vec3 at = position + speed * age * exp(-age * 0.5);
        at.y -= fall;
        float size = birth.y * (1.0 - smoothstep(0.75, 1.15, age));
        vShow = age > 0.0 && at.y > position.y - 0.5 ? 1.0 : 0.0;
        vec4 here = modelViewMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * here;
        gl_PointSize = vShow * size * uPixels * projectionMatrix[1][1] / -here.z;
      }`,
    fragmentShader: /* glsl */ `varying float vShow;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = dot(p, p);
        if (r > 1.0 || vShow < 0.5) discard;
        float light = dot(normalize(vec3(p.x, -p.y, sqrt(1.0 - r))), normalize(vec3(-0.5, 0.7, 0.45)));
        gl_FragColor = linearToOutputTexel(vec4(mix(vec3(0.42, 0.56, 0.68), vec3(1.0), smoothstep(-0.2, 0.75, light)), 1.0));
      }`,
  }));
  points.frustumCulled = false;

  return {
    points,
    setDrive(drive, heights) {
      let made = 0;
      let into = 0;
      for (let f = 2; drive && f < drive.frames && made < MOST - 8; f++) {
        const k = f * STRIDE;
        const d = drive.data;
        const fast = Math.hypot(d[k + F.u], d[k + F.v]);
        const [x, y, psi, n] = [d[k + F.x], d[k + F.y], d[k + F.psi], d[k + F.n]];
        const deep = heights.on(x, y, n);
        if (deep < 0.25 || fast < 1.5) continue;
        const way = Math.atan2(d[k + F.y] - d[k - STRIDE + F.y], d[k + F.x] - d[k - STRIDE + F.x]);
        // The first moments in the snow throw a whole sheet of it up, the rest only a trail.
        const burst = into++ < FIRST ? Math.min(1, fast / 8) : 0;
        for (let i = 0; i < Math.min(7, fast * 0.8) + burst * BURST && made < MOST; i++) {
          const roll = (q: number) => Math.abs(Math.sin(f * 12.9898 + i * 78.233 + q * 37.719) * 43758.5453) % 1;
          const ahead = CAR.nose - roll(1) * 3.6;
          const side = (roll(2) < 0.5 ? -1 : 1) * (0.5 + 0.5 * roll(3));
          start.set([x + ahead * Math.cos(psi) - side * Math.sin(psi), deep * 0.8, -(y + ahead * Math.sin(psi) + side * Math.cos(psi))], made * 3);
          const out = side * (0.8 + (2.2 + 1.6 * burst) * roll(4)) * Math.min(1, fast / 7);
          const on = fast * (0.35 + 0.4 * roll(5));
          speed.set([on * Math.cos(way) - out * Math.sin(way), (1.2 + (3.6 + 2.4 * burst) * roll(6)) * Math.min(1, fast / 6), -(on * Math.sin(way) + out * Math.cos(way))], made * 3);
          birth.set([f * drive.dt, 0.14 + 0.34 * roll(7) ** 2], made * 2);
          made++;
        }
      }
      for (const name of ['position', 'speed', 'birth']) geometry.getAttribute(name).needsUpdate = true;
      geometry.setDrawRange(0, made);
    },
    setTime: (seconds) => void (uniforms.uTime.value = seconds),
    resize: (height) => void (uniforms.uPixels.value = height / 2),
  };
}
