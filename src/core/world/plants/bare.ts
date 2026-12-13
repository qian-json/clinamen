import type { BufferGeometry } from 'three';
import { random } from '../random';
import { Builder } from './conifer';

/** A leafless birch or maple one unit tall. Branches split, thin and reach for the light. */
export function growBare(seed: number, fine: number): BufferGeometry {
  const rnd = random(seed);
  const b = new Builder();
  const deepest = fine > 0.7 ? 6 : 4;
  const thick = fine > 0.7 ? 1 : 1.35;

  const grow = (x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, r: number, depth: number) => {
    const bits = depth < 2 ? 3 : 2;
    for (let i = 0; i < bits; i++) {
      const l = length / bits, wander = 0.13 + depth * 0.04;
      dx += (rnd() - 0.5) * wander; dz += (rnd() - 0.5) * wander;
      dy += (rnd() - 0.35) * wander * 0.7;
      const m = Math.hypot(dx, dy, dz);
      dx /= m; dy /= m; dz /= m;
      const nx = x + dx * l, ny = y + dy * l, nz = z + dz * l, thin = r * 0.86;
      b.limb(x, y, z, nx, ny, nz, r * thick, thin * thick, depth === 0 ? 8 : depth < 3 ? 5 : 3, 0.95);
      x = nx; y = ny; z = nz; r = thin;
      // Side shoots part-way along.
      if (depth < deepest && i < bits - 1 && (depth > 0 || i > 0)) shoot(x, y, z, dx, dy, dz, length * (0.55 + rnd() * 0.2), r * 0.55, depth + 1, 0.75);
    }
    if (depth >= deepest) return;
    const kids = depth === 0 ? 3 : 2 + (rnd() < 0.35 ? 1 : 0);
    for (let k = 0; k < kids; k++) shoot(x, y, z, dx, dy, dz, length * (0.64 + rnd() * 0.2), r * (k ? 0.62 : 0.8), depth + 1, 0.5);
  };
  const shoot = (x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, r: number, depth: number, open: number) => {
    const a = rnd() * Math.PI * 2, wide = open * (0.7 + rnd() * 0.6);
    grow(x, y, z, dx + Math.cos(a) * wide, dy + 0.12, dz + Math.sin(a) * wide, length, r, depth);
  };
  grow(0, -0.02, 0, 0, 1, 0, 0.34, 0.0135, 0);
  return b.build();
}
