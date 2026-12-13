/** The tail lights of the drives that didn't make it, left burning in the snow where each one stopped. */
import { BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three';
import type { CarState, Drive } from '../../core/sim';
import type { Stage } from '../../core/world';
import { momentAt } from './night';

export interface Embers {
  /** `grow` lights them one after another, nearest first, as if the cars arrived there. */
  set(drives: Drive[], grow: boolean): void;
  fade(strength: number): void;
  update(dt: number): boolean;
}

const MOST = 64;
/** Metres across one pair with its glow, how high the lamps sit, and how far apart two pairs have to be to tell them apart. */
const ACROSS = 3.2, ABOVE = 0.8, APART = 1.5;
/** Seconds until the first one lights, between the first and the last, and for one to come up. */
const FIRST = 0.75, SPREAD = 1.25, RISE = 0.2;

export function makeEmbers(stage: Stage): Embers {
  const g = new BufferGeometry();
  const at = new BufferAttribute(new Float32Array(MOST * 3), 3), when = new BufferAttribute(new Float32Array(MOST), 1);
  g.setAttribute('position', at);
  g.setAttribute('when', when);
  const uniforms = { uClock: { value: 1e3 }, uStrength: { value: 0 }, uPixels: { value: 1 } };
  const points = new Points(g, new ShaderMaterial({
    uniforms,
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute float when;
      uniform float uClock, uPixels;
      varying float vLit, vFlare;
      void main() {
        vec4 p = viewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * p;
        float age = uClock - when;
        vLit = smoothstep(0.0, ${RISE}, age);
        // Brakes on as it arrives, then just the lights.
        vFlare = exp(-max(age, 0.0) * 2.6);
        gl_PointSize = clamp(uPixels * 0.5 * ${ACROSS.toFixed(1)} * projectionMatrix[1][1] / -p.z, uPixels * 0.02, uPixels * 0.14);
        // A step nearer, so the snow they sit in doesn't swallow them.
        gl_Position.z -= 0.0012 * gl_Position.w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      varying float vLit, vFlare;
      float box(vec2 p, vec2 size, float round_) { vec2 q = abs(p) - size + round_; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - round_; }
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float soft = fwidth(p.x) * 1.2;
        float lamp = box(vec2(abs(p.x) - 0.4, p.y), vec2(0.15, 0.05), 0.045);
        float on = 1.0 - smoothstep(-soft, soft, lamp);
        float glow = exp(-max(lamp, 0.0) * 6.0) * (1.0 - smoothstep(0.6, 1.0, length(p))) * (0.6 + 0.4 * vFlare);
        vec3 c = mix(vec3(0.9, 0.05, 0.05), mix(vec3(1.0, 0.26, 0.18), vec3(1.0, 0.78, 0.66), vFlare), on);
        float cover = max(glow, on) * vLit * uStrength;
        if (cover < 0.004) discard;
        gl_FragColor = vec4(c, cover);
      }`,
  }));
  points.frustumCulled = false;
  points.renderOrder = 34;
  points.visible = false;
  stage.scene.add(points);

  let clock = 1e3, until = 0;
  return {
    set(drives, grow) {
      // Farthest first, so the near ones are drawn over them.
      const ends: CarState[] = [];
      for (const end of drives.filter((d) => d.leftLaneAt !== null).map((d) => momentAt(d, (d.frames - 1) * d.dt)).sort((a, b) => b.s - a.s)) {
        // Many end up in the same spot. One pair of lights stands for them all.
        if (ends.length < MOST && ends.every((other) => Math.hypot(other.x - end.x, other.y - end.y) > APART)) ends.push(end);
      }
      ends.forEach(({ x, y, s }, i) => {
        at.setXYZ(i, x, stage.heightAt(x, y, s) + ABOVE, -y);
        when.setX(i, FIRST + (SPREAD * (ends.length - 1 - i)) / Math.max(1, ends.length - 1));
      });
      g.setDrawRange(0, ends.length);
      at.needsUpdate = when.needsUpdate = true;
      until = FIRST + SPREAD + 1.8;
      if (grow) clock = 0;
      uniforms.uClock.value = clock;
      stage.redraw();
    },
    fade(strength) {
      uniforms.uStrength.value = strength;
      points.visible = strength > 0;
    },
    update(dt) {
      uniforms.uPixels.value = stage.renderer.domElement.height;
      if (clock >= until) {
        clock = 1e3;
        return false;
      }
      uniforms.uClock.value = clock += dt;
      return true;
    },
  };
}
