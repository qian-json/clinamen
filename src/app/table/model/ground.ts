/** The block itself: land with a road pressed into it, and four cut sides that show what's underneath. */
import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three';
import type { Surface } from './surface';
import type { Block } from './view';

const CELL = 0.5;

export interface Ground {
  object: Group;
  setBlock(block: Block): void;
  dispose(): void;
}

export function makeGround({ top: cover, side: cut }: Surface): Ground {
  const object = new Group();
  const [top, side] = [new Mesh(new BufferGeometry(), cover), new Mesh(new BufferGeometry(), cut)];
  for (const mesh of [top, side]) {
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    object.add(mesh);
  }
  const clear = () => [top, side].forEach(({ geometry }) => geometry.dispose());

  let shown = '';
  return {
    object,
    setBlock({ shape, width, depth }) {
      if (shape === shown) return;
      shown = shape;
      clear();
      top.geometry = sheet(width, depth);
      side.geometry = skirt(width, depth);
    },
    dispose() {
      clear();
      cover.dispose();
      cut.dispose();
    },
  };
}

function sheet(width: number, depth: number): BufferGeometry {
  const [nx, ny] = [Math.round(width / CELL), Math.round(depth / CELL)];
  const at = new Float32Array((nx + 1) * (ny + 1) * 3);
  const index: number[] = [];
  for (let j = 0, k = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++, k++) {
      at[k * 3] = (i / nx - 0.5) * width;
      at[k * 3 + 2] = (j / ny - 0.5) * depth;
      if (i < nx && j < ny) index.push(k, k + nx + 1, k + 1, k + 1, k + nx + 1, k + nx + 2);
    }
  }
  return finish(at, new Float32Array(at.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), index);
}

/** The four cut sides. Height runs from 0 at the bottom to 1 at the top. */
function skirt(width: number, depth: number): BufferGeometry {
  const at: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  const walls = [
    { from: [-1, 1], to: [1, 1], out: [0, 1], long: width },
    { from: [1, 1], to: [1, -1], out: [1, 0], long: depth },
    { from: [1, -1], to: [-1, -1], out: [0, -1], long: width },
    { from: [-1, -1], to: [-1, 1], out: [-1, 0], long: depth },
  ];
  for (const { from, to, out, long } of walls) {
    const steps = Math.round(long / CELL);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = ((from[0] + (to[0] - from[0]) * t) * width) / 2;
      const z = ((from[1] + (to[1] - from[1]) * t) * depth) / 2;
      at.push(x, 0, z, x, 1, z);
      normals.push(out[0], 0, out[1], out[0], 0, out[1]);
      const k = at.length / 3;
      if (i) index.push(k - 4, k - 2, k - 3, k - 3, k - 2, k - 1);
    }
  }
  return finish(new Float32Array(at), new Float32Array(normals), index);
}

function finish(at: Float32Array, normals: Float32Array, index: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(at, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setIndex(index);
  return geometry;
}
