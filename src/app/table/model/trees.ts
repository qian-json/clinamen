/**
 * Toy trees, the kind that come with a train set: wire in the middle, dyed bristles, and a slice of birch to stand
 * on. Pines are cut to a cone, leafy ones to a ball that drops its leaves in the snow and ice. They stand on the land at several sizes, one for each zoom, and
 * grow or shrink away as the land moves under them, so the block is never bare and never crowded.
 */
import type { Work } from '../../../core/world/pieces';
import {
  BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, MeshDepthMaterial, MeshStandardMaterial, Object3D, type Group, type IUniform,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Climate } from '../../../core/world/climate';
import { BIRCH, dry, five } from '../paint';
import { beside, type Cut } from './cut';
import { grow, sizeAt, type Growing } from './grow';
import { groundHeight } from './land';
import { dice } from './random';
import { SEASON_GLSL, type Season } from './season';
import { pastEdge, roomMade, viewFor, type Block, type View } from './view';

/** Trees made for each zoom, how many zooms there are, and how much farther out each next one is. */
const EACH = 62;
const ZOOMS = 5;
const STEP = 2;
const BRISTLES = 1150;
const LEAVES = 620;
/** How high the middle of a leafy tree's ball is. */
const CROWN = 0.66;

interface Tree extends Growing {
  /** Real metres, and how far it is from the road. */
  x: number;
  y: number;
  n: number;
  out: { x: number; y: number };
  size: number;
  /** The zoom it was made for, and how late it makes way for the next size, so they don't all go at once. */
  zoom: number;
  late: number;
  leafy: boolean;
}

/** `bare` says when a part is there: 0 always, 1 while there are leaves, 2 once they're gone. */
const LEAVES_GLSL = `attribute float bare;\n${SEASON_GLSL}`;
const LEAVES_FALL = /* glsl */ `
  vec2 stands = vec2(instanceMatrix[3].x, -instanceMatrix[3].z);
  float winter = smoothstep(0.25, 0.75, snowyAt(stands));
  if (bare > 0.5) transformed = mix(vec3(0.0, bare > 1.5 ? 0.3 : 0.6, 0.0), transformed, bare > 1.5 ? winter : 1.0 - winter);`;

export interface Trees {
  /** `woods` is how much of the land here is woods, 0 to 1. `taken` says where something else stands. */
  /** A few at a time. The trees that were there stay until the new ones are all planted. */
  plant(block: Block, cut: Cut, woods: number, climate: Climate, taken: (x: number, y: number) => boolean): Work;
  /** None at all, until the next ones are planted. */
  clear(): void;
  /** Stand them where the land has them now. */
  place(view: View, season: Season): void;
  /** True while some are growing or going. */
  step(seconds: number): boolean;
  dispose(): void;
}

