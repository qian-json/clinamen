import {
  BufferAttribute, CustomBlending, DataTexture, DynamicDrawUsage, FloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
  NearestFilter, OneFactor, OneMinusSrcAlphaFactor, RGBAFormat,
} from 'three';
import { F, STRIDE, type Drive } from '../../sim/types';
import type { Ground } from '../ground/heights';
import { SCREEN_LINE } from '../line';
import type { Shade } from '../shade';

export interface FuturesOptions {
  /** Let them grow out of the car. Leave off while something is being dragged, so they follow at once. */
  grow?: boolean;
  /** One drive to draw brighter and wider than the rest, by its place in the list. */
  highlight?: number;
}

/** Light trails for many possible drives, like a long exposure. White ones stay on the road. Red ones break up where they leave it. */
export interface Trails {
  mesh: Mesh;
  set(drives: Drive[], ground: Ground, options?: FuturesOptions): void;
  /** Fades everything, 0 to 1. */
  strength: number;
  /** Advance the growth. True while still growing. */
  update(dt: number): boolean;
  /** The drive whose trail is nearest to a point in screen pixels, or -1. */
  nearest(x: number, y: number, project: (x: number, y: number, z: number, out: { x: number; y: number; w: number }) => void, within?: number): number;
}

const MOST = 200;
const POINTS = 64;
const LAST = POINTS - 1;
const GROW = 1.5;
/** The point where a lost trail leaves the lane. The ones after it are for the part that breaks up. */
const BREAK = 45;
/** Metres between the distances where it's measured how far the trails have spread. */
const EVERY = 3;

