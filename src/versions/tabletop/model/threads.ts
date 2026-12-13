/**
 * Drives, as sewing thread laid over the snow. Each one is a whole drive and ends in a pin where that car
 * ended up. Blue stayed in the lane, dark ones didn't. Used for the futures, and for drives of your own.
 */
import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, InstancedBufferAttribute, InstancedMesh, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  Object3D, ShaderMaterial, SphereGeometry, Vector2, type Group,
} from 'three';
import { F, STRIDE, type Drive } from '../../../core/sim';
import { COBALT, THREAD } from '../palette';
import type { Heights } from './heights';
import { onBlock, onPieces, type Block } from './place';

/** Points along each thread. */
const KNOTS = 64;
/** Pins stand at least this far apart, and this far from the car that follows a thread, so they never pile up. */
const APART = 2.1;
const CLEAR = 6;

export interface Threads {
  setBlock(block: Block, heights: Heights): void;
  /** How many extra pieces of road there are to lie on. */
  setPieces(count: number): void;
  /** `grow` sends them out from the car. Otherwise they slide over from where they were. */
  show(drives: readonly Drive[], grow: boolean): void;
  /** Take charge of that slide: 0 is where they were, 1 is all the way over. */
  slide(part: number): void;
  /** Take them up again. */
  hide(): void;
  /** One thread to stand out while the car follows it, or -1. */
  pick(index: number): void;
  /** Size of the picture, and how many of its pixels make one on the page. */
  resize(width: number, height: number, dots: number): void;
  /** Move on by some seconds. True while anything is still moving. */
  step(seconds: number): boolean;
  readonly shown: boolean;
}