export function makeTrees(parent: Group, season: Season): Trees {
  const needles = new MeshStandardMaterial({ side: DoubleSide, roughness: 0.9 });
  const colours = { trees: five('trees'), treesDark: five('treesDark') };
  const own: Record<string, IUniform> = { ...season.uniforms, uTrees: colours.trees, uTreesDark: colours.treesDark };
  needles.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 tip; attribute float shade;\nvarying vec4 vTree; varying float vBare;\n${LEAVES_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${LEAVES_FALL}\nvBare = bare > 1.5 ? 1.0 : 0.0;\nvTree = vec4(tip, shade, changeAt(stands, 0.0));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uTrees[5], uTreesDark[5]; varying vec4 vTree; varying float vBare;\n${SEASON_GLSL}
        vec3 treeOf(int i) {
          // Bark below, and snow lying along the top of every branch.
          if (vBare > 0.5) return mix(vec3(0.17, 0.135, 0.12), vec3(0.88, 0.92, 0.97), vTree.x);
          vec3 own = mix(uTreesDark[i] * 0.55, uTrees[i] * 1.12, vTree.x) * (0.82 + 0.36 * vTree.z);
          return i > 2 ? mix(own, vec3(0.90, 0.94, 0.98), vTree.x * vTree.y * 0.8) : own;
        }`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(treeOf(int(uChange.x + 0.5)), treeOf(int(uChange.y + 0.5)), vTree.w);')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  // Shade falls from the branches in winter, not from leaves that aren't there.
  const shadow = new MeshDepthMaterial({ side: DoubleSide });
  shadow.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${LEAVES_GLSL}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${LEAVES_FALL}`);
  };
  const birch = new MeshStandardMaterial({ color: BIRCH, roughness: 0.8 });
  const most = EACH * ZOOMS;
  const stand = new CylinderGeometry(0.085, 0.085, 0.05, 16).translate(0, 0.015, 0);
  const kinds = [cone(), ball()].map((shape) => {
    shape.setAttribute('shade', new InstancedBufferAttribute(new Float32Array(most).map((_, i) => dice(i + 3)()), 1));
    return new InstancedMesh(shape, needles, most);
  });
  kinds[1].customDepthMaterial = shadow;
  const stands = new InstancedMesh(stand, birch, most);
  for (const mesh of [...kinds, stands]) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    parent.add(mesh);
  }

  let trees: Tree[] = [];
  let block: Block;
  let other = 1;
  const spot = new Object3D();

  return {
    clear: () => void (trees = []),
    *plant(next, cut, woods, climate, taken) {
      const grown: Tree[] = [], side = cut.other;
      const roll = dice(11);
      const closest = viewFor(next, cut, 0);
      for (let level = 0, back = 0; level < ZOOMS; level++) {
        const zoom = closest.zoom / STEP ** level;
        while (viewFor(next, cut, back).zoom > zoom * 1.001 && back < 2400) back += 4;
        const view = { ...viewFor(next, cut, back), zoom };
        let made = 0;
        for (let tries = 0; tries < 1500 && made < EACH * Math.min(1, climate.trees * (0.62 + 0.38 * Math.min(1, woods * 2))); tries++) {
          if (tries % 60 === 59) yield;
          const [bx, by] = [(roll() - 0.5) * next.width, (roll() - 0.5) * next.depth];
          const [size, lean] = [4.6 + 5.4 * roll() ** 1.5, roll()];
          // They grow in little groups, with open land between. Where the map has woods, the groups run together.
          const group = Math.sin(bx * 0.11 + 0.6 + level * 2) + Math.cos(by * 0.16 - 0.9 + level) + Math.sin((bx + by) * 0.07);
          if (group < 0.35 + lean * 0.9 - woods * 1.6) continue;
          const [x, y] = [(bx - view.x) / zoom, (by - view.y) / zoom];
          const { n, out } = beside(cut, x, y);
          const past = pastEdge(view, n, side);
          // Clear of the road, and low and well back in front of it, so they never hide it.
          const front = next.shape !== 'tall' && out.y < -0.4;
          if (past < (front ? size * 1.3 : 3.5 + size * 0.5) || (front && size > 6.2) || taken(x, y)) continue;
          const close = (t: Tree) => ((t.x - x) ** 2 + (t.y - y) ** 2) * zoom ** 2 < ((t.size * (t.zoom === zoom ? 1 : 0.8) + size) * 0.25) ** 2;
          if (grown.some(close)) continue;
          grown.push({ x, y, n, out, size, zoom, late: 0.85 + 0.3 * roll(), up: 0, wanted: false, leafy: 0.5 + 0.3 * Math.sin(bx * 0.06 - 1) * Math.cos(by * 0.08 + level) + 0.4 * (roll() - 0.5) >= climate.pines });
          made++;
        }
      }
      for (const key of ['trees', 'treesDark'] as const) dry(colours[key], key, climate.dry);
      [block, other, trees] = [next, cut.other, grown];
    },
    place(view, now) {
      const counts = [0, 0];
      let all = 0;
      const [halfWide, halfDeep] = [block.width / 2, block.depth / 2];
      trees.forEach((tree, i) => {
        const { x, y, n, out, size, zoom, late, leafy } = tree;
        const near = view.zoom / zoom;
        const room = roomMade(view, n, other);
        const [bx, by] = [x * view.zoom + view.x + out.x * room, y * view.zoom + view.y + out.y * room];
        const edge = Math.min(halfWide - Math.abs(bx), halfDeep - Math.abs(by));
        const past = pastEdge(view, n, other);
        // It stands while the land is about the size it was made for, and there's room around it.
        tree.wanted = near * late > 0.71 && near * late <= 0.71 * STEP && edge > 2.2 && past > 2.5 + size * 0.3;
        if (!tree.up || edge < 0.6) return;
        const full = size * Math.sqrt(near) * sizeAt(tree.up);
        spot.position.set(bx, groundHeight(view, x, y, past, now.snowy(bx, by) > 0.5) - 0.05, -by);
        spot.rotation.y = i * 2.4;
        spot.scale.setScalar(leafy ? full * 0.78 : full);
        spot.updateMatrix();
        const kind = leafy ? 1 : 0;
        kinds[kind].setMatrixAt(counts[kind]++, spot.matrix);
        stands.setMatrixAt(all++, spot.matrix);
      });
      kinds.forEach((mesh, k) => (mesh.count = counts[k]));
      stands.count = all;
      for (const mesh of [...kinds, stands]) mesh.instanceMatrix.needsUpdate = true;
    },
    step: (seconds) => grow(trees, seconds),
    dispose() {
      for (const mesh of [...kinds, stands]) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      needles.dispose();
      shadow.dispose();
      birch.dispose();
    },
  };
}