export function makeTrails(shade: Shade): Trails {
  // One row per drive: position, and distance travelled. Uploading it is the whole cost of an update.
  // The last row says how spread out the trails are at each distance: lost ones in x and y, saved ones in z and w.
  const data = new Float32Array((MOST + 1) * POINTS * 4);
  const texture = new DataTexture(data, POINTS, MOST + 1, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;

  const g = new InstancedBufferGeometry();
  const strip = new Float32Array(POINTS * 2 * 3), index: number[] = [];
  for (let i = 0; i < POINTS; i++) {
    strip.set([i, -1, 0, i, 1, 0], i * 6);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  g.setAttribute('position', new BufferAttribute(strip, 3));
  g.setIndex(index);
  /** row, when it left the lane as a share of the drive (2 if it never did), highlighted, length of its pieces */
  const kind = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(DynamicDrawUsage);
  g.setAttribute('kind', kind);
  g.instanceCount = 0;

  const own = { uPaths: { value: texture }, uGrown: { value: 1 }, uStrength: { value: 1 }, uShadeUnder: shade.uniforms.uTrailShade };
  const material = shade.material({
    own,
    transparent: true,
    depthWrite: false,
    side: 2,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec4 kind;
      uniform sampler2D uPaths;
      uniform vec2 uScreen;
      uniform float uRatio;
      varying float vSide, vHalf, vAlong, vPoint, vWhen, vPiece, vSpecial, vSeed, vShare;
      varying vec3 vPos;
      ${SCREEN_LINE}
      vec4 point(int i) { return texelFetch(uPaths, ivec2(clamp(i, 0, ${POINTS - 1}), int(kind.x)), 0); }
      void main() {
        int i = int(position.x);
        mat4 m = projectionMatrix * viewMatrix;
        vec4 at = point(i);
        vec4 p = m * vec4(at.xyz, 1.0);
        vec2 across = sideways(m * vec4(point(i - 1).xyz, 1.0), p, m * vec4(point(i + 1).xyz, 1.0), uScreen * 0.5);
        vHalf = (8.5 + 5.0 * kind.z) * uRatio;
        vSide = position.y * vHalf;
        vAlong = at.w;
        vPoint = position.x;
        bool lost = kind.y < 1.5;
        vWhen = !lost ? vPoint / ${LAST}.0 : vPoint < ${BREAK}.0 ? vPoint / ${BREAK}.0 * kind.y : mix(kind.y, 1.0, (vPoint - ${BREAK}.0) / ${LAST - BREAK}.0);
        vSpecial = kind.z;
        vPiece = kind.w;
        vSeed = fract(kind.x * 0.618);
        // Where trails lie on top of each other, each gets only its share of the light, so a crowd never adds up to a solid bar.
        float far = min(at.w / ${EVERY}.0, ${LAST - 1}.0);
        vec4 spread = mix(texelFetch(uPaths, ivec2(int(far), ${MOST}), 0), texelFetch(uPaths, ivec2(int(far) + 1, ${MOST}), 0), fract(far));
        float room = (lost ? spread.x : spread.z) * projectionMatrix[1][1] * uScreen.y * 0.5 / (uRatio * max(p.w, 0.1));
        vShare = mix(1.0 - pow(lost ? 0.45 : 0.12, (room + 2.0) / (1.6 * max(1.0, lost ? spread.y : spread.w))), 1.0, vSpecial);
        vPos = at.xyz;
        // Same place on screen, but a step nearer in depth, so the soft edge isn't cut by the road in front of it.
        vec3 nearer = at.xyz + (cameraPosition - at.xyz) * min(0.09, 0.8 / max(p.w, 1.0));
        vec4 q = m * vec4(nearer, 1.0);
        p.xy += across * vSide / (uScreen * 0.5) * p.w;
        p.z = q.z / max(q.w, 0.01) * p.w;
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uGrown, uStrength, uShadeUnder, uRatio;
      varying float vSide, vHalf, vAlong, vPoint, vWhen, vPiece, vSpecial, vSeed, vShare;
      varying vec3 vPos;
      void main() {
        if (vWhen > uGrown) discard;
        float px = abs(vSide) / uRatio;
        bool lost = vPiece > 0.0;
        float ends = smoothstep(0.4, 4.0, vAlong);
        if (!lost) ends *= smoothstep(${LAST}.0, ${LAST - 8}.0, vPoint);
        // A lost one holds together to the edge of the lane, then breaks into shorter and shorter pieces.
        else if (vPoint > ${BREAK}.0) {
          float t = (vPoint - ${BREAK}.0) / ${LAST - BREAK}.0;
          float dash = fract(vAlong / vPiece + vSeed);
          float w = fwidth(vAlong) / vPiece + 0.02;
          float gap = 0.2 + 0.62 * t;
          ends *= smoothstep(gap - w, gap + w, dash) * smoothstep(1.0, 0.99 - w, dash) * (1.0 - smoothstep(0.55, 1.0, t));
        }
        float wide = 0.6 + 0.25 * vShare + 0.8 * vSpecial;
        float core = 1.0 - smoothstep(wide - 0.5, wide + 0.75, px);
        float halo = exp(-px * px / (9.0 + 14.0 * vSpecial)) * (1.0 - smoothstep(vHalf / uRatio - 2.5, vHalf / uRatio, px));
        float tip = smoothstep(0.08, 0.0, uGrown - vWhen) * step(uGrown, 0.999) * (0.3 + 0.7 * vShare);

        vec3 hot = lost ? vec3(1.0, 0.36, 0.28) : vec3(1.0, 0.965, 0.9);
        vec3 warm = lost ? vec3(0.94, 0.07, 0.045) : vec3(1.0, 0.79, 0.5);
        float see = ends * uStrength * (1.0 - 0.8 * hazeAmount(vPos)) * (lost ? 0.86 : 1.0);
        float line = core * see * min(0.97, vShare * (1.0 + 0.3 * uShadeUnder)) * (1.0 + tip);
        float soft = halo * see * vShare * (0.24 + 0.2 * vSpecial + 0.5 * tip);

        vec3 c = mix(warm, hot, core * (lost ? 0.35 : 0.85)) * line + warm * soft * (1.0 - 0.75 * uShadeUnder);
        // In daylight a soft shade under each trail is what makes white show up on white.
        float cover = min(1.0, line + soft * uShadeUnder * 1.9);
        c += vec3(0.05, 0.09, 0.17) * soft * uShadeUnder * 1.9 * (1.0 - line);
        if (cover + c.r < 0.004) discard;
        gl_FragColor = vec4(c, cover);
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 35;
  mesh.visible = false;

  let count = 0, grown = 1;
  const order = new Int16Array(MOST);
  const at = { x: 0, y: 0, w: 0 };

  return {
    mesh,
    strength: 1,
    set(drives, ground, { grow = false, highlight = -1 } = {}) {
      count = Math.min(MOST, drives.length);
      // Lost ones first, then the ones that make it, and the chosen one on top.
      let row = 0;
      for (let pass = 0; pass < 3; pass++) {
        for (let d = 0; d < count; d++) {
          if ((d === highlight ? 2 : drives[d].saved ? 1 : 0) === pass) order[row++] = d;
        }
      }
      const spread = [0, 1].map(() => Array.from({ length: POINTS }, () => ({ n: 0, sum: 0, squares: 0 })));
      for (let r = 0; r < count; r++) {
        const drive = drives[order[r]], from = drive.data, last = drive.frames - 1;
        const lost = !drive.saved;
        const left = lost ? Math.min(0.98, (drive.leftLaneAt ?? Infinity) / (last * drive.dt)) : 2;
        let along = 0, px = 0, py = 0, atBreak = 0, seen = -1;
        for (let k = 0; k < POINTS; k++) {
          const when = !lost ? k / LAST : k < BREAK ? (k / BREAK) * left : left + ((1 - left) * (k - BREAK)) / (LAST - BREAK);
          const f = when * last, a = Math.min(last - 1, Math.floor(f)), t = f - a;
          const p = a * STRIDE, q = p + STRIDE;
          const x = from[p + F.x] + (from[q + F.x] - from[p + F.x]) * t, y = from[p + F.y] + (from[q + F.y] - from[p + F.y]) * t;
          const s = from[p + F.s] + (from[q + F.s] - from[p + F.s]) * t, n = from[p + F.n] + (from[q + F.n] - from[p + F.n]) * t;
          if (k) along += Math.hypot(x - px, y - py);
          if (k === BREAK) atBreak = along;
          px = x;
          py = y;
          const o = (r * POINTS + k) * 4;
          data[o] = x;
          data[o + 1] = ground.on(s, n, x, y) + 0.07;
          data[o + 2] = -y;
          data[o + 3] = along;
          const step = Math.min(LAST, Math.round(along / EVERY));
          if (step === seen) continue;
          seen = step;
          const here = spread[lost ? 0 : 1][step];
          here.n++;
          here.sum += n;
          here.squares += n * n;
        }
        // Three pieces at least, however soon after leaving the lane the drive ends.
        kind.setXYZW(r, r, left, order[r] === highlight ? 1 : 0, lost ? Math.min(1.5, Math.max(0.5, (along - atBreak) / 3)) : 0);
      }
      spread.forEach((side, which) => side.forEach(({ n, sum, squares }, k) => {
        const o = (MOST * POINTS + k) * 4 + which * 2;
        // About the width that holds most of them, and how many share it.
        data[o] = n ? 2.5 * Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2)) : 0;
        data[o + 1] = n;
      }));
      texture.needsUpdate = true;
      kind.needsUpdate = true;
      g.instanceCount = count;
      mesh.visible = count > 0;
      if (grow) grown = 0;
      own.uGrown.value = grown;
    },
    update(dt) {
      own.uStrength.value = this.strength;
      if (grown >= 1) return false;
      grown = Math.min(1, grown + dt / GROW);
      own.uGrown.value = 1 - (1 - grown) ** 2.2;
      return true;
    },
    nearest(x, y, project, within = 24) {
      let best = within * within, found = -1;
      for (let r = 0; r < count; r++) {
        for (let k = 2; k < POINTS; k++) {
          const o = (r * POINTS + k) * 4;
          project(data[o], data[o + 1], data[o + 2], at);
          if (at.w <= 0) continue;
          const d = (at.x - x) ** 2 + (at.y - y) ** 2;
          if (d < best) { best = d; found = order[r]; }
        }
      }
      return found;
    },
  };
}