/** `most` is how many there can be, `stout` how thick they are next to the thinnest. */
export function makeThreads(parent: Group, most: number, stout: number): Threads {
  const corners = most * KNOTS * 2;
  const from = new Float32Array(corners * 3);
  const to = new Float32Array(corners * 3);
  const info = new Float32Array(corners * 4);
  const extra = new Float32Array(corners);
  const geometry = new BufferGeometry();
  const [fromAt, toAt, infoAt, extraAt] = [new BufferAttribute(from, 3), new BufferAttribute(to, 3), new BufferAttribute(info, 4), new BufferAttribute(extra, 1)];
  const [fromNext, toNext] = [new BufferAttribute(new Float32Array(corners * 3), 3), new BufferAttribute(new Float32Array(corners * 3), 3)];
  geometry.setAttribute('position', fromAt);
  geometry.setAttribute('to', toAt);
  geometry.setAttribute('ahead', fromNext);
  geometry.setAttribute('toAhead', toNext);
  geometry.setAttribute('info', infoAt);
  geometry.setAttribute('extra', extraAt);
  const index: number[] = [];
  for (let i = 0; i < most; i++) {
    for (let k = 0; k < KNOTS - 1; k++) {
      const a = (i * KNOTS + k) * 2;
      index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  geometry.setIndex(index);

  const shared = {
    uMix: { value: 1 }, uGrow: { value: 1 }, uPick: { value: -1 }, uStout: { value: stout }, uFade: { value: 0 }, uPixels: { value: new Vector2(1, 1) }, uDots: { value: 1 }, uHalf: { value: new Vector2(40, 30) },
    uBlue: { value: new Color(COBALT) }, uDark: { value: new Color(THREAD) },
  };
  const material = (shadow: boolean) =>
    new ShaderMaterial({
      uniforms: { ...shared, uShadow: { value: shadow ? 1 : 0 } },
      transparent: true, depthWrite: !shadow, side: DoubleSide, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      polygonOffset: true, polygonOffsetFactor: shadow ? -3 : -6, polygonOffsetUnits: shadow ? -3 : -6,
    });
  const shade = new Mesh(geometry, material(true));
  const thread = new Mesh(geometry, material(false));
  shade.renderOrder = 2;
  thread.renderOrder = 3;

  const heads = new InstancedMesh(new SphereGeometry(0.3, 16, 12), new MeshPhysicalMaterial({ roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08 }), most);
  const stems = new InstancedMesh(new CylinderGeometry(0.05, 0.05, 1, 6).translate(0, 0.5, 0), new MeshStandardMaterial({ color: 0xcfd6db, metalness: 0.9, roughness: 0.3 }), most);
  heads.instanceColor = new InstancedBufferAttribute(new Float32Array(most * 3), 3);
  heads.castShadow = true;
  for (const mesh of [shade, thread, heads, stems]) {
    mesh.frustumCulled = false;
    mesh.visible = false;
    parent.add(mesh);
  }

  let block: Block;
  let heights: Heights;
  let pieces = 0;
  let count = 0;
  let wanted = 0;
  /** Somebody else is moving the slide along. */
  let led = false;
  /** Where each thread ends, now and before it slid over. */
  type End = { x: number; y: number; h: number; saved: boolean; on: boolean };
  let ends: End[] = [];
  let were: End[] = [];
  const spot = new Object3D();
  const colour = new Color();

  /** Lay every drive out as evenly spaced knots. */
  function lay(drives: readonly Drive[]): void {
    count = Math.min(most, drives.length);
    ends = [];
    const line = new Float32Array(KNOTS * 3);
    for (let i = 0; i < count; i++) {
      const { data, frames, saved } = drives[i];
      const last = (frames - 1) * STRIDE;
      let total = 0;
      for (let f = 1; f < frames; f++) total += Math.hypot(data[f * STRIDE] - data[(f - 1) * STRIDE], data[f * STRIDE + 1] - data[(f - 1) * STRIDE + 1]);
      let [f, gone, gap] = [1, 0, 0];
      const reach = () => (f < frames ? Math.hypot(data[f * STRIDE] - data[(f - 1) * STRIDE], data[f * STRIDE + 1] - data[(f - 1) * STRIDE + 1]) : 0);
      gap = reach();
      for (let k = 0; k < KNOTS; k++) {
        const at = (total * k) / (KNOTS - 1);
        while (f < frames - 1 && gone + gap < at) {
          gone += gap;
          f++;
          gap = reach();
        }
        const t = gap > 1e-6 ? Math.min(1, (at - gone) / gap) : 0;
        const read = (j: number) => (frames > 1 ? data[(f - 1) * STRIDE + j] + (data[f * STRIDE + j] - data[(f - 1) * STRIDE + j]) * t : data[j]);
        const [x, y] = [read(F.x), read(F.y)];
        line[k * 3] = x;
        line[k * 3 + 1] = heights.on(x, y, read(F.n)) + 0.16;
        line[k * 3 + 2] = -y;
        const lies = onPieces(block, pieces, read(F.s), read(F.n)) ? 1 : 0;
        extra.fill(lies, (i * KNOTS + k) * 2, (i * KNOTS + k) * 2 + 2);
      }
      for (let k = 0; k < KNOTS; k++) {
        const ahead = Math.min(k, KNOTS - 2);
        for (let e = 0; e < 2; e++) {
          const v = (i * KNOTS + k) * 2 + e;
          for (let j = 0; j < 3; j++) {
            to[v * 3 + j] = line[k * 3 + j];
            toNext.array[v * 3 + j] = line[(ahead + 1) * 3 + j] - line[ahead * 3 + j];
          }
          info[v * 4] = e * 2 - 1;
          info[v * 4 + 1] = k / (KNOTS - 1);
          info[v * 4 + 2] = saved ? 1 : 0;
          info[v * 4 + 3] = i;
        }
      }
      const [x, y, n] = [data[last + F.x], data[last + F.y], data[last + F.n]];
      const lies = onBlock(block, x, y, 0.8) || onPieces(block, pieces, data[last + F.s], n, 0.8);
      const free = ends.every((end) => !end.on || Math.hypot(end.x - x, end.y - y) > APART * block.scale);
      ends.push({ x, y, h: heights.on(x, y, n), saved, on: lies && free });
    }
    geometry.setDrawRange(0, count * (KNOTS - 1) * 6);
  }

  function plant(): void {
    const up = Math.min(1, Math.max(0, (shared.uGrow.value - 0.75) * 4)) * shared.uFade.value;
    const followed = ends[shared.uPick.value];
    for (let i = 0; i < count; i++) {
      const { saved, on } = ends[i];
      const old = were[i] ?? ends[i];
      const part = shared.uMix.value;
      const now = (key: 'x' | 'y' | 'h') => old[key] + (ends[i][key] - old[key]) * part;
      const [x, y, h] = [now('x'), now('y'), now('h')];
      const { scale } = block;
      const clear = !followed || Math.hypot(followed.x - x, followed.y - y) > CLEAR * scale;
      const tall = scale * (0.9 + ((i * 0.618) % 1) * 1.3) * up;
      const size = clear ? up * scale * ((old.on ? 1 - part : 0) + (on ? part : 0)) : 0;
      spot.position.set(x, h, -y);
      spot.scale.set(Math.max(1e-4, size), Math.max(1e-4, tall), Math.max(1e-4, size));
      spot.updateMatrix();
      stems.setMatrixAt(i, spot.matrix);
      spot.position.y = h + tall;
      spot.scale.setScalar(Math.max(1e-4, size));
      spot.updateMatrix();
      heads.setMatrixAt(i, spot.matrix);
      heads.setColorAt(i, colour.set(saved ? COBALT : THREAD));
    }
    for (const mesh of [heads, stems]) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
  }

  return {
    get shown() {
      return wanted > 0;
    },
    setBlock(next, land) {
      block = next;
      heights = land;
      shared.uHalf.value.set(next.width / 2, next.depth / 2);
    },
    setPieces: (next) => void (pieces = next),
    show(drives, grow) {
      led = false;
      const before = shared.uMix.value;
      const fresh = grow || shared.uFade.value === 0 || count !== Math.min(most, drives.length);
      if (!fresh) {
        // Start from where they are on screen right now.
        for (let i = 0; i < count * KNOTS * 6; i++) {
          from[i] += (to[i] - from[i]) * before;
          fromNext.array[i] += (toNext.array[i] - fromNext.array[i]) * before;
        }
      }
      const left = ends;
      lay(drives);
      were = fresh ? ends : left;
      if (fresh) {
        from.set(to);
        fromNext.array.set(toNext.array);
      }
      for (const at of [fromAt, toAt, fromNext, toNext, infoAt, extraAt]) at.needsUpdate = true;
      shared.uMix.value = fresh ? 1 : 0;
      if (grow) shared.uGrow.value = 0;
      shared.uPick.value = -1;
      wanted = 1;
      if (grow) shared.uFade.value = 1;
    },
    slide(part) {
      led = part < 1;
      shared.uMix.value = part;
      plant();
    },
    hide() {
      wanted = 0;
    },
    pick(i) {
      shared.uPick.value = i;
    },
    resize(width, height, dots) {
      shared.uPixels.value.set(width, height);
      shared.uDots.value = dots;
    },
    step(seconds) {
      const { uMix, uGrow, uFade } = shared;
      const moving = led || uMix.value < 1 || uGrow.value < 1 || uFade.value !== wanted;
      if (!led) uMix.value = Math.min(1, uMix.value + seconds / 0.11);
      uGrow.value = Math.min(1, uGrow.value + seconds / 1.1);
      uFade.value = wanted > uFade.value ? Math.min(1, uFade.value + seconds / 0.15) : Math.max(wanted, uFade.value - seconds / 0.3);
      for (const mesh of [shade, thread, heads, stems]) mesh.visible = uFade.value > 0;
      if (moving) plant();
      return moving;
    },
  };
}

const VERTEX = /* glsl */ `
attribute vec3 to, ahead, toAhead;
attribute vec4 info;
attribute float extra;
uniform float uMix, uPick, uShadow, uDots, uStout;
uniform vec2 uPixels;
varying vec4 vInfo;
varying vec2 vSpot;
varying float vPicked, vExtra;
void main() {
  vInfo = info;
  vExtra = extra;
  vPicked = step(abs(uPick - info.w), 0.5);
  vec3 at = mix(position, to, uMix);
  vec3 way = normalize(mix(ahead, toAhead, uMix) + vec3(1e-5, 0.0, 0.0));
  if (uShadow > 0.5) at += vec3(0.28, -0.12, 0.24); else at.y += vPicked * 0.12 + info.z * 0.06 + info.w * 0.0006;
  vSpot = at.xz;
  vec4 here = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
  // A thread keeps its width in metres up close, and never gets thinner than about a pixel and a half far away.
  float stout = uStout * (1.0 + info.z * 0.35) * (1.0 + vPicked * 1.0);
  float metres = 0.06 * stout;
  float least = 0.62 * stout * uDots * here.w * 2.0 / (uPixels.y * projectionMatrix[1][1]);
  vec3 side = normalize(vec3(-way.z, 0.0, way.x));
  at += side * info.x * max(metres, least) * (1.0 + uShadow * 0.35);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float uGrow, uFade, uPick, uShadow;
uniform vec2 uHalf;
uniform vec3 uBlue, uDark;
varying vec4 vInfo;
varying vec2 vSpot;
varying float vPicked, vExtra;
void main() {
  float grown = 1.0 - pow(1.0 - uGrow, 3.0);
  if (vInfo.y > grown + 0.001 || (vExtra < 0.5 && (abs(vSpot.x) > uHalf.x || abs(vSpot.y) > uHalf.y))) discard;
  float quiet = uPick < -0.5 || vPicked > 0.5 ? 1.0 : 0.62;
  if (uShadow > 0.5) {
    gl_FragColor = vec4(0.10, 0.22, 0.36, 0.20 * uFade * (1.0 - abs(vInfo.x) * 0.6));
  } else {
    float round_ = sqrt(max(0.0, 1.0 - vInfo.x * vInfo.x * 0.85));
    float twist = 0.9 + 0.1 * sin(vInfo.y * 2600.0 + vInfo.x * 1.6);
    gl_FragColor = vec4(mix(uDark, uBlue, vInfo.z) * (0.62 + 0.5 * round_) * twist, uFade * quiet);
  }
  gl_FragColor = linearToOutputTexel(gl_FragColor);
}`;