/** Thin triangles, each from the wire out to a tip. `tip` says how far out a corner is and how much snow it catches. */
function bristles(count: number, each: (i: number, roll: () => number) => { from: number[]; to: number[]; half: number; normal: number[]; frost: number }): BufferGeometry {
  const roll = dice(5);
  const at = new Float32Array(count * 9);
  const normals = new Float32Array(count * 9);
  const tip = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const { from, to, half, normal, frost } = each(i, roll);
    const flat = Math.hypot(to[0] - from[0], to[2] - from[2]) || 1;
    const [sx, sz] = [(-(to[2] - from[2]) / flat) * half, ((to[0] - from[0]) / flat) * half];
    at.set([from[0] + sx, from[1], from[2] + sz, from[0] - sx, from[1], from[2] - sz, ...to], i * 9);
    for (let k = 0; k < 3; k++) normals.set(normal, i * 9 + k * 3);
    tip.set([0, 0, 0, 0, 1, frost], i * 6);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(at, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('tip', new BufferAttribute(tip, 2));
  return there(geometry, 0);
}

/** Marks when a shape is part of the tree. */
function there(geometry: BufferGeometry, bare: number): BufferGeometry {
  geometry.setAttribute('bare', new BufferAttribute(new Float32Array(geometry.getAttribute('position').count).fill(bare), 1));
  return geometry;
}

/** A pine, one unit tall and about 0.42 wide. Lit as one soft cone, because single bristles would glitter. */
const cone = (): BufferGeometry => bristles(BRISTLES, (i, roll) => {
  const t = ((i + roll()) / BRISTLES) ** 1.35;
  const high = 0.1 + 0.88 * t;
  const reach = (0.215 * (1 - t) ** 0.85 + 0.012) * (0.86 + 0.2 * roll());
  const turn = i * 2.39996 + roll() * 0.4;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return {
    from: [0, high, 0], to: [c * reach, high + reach * (0.02 + 0.2 * roll()) - 0.02 * (1 - t), s * reach],
    half: 0.0072 + 0.0035 * (1 - t), normal: [c * 0.75, 0.66, s * 0.75], frost: 0.3 + 0.7 * roll(),
  };
});

/** A leafy one: a trunk and a lumpy ball of foam with short bristles all over it. */
const ball = (): BufferGeometry => {
  const lump = (x: number, y: number, z: number) => 0.27 * (1 + 0.13 * Math.sin(x * 4 + y * 5 + 1) + 0.1 * Math.cos(x * 7 - z * 5) + 0.07 * Math.sin(z * 9 + y * 4));
  const foam = new IcosahedronGeometry(1, 3);
  const [at, way] = [foam.getAttribute('position'), foam.getAttribute('normal')];
  const tip = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const far = lump(x, y, z);
    at.setXYZ(i, x * far, y * far * 1.08 + CROWN, z * far);
    way.setXYZ(i, x * 0.85, y * 0.75 + 0.42, z * 0.85);
    tip.set([0.28 + 0.4 * Math.max(0, y) + 0.12 * Math.sin(x * 17 + z * 23 + y * 11), Math.max(0, y)], i * 2);
  }
  foam.deleteAttribute('uv');
  foam.setAttribute('tip', new BufferAttribute(tip, 2));
  const hair = bristles(LEAVES, (i, roll) => {
    const up = 1 - (2 * (i + 0.5)) / LEAVES;
    const turn = i * 2.39996;
    const flat = Math.sqrt(1 - up * up);
    const out = [Math.cos(turn) * flat, up, Math.sin(turn) * flat];
    const far = lump(out[0], out[1], out[2]);
    const reach = (k: number) => [out[0] * far * k, out[1] * far * k * 1.08 + CROWN, out[2] * far * k];
    return { from: reach(0.92), to: reach(1.1 + 0.12 * roll()), half: 0.017, normal: [out[0] * 0.85, out[1] * 0.75 + 0.42, out[2] * 0.85], frost: Math.max(0, up) * (0.6 + 0.4 * roll()) };
  });
  return mergeGeometries([there(foam, 1), there(hair, 1), branches()]);
};

