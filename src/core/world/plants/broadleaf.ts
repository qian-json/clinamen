import type { BufferGeometry } from 'three';
import { mix, random } from '../random';
import { Builder, LEAF, TWIG } from './conifer';

interface Tip { x: number; y: number; z: number }
/** Where it ends, and which vertices it's made of. */
interface Limb extends Tip { first: number; count: number }
/** Where leaves start, and how far out a spot is: 1 at the edge. */
interface Crown { low: number; out(x: number, y: number, z: number): number }

/** Widest a crown may be as a share of the tree's height, so it fits the pictures taken for far away. */
const WIDEST = 0.295;

/**
 * A birch or maple one unit tall. Branches split, thin and reach for the light. In winter that's all there is.
 * Its leaves are there too, as cards with no size until the shader lets them grow.
 */
export function growBroadleaf(seed: number, fine: number): BufferGeometry {
  const rnd = random(seed);
  const b = new Builder();
  const deepest = fine > 0.7 ? 6 : 4;
  const thick = fine > 0.7 ? 1 : 1.35;
  const tips: Tip[] = [], limbs: Limb[] = [];

  const grow = (x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, r: number, depth: number) => {
    const bits = depth < 2 ? 3 : 2;
    for (let i = 0; i < bits; i++) {
      const l = length / bits, wander = 0.13 + depth * 0.04;
      dx += (rnd() - 0.5) * wander; dz += (rnd() - 0.5) * wander;
      dy += (rnd() - 0.35) * wander * 0.7;
      const m = Math.hypot(dx, dy, dz);
      dx /= m; dy /= m; dz /= m;
      const nx = x + dx * l, ny = y + dy * l, nz = z + dz * l, thin = r * 0.86;
      const sides = depth === 0 ? 8 : depth < 3 ? 5 : 3;
      const first = b.limb(x, y, z, nx, ny, nz, r * thick, thin * thick, sides, 0.95, depth > 2 ? TWIG : undefined);
      limbs.push({ x: nx, y: ny, z: nz, first, count: sides * 2 + 2 });
      x = nx; y = ny; z = nz; r = thin;
      // Side shoots part-way along.
      if (depth < deepest && i < bits - 1 && (depth > 0 || i > 0)) shoot(x, y, z, dx, dy, dz, length * (0.55 + rnd() * 0.2), r * 0.55, depth + 1, 0.75);
    }
    if (depth > 1) tips.push({ x, y, z });
    if (depth >= deepest) return;
    const kids = depth === 0 ? 3 : 2 + (rnd() < 0.35 ? 1 : 0);
    for (let k = 0; k < kids; k++) shoot(x, y, z, dx, dy, dz, length * (0.64 + rnd() * 0.2), r * (k ? 0.62 : 0.8), depth + 1, 0.5);
  };
  const shoot = (x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, r: number, depth: number, open: number) => {
    const a = rnd() * Math.PI * 2, wide = open * (0.7 + rnd() * 0.6);
    grow(x, y, z, dx + Math.cos(a) * wide, dy + 0.12, dz + Math.sin(a) * wide, length, r, depth);
  };
  grow(0, -0.02, 0, 0, 1, 0, 0.34, 0.0135, 0);
  const crown = addLeaves(b, tips, random(seed + 100), fine > 0.7 ? 330 : 90, fine > 0.7 ? 0.066 : 0.11);
  // Thick branches that reach out of the crown go away with the twigs once it has leaves.
  for (const { x, y, z, first, count } of limbs) {
    if ((y > crown.low && crown.out(x, y, z) > 0.9) || Math.hypot(x, z) > WIDEST * 0.7) for (let v = first; v < first + count; v++) b.trait[v * 2 + 1] = TWIG;
  }
  return b.build();
}

/** Several stems and a low round head of leaves down to the ground, wider than it is tall. */
export function growBush(seed: number, fine: number): BufferGeometry {
  const rnd = random(seed), b = new Builder(), tips: Tip[] = [];
  for (let k = 0; k < (fine > 0.7 ? 9 : 5); k++) {
    const a = k * 2.4, wide = 0.12 + rnd() * 0.18, tall = 0.26 + rnd() * 0.24;
    b.limb(0, -0.03, 0, Math.cos(a) * wide * 0.6, tall * 0.6, Math.sin(a) * wide * 0.6, 0.016, 0.01, 4);
    b.limb(Math.cos(a) * wide * 0.6, tall * 0.6, Math.sin(a) * wide * 0.6, Math.cos(a) * wide, tall, Math.sin(a) * wide, 0.01, 0.003, 3);
  }
  for (let k = 0; k < 90; k++) {
    const up = rnd(), a = rnd() * 6.283, r = 0.27 * Math.sqrt(1 - up * up) * Math.sqrt(0.3 + 0.7 * rnd());
    tips.push({ x: Math.cos(a) * r, y: 0.06 + up * 0.44, z: Math.sin(a) * r });
  }
  addLeaves(b, tips, rnd, fine > 0.7 ? 150 : 50, fine > 0.7 ? 0.085 : 0.14);
  return b.build();
}

/** Hangs cards of leaves around the ends of the branches. Each faces whoever looks, and is lit as part of one round crown. */
function addLeaves(b: Builder, tips: Tip[], rnd: () => number, count: number, size: number): Crown {
  const low = Math.min(...tips.map((t) => t.y)), high = Math.min(0.99, Math.max(...tips.map((t) => t.y))), middle = (low + high) / 2;
  const reach = (high - low) / 2;
  for (let k = 0; k < count; k++) {
    const t = tips[Math.floor(rnd() * tips.length)];
    const big = size * (0.75 + rnd() * 0.55), widest = WIDEST - big * 0.9;
    let x = t.x + (rnd() - 0.5) * size * 1.6, z = t.z + (rnd() - 0.5) * size * 1.6;
    let y = t.y + (rnd() - 0.5) * size * 1.6;
    // Kept inside one round head with a few bulges, whatever the branches do.
    const turn = Math.atan2(z, x), bulge = 0.9 + 0.1 * Math.sin(turn * 3 + low * 40) * Math.cos((y - middle) * 14);
    const far = Math.hypot(x / widest, (y - middle) / (reach - big * 0.6), z / widest) / bulge;
    if (far > 1) { x /= far; z /= far; y = middle + (y - middle) / far; }
    // How far out in the crown it hangs. Inside and underneath it's dim.
    const depth = Math.min(1, Math.hypot(x / WIDEST, (y - middle) / reach, z / WIDEST));
    const open = mix(0.3, 1, depth) * mix(0.55, 1, Math.min(1, Math.max(0, (y - low) / (high - low)) * 1.25));
    const cell = Math.floor(rnd() * 4), u = (cell & 1) / 2, v = (cell >> 1) / 2;
    const ids = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([cx, cy]) =>
      b.vertex(x, y, z, x * 1.6, (y - middle) * 1.1 + 0.16, z * 1.6, u + 0.005 + cx * 0.49, v + 0.005 + cy * 0.49, open, LEAF + big));
    b.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
  }
  return { low: low + reach * 0.2, out: (x, y, z) => Math.hypot(x / WIDEST, (y - middle) / reach, z / WIDEST) };
}
