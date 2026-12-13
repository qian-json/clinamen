import { InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type ShaderMaterial } from 'three';
import type { Land } from './land';
import { dice, type Line } from './line';
import { Faces } from './solid';

/** One conifer, 1 m tall: tiers of pointed skirts that hang over each other, with snow lying on the upper part of each. */
function conifer(seed: number, tiers: number, girth: number): BufferGeometry {
  const roll = dice(seed), faces = new Faces(), points = 7;
  faces.box(0, 0, 0, 0.035, 0.16, 0.035, 'treeShade', 'treeShade');
  for (let t = 0; t < tiers; t++) {
    const low = 0.1 + (t / tiers) * 0.8, high = t === tiers - 1 ? 1 : low + 1.75 / tiers * 0.8;
    const wide = girth * (1 - (t / tiers) * 0.86), spin = roll() * 6.3;
    const top = new Vector3(0, high, 0);
    const rim = Array.from({ length: points * 2 }, (_, i) => {
      const out = wide * (i % 2 ? 0.66 : 1) * (0.88 + roll() * 0.24), a = spin + (i / (points * 2)) * Math.PI * 2;
      return new Vector3(Math.cos(a) * out, low + (i % 2 ? 0.035 : -0.012 - roll() * 0.02), Math.sin(a) * out);
    });
    const snowy = rim.map((p) => new Vector3().lerpVectors(top, p, 0.42 + roll() * 0.3));
    rim.forEach((p, i) => {
      const k = (i + 1) % rim.length;
      faces.triangle(top, snowy[k], snowy[i], 'snow', 'snowShade');
      faces.quad(snowy[i], snowy[k], rim[k], p, 'tree', 'treeShade');
    });
  }
  return faces.build();
}

let kinds: BufferGeometry[] | null = null;

/** Trees in clumps along the road, never close enough to be hit. */
export function plantTrees(line: Line, land: Land, material: ShaderMaterial, seed: number, thickness: number) {
  // Every poster plants the same three trees.
  const shapes = (kinds ??= [conifer(3, 5, 0.2), conifer(8, 6, 0.17), conifer(21, 4, 0.24)]), roll = dice(seed * 7 + 1);
  const places: Matrix4[][] = shapes.map(() => []);
  const spot = { x: 0, y: 0, psi: 0 }, up = new Vector3(0, 1, 0);
  const wanted = Math.round(thickness * 620);
  const clump = (s: number, side: number) => 0.5 + 0.5 * Math.sin(s * 0.045 + side * 2 + seed) * Math.sin(s * 0.019 + seed * 2);
  for (let i = 0, planted = 0; i < wanted * 6 && planted < wanted; i++) {
    const side = roll() < 0.5 ? -1 : 1, s = -60 + roll() * (line.length + 180), near = roll();
    const out = side * (17 + near * near * 115) + (side > 0 ? 4 : 0);
    if (clump(s, side) < roll() * 0.85) continue;
    line.at(s, out, spot);
    // On the inside of a bend the same spot can be close to another part of the road.
    if (land.awayAt(spot.x, spot.y) < 15) continue;
    const tall = (6.5 + roll() * 7) * (near < 0.15 ? 0.8 : 1);
    const kind = Math.floor(roll() * shapes.length);
    places[kind].push(new Matrix4().compose(
      new Vector3(spot.x, land.height(spot.x, spot.y) - 0.15, -spot.y),
      new Quaternion().setFromAxisAngle(up, roll() * 6.3),
      new Vector3(tall, tall, tall),
    ));
    planted++;
  }
  const meshes = shapes.map((shape, k) => {
    const mesh = new InstancedMesh(shape, material, places[k].length);
    places[k].forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.frustumCulled = false;
    return mesh;
  });
  return {
    meshes,
    dispose() {
      meshes.forEach((m) => m.dispose());
    },
  };
}
