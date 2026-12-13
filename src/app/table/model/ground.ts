/** The block itself: packed snow with a road pressed into it, and four cut sides that show what's underneath. */
import { BufferAttribute, BufferGeometry, Group, Mesh, type IUniform } from 'three';
import type { Block } from './place';
import { sideMaterial, topMaterial } from './surface';

const CELL = 0.5;

export interface Ground {
  object: Group;
  setBlock(block: Block): void;
}

export function makeGround(own: Record<string, IUniform>): Ground {
  const object = new Group();
  const top = new Mesh(new BufferGeometry(), topMaterial(own, false));
  const side = new Mesh(new BufferGeometry(), sideMaterial(own, false));
  for (const mesh of [top, side]) {
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    object.add(mesh);
  }

  let size = '';
  return {
    object,
    setBlock({ width, depth, scale }) {
      if (size === `${width} ${depth}`) return;
      size = `${width} ${depth}`;
      top.geometry.dispose();
      side.geometry.dispose();
      top.geometry = sheet(width, depth, CELL * Math.sqrt(scale));
      side.geometry = skirt(width, depth);
    },
  };
}

function sheet(width: number, depth: number, cell: number): BufferGeometry {
  const [nx, ny] = [Math.round(width / cell), Math.round(depth / cell)];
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

/** The four cut sides. Height runs from 0 at the bottom to 1 at the snow. */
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