/** The wood of a leafy tree: a trunk that's always there, and boughs that fork twice for when the leaves are gone. */
function branches(): BufferGeometry {
  const roll = dice(9);
  const [at, normals, tip, bare]: number[][] = [[], [], [], []];
  type V = [number, number, number];
  const add = (a: V, b: V, k: number): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  /** One length of wood with three sides, thinner at its far end. */
  const limb = (from: V, to: V, thick: number, thin: number, when: number, snow: number) => {
    const turn = Math.atan2(to[2] - from[2], to[0] - from[0]);
    const lie = Math.hypot(to[0] - from[0], to[2] - from[2]) / (Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]) || 1);
    const side = [0, 1, 2].map((k): V => {
      const angle = Math.PI / 2 + (k * 2 * Math.PI) / 3;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      return [-Math.sin(turn) * c - Math.cos(turn) * s * (1 - lie), s * lie, Math.cos(turn) * c - Math.sin(turn) * s * (1 - lie)];
    });
    for (let k = 0; k < 3; k++) {
      const [p, q] = [side[k], side[(k + 1) % 3]];
      for (const [spot, out, r] of [[from, p, thick], [to, p, thin], [from, q, thick], [from, q, thick], [to, p, thin], [to, q, thin]] as const) {
        at.push(...add(spot, out, r));
        normals.push(out[0] * 0.8, 0.35 + 0.6 * out[1], out[2] * 0.8);
        tip.push(Math.max(0, out[1]) * lie * snow, 0);
        bare.push(when);
      }
    }
  };
  const grow = (from: V, way: V, long: number, thick: number, deep: number) => {
    const to = add(from, way, long);
    limb(from, to, thick, thick * 0.62, 2, 1.25);
    if (!deep) return;
    const forks = deep > 1 ? 4 : 3;
    for (let i = 0; i < forks; i++) {
      const turn = roll() * 6.283;
      const next: V = [way[0] + Math.cos(turn) * 0.72, way[1] * 0.75 + 0.22 + roll() * 0.25, way[2] + Math.sin(turn) * 0.72];
      const size = Math.hypot(...next);
      grow(add(from, way, long * (0.5 + (0.5 * (i + 1)) / forks)), [next[0] / size, next[1] / size, next[2] / size], long * (0.56 + roll() * 0.2), thick * 0.58, deep - 1);
    }
  };
  limb([0, 0, 0], [0, 0.44, 0], 0.026, 0.02, 0, 0);
  for (let i = 0; i < 6; i++) {
    const turn = i * 2.4 + roll() * 0.5;
    const out = 0.85 - i * 0.12;
    const size = Math.hypot(out, 0.75);
    grow([0, 0.3 + i * 0.035, 0], [(Math.cos(turn) * out) / size, 0.75 / size, (Math.sin(turn) * out) / size], 0.25 + roll() * 0.05, 0.016, 2);
  }
  const geometry = new BufferGeometry();
  for (const [name, list, size] of [['position', at, 3], ['normal', normals, 3], ['tip', tip, 2], ['bare', bare, 1]] as const) geometry.setAttribute(name, new BufferAttribute(new Float32Array(list), size));
  return geometry;
}
