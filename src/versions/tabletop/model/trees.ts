/**
 * Bottle-brush trees, the kind that come with a train set: wire in the middle, dyed bristles cut to a
 * cone, tips dipped in white, and a slice of birch to stand on.
 */
import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, InstancedMesh, MeshStandardMaterial, Object3D, type IUniform, type Group,
} from 'three';
import { BIRCH, SNOW, SPRUCE } from '../palette';
import type { Heights } from './heights';
import { YARD } from './cabin';
import { onBlock, spotAt, type Block } from './place';

const MOST = 84;
const BRISTLES = 1500;

/** The same numbers every time, so the same trees. */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One tree, one metre tall, about 0.42 wide. */
function brush(): BufferGeometry {
  const roll = dice(5);
  const at = new Float32Array(BRISTLES * 9);
  const normals = new Float32Array(BRISTLES * 9);
  const colours = new Float32Array(BRISTLES * 9);
  const deep = new Color(SPRUCE).multiplyScalar(0.5);
  const mid = new Color(SPRUCE).multiplyScalar(1.7);
  const white = new Color(SNOW);
  for (let i = 0; i < BRISTLES; i++) {
    const t = ((i + roll()) / BRISTLES) ** 1.35;
    const high = 0.1 + 0.88 * t;
    const reach = (0.215 * (1 - t) ** 0.85 + 0.012) * (0.86 + 0.2 * roll());
    const turn = i * 2.39996 + roll() * 0.4;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const tipHigh = high + reach * (0.12 + 0.2 * (roll() - 0.5)) - 0.02 * (1 - t);
    const half = 0.0062 + 0.003 * (1 - t);
    const points = [-s * half, high, c * half, s * half, high, -c * half, c * reach, tipHigh, s * reach];
    at.set(points, i * 9);
    const frost = 0.15 + 0.6 * roll() ** 2;
    for (let k = 0; k < 3; k++) {
      // Lit as if the tree were one soft cone. Single bristles would glitter.
      normals.set([c * 0.75, 0.66, s * 0.75], i * 9 + k * 3);
      const colour = (k < 2 ? deep : mid.clone().lerp(white, frost)).toArray();
      colours.set(colour, i * 9 + k * 3);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(at, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  return geometry;
}

export interface Trees {
  /** Put them on a block. They keep well clear of the road, of where the car could end up, and of the cabin. */
  setBlock(block: Block, heights: Heights, cabin: { x: number; y: number } | null): void;
  /** How settled each extra piece is. The trees on it pop up as it lands. */
  raise(landed: (piece: number) => number, shift: (piece: number) => { x: number; y: number }): void;
  setMelt(melt: number): void;
}

export function makeTrees(parent: Group): Trees {
  const melt: IUniform<number> = { value: 0 };
  const needles = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.9 });
  needles.onBeforeCompile = (shader) => {
    shader.uniforms.uMelt = melt;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uMelt;')
      // Without snow the tips are plain green.
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb, vec3(0.16, 0.36, 0.2)), uMelt);')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  const trees = new InstancedMesh(brush(), needles, MOST);
  const stands = new InstancedMesh(new CylinderGeometry(0.085, 0.085, 0.05, 20).translate(0, 0.015, 0), new MeshStandardMaterial({ color: BIRCH, roughness: 0.8 }), MOST);
  for (const mesh of [trees, stands]) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
  }
  const spot = new Object3D();
  /** The ones on the extra pieces come last. */
  const beside: { x: number; y: number; height: number; size: number; piece: number }[] = [];
  let first = 0;
  let up: (piece: number) => number = () => 0;
  let aside: (piece: number) => { x: number; y: number } = () => ({ x: 0, y: 0 });

  function plant(index: number, x: number, y: number, height: number, size: number, turn: number): void {
    spot.position.set(x, height - 0.05, -y);
    spot.rotation.set(0, turn * 6.28, 0);
    spot.scale.setScalar(Math.max(1e-4, size));
    spot.updateMatrix();
    trees.setMatrixAt(index, spot.matrix);
    stands.setMatrixAt(index, spot.matrix);
  }

  function raise(): void {
    beside.forEach(({ x, y, height, size, piece }, i) => {
      const { x: dx, y: dy } = aside(piece);
      plant(first + i, x + dx, y + dy, height, size * up(piece), i * 0.37);
    });
    for (const mesh of [trees, stands]) {
      mesh.count = first + beside.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    setBlock(block, heights, cabin) {
      const roll = dice(11);
      const placed: { x: number; y: number; size: number }[] = [];
      for (let tries = 0; tries < 900 * block.scale ** 2 && placed.length < MOST - block.most * 2; tries++) {
        const [x, y] = [(roll() - 0.5) * block.width, (roll() - 0.5) * block.depth];
        const [size, lean] = [5.5 + 6.5 * roll() ** 1.5, roll()];
        // They grow in little groups, with open snow between.
        const [a, b] = block.shape === 'tall' ? [y * 0.9 - 6, x + 8] : [x, y];
        const group = Math.sin(a * 0.11 + 0.6) + Math.cos(b * 0.16 - 0.9) + Math.sin((a + b) * 0.07);
        if (group < 0.1 + lean * 0.9 || !onBlock(block, x, y, 2.6)) continue;
        // Their shade stays on the snow, clear of the knob and the glass in front.
        if (y - size * 0.66 < 0.5 - block.depth / 2) continue;
        if (cabin && Math.hypot(cabin.x - x, cabin.y - y) < YARD * block.scale ** 0.6) continue;
        if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < (p.size + size) * 0.23)) continue;
        const past = heights.past(x, y);
        // Grow up from nothing as the road moves away, so bending it never makes a tree jump.
        const room = Math.min(1, Math.max(0, (past - 9) / 5));
        placed.push({ x, y, size });
        const grown = size * (1 - (1 - room) ** 2);
        const full = grown < 0.6 ? 0 : grown;
        plant(placed.length - 1, x, y, heights.at(x, y), full, lean);
      }
      first = placed.length;

      // One or two small ones on each extra piece, on the side away from you.
      beside.length = 0;
      const far = block.shape === 'tall' || block.road.curve.left ? 1 : 0;
      for (let piece = 0; piece < block.most; piece++) {
        for (let k = 0; k < 2; k++) {
          const s = block.entry - (piece + 0.2 + 0.36 * k + 0.2 * roll()) * block.piece;
          const n = far ? block.reach[1] - 1.8 - roll() : block.reach[0] + 1.8 + roll();
          const { x, y } = spotAt(block, s, n);
          if (roll() < 0.75) beside.push({ x, y, height: heights.on(x, y, n), size: 3 + 2.4 * roll(), piece });
        }
      }
      raise();
    },
    raise(landed, shift) {
      up = landed;
      aside = shift;
      raise();
    },
    setMelt(next) {
      melt.value = next;
    },
  };
}
