import { Matrix4, Mesh, Quaternion, Vector3, type ShaderMaterial } from 'three';
import type { Line, Spot } from './line';
import { LEFT, RIGHT } from './road';
import { Faces } from './solid';

const UP = new Vector3(0, 1, 0);
const stand = (spot: Spot, turn = 0): Matrix4 =>
  new Matrix4().compose(new Vector3(spot.x, 0, -spot.y), new Quaternion().setFromAxisAngle(UP, spot.psi + turn), new Vector3(1, 1, 1));

/** Marker posts and the yellow sign before the curve. At night their reflectors show first. */
export function makeRoadside(line: Line, material: ShaderMaterial, mirrored: boolean) {
  const faces = new Faces(), { curve } = line.road, flip = mirrored ? -1 : 1;
  for (let s = -40; s < line.length + 40; s += 24) {
    for (const out of [RIGHT - 0.75, LEFT + 0.75]) {
      const m = stand(line.at(s, out * flip));
      faces.box(0, 0, 0, 0.1, 1.25, 0.13, 'dark', 'dark', m);
      faces.box(0, 0.9, 0, 0.12, 0.2, 0.15, 'line', 'line', m);
    }
  }
  sign(faces, stand(line.at(curve.start - 52, (RIGHT - 2) * flip)), curve.left);
  const mesh = new Mesh(faces.build(), material);
  mesh.frustumCulled = false;
  return { mesh, dispose: () => mesh.geometry.dispose() };
}

/** A diamond with an arrow that bends the way the road does. It faces the car coming towards it. */
function sign(faces: Faces, m: Matrix4, left: boolean) {
  const p = (side: number, up: number, off = 0) => new Vector3(-0.06 - off, 2.45 + up, -side).applyMatrix4(m);
  faces.box(0, 0, 0, 0.08, 2.4, 0.08, 'dark', 'dark', m);
  const big = 0.98, small = 0.88;
  faces.quad(p(0, big, -0.02), p(big, 0, -0.02), p(0, -big, -0.02), p(-big, 0, -0.02), 'dark', 'dark');
  faces.quad(p(0, small), p(small, 0), p(0, -small), p(-small, 0), 'line', 'line');
  // Positive side is to the left of the road.
  const w = left ? 1 : -1, stroke = 0.1;
  const path: [number, number][] = [[-0.2, -0.46], [-0.2, -0.08], [-0.12, 0.1], [0.06, 0.2]];
  path.forEach(([x, y], i) => {
    const next = path[i + 1];
    if (!next) return;
    const dx = next[0] - x, dy = next[1] - y, l = Math.hypot(dx, dy), nx = (-dy / l) * stroke, ny = (dx / l) * stroke;
    faces.quad(p(w * (x + nx), y + ny, 0.02), p(w * (next[0] + nx), next[1] + ny, 0.02), p(w * (next[0] - nx), next[1] - ny, 0.02), p(w * (x - nx), y - ny, 0.02), 'dark', 'dark');
  });
  faces.triangle(p(w * 0.04, 0.44, 0.02), p(w * 0.46, 0.26, 0.02), p(w * 0.06, -0.04, 0.02), 'dark', 'dark');
}
