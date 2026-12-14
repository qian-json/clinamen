import { BufferAttribute, BufferGeometry } from 'three';
import { mix, random } from '../random';

export interface ConiferShape {
  seed: number;
  /** Widest reach of the branches as a share of height. */
  spread: number;
  /** Height of the lowest branches. */
  skirt: number;
  /** 1 is a straight cone, below 1 is fuller in the middle. */
  taper: number;
  /** How far heavy snow has pulled the branches down. */
  droop: number;
  /** How uneven the outline is. */
  wild: number;
}

export const CONIFERS: ConiferShape[] = [
  { seed: 3, spread: 0.2, skirt: 0.045, taper: 0.86, droop: 0.5, wild: 0.26 },
  { seed: 8, spread: 0.155, skirt: 0.07, taper: 0.8, droop: 0.66, wild: 0.34 },
  { seed: 21, spread: 0.26, skirt: 0.03, taper: 0.78, droop: 0.42, wild: 0.3 },
];

/** What a vertex belongs to, read by the tree shader. A leaf card adds half its width, as a share of the tree's height. */
const BOUGH = 0, WOOD = 1, HEART = 2;
/** Thin branches, which leaves hide. */
export const TWIG = 1.3, LEAF = 3;

/** Collects triangles with the extras the tree shader wants: how enclosed a point is, and what it is. */
export class Builder {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  trait: number[] = [];
  index: number[] = [];

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, open: number, kind: number): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.position.push(x, y, z);
    this.normal.push(nx / l, ny / l, nz / l);
    this.uv.push(u, v);
    this.trait.push(open, kind);
    return this.position.length / 3 - 1;
  }

  /** A tapering round limb. Returns its first vertex. The rest follow, two for each side and two to close it. */
  limb(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number, sides: number, open = 0.9, kind = WOOD): number {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz);
    const flat = Math.abs(dy / l) > 0.95;
    // Any two directions at right angles to the limb.
    let ux = flat ? 1 : -dz, uy = 0, uz = flat ? 0 : dx;
    const d = (ux * dx + uy * dy + uz * dz) / (l * l);
    ux -= d * dx; uy -= d * dy; uz -= d * dz;
    const ul = Math.hypot(ux, uy, uz);
    ux /= ul; uy /= ul; uz /= ul;
    const vx = (dy * uz - dz * uy) / l, vy = (dz * ux - dx * uz) / l, vz = (dx * uy - dy * ux) / l;
    const base = this.position.length / 3;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const nx = ux * c + vx * s, ny = uy * c + vy * s, nz = uz * c + vz * s;
      this.vertex(ax + nx * ra, ay + ny * ra, az + nz * ra, nx, ny, nz, k / sides, 0, open, kind);
      this.vertex(bx + nx * rb, by + ny * rb, bz + nz * rb, nx, ny, nz, k / sides, l, open, kind);
    }
    for (let k = 0; k < sides; k++) {
      const i = base + k * 2;
      this.index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
    return base;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('trait', new BufferAttribute(new Float32Array(this.trait), 2));
    g.setIndex(this.index);
    return g;
  }
}

/** A spruce one unit tall, built whorl by whorl from drooping boughs. `fine` is 1 for close up, less for far away. */
export function growConifer(shape: ConiferShape, fine: number): BufferGeometry {
  const rnd = random(shape.seed);
  const b = new Builder();
  b.limb(0, -0.02, 0, 0, 0.95, 0, 0.0135, 0.0015, fine > 0.7 ? 7 : 4, 0.5);

  // A dim heart behind the boughs, so you never see straight through the tree.
  const around = 7, heart = b.position.length / 3;
  for (let k = 0; k <= around; k++) {
    const a = (k / around) * Math.PI * 2;
    const r = shape.spread * 0.38;
    b.vertex(Math.cos(a) * r, shape.skirt + 0.05, Math.sin(a) * r, Math.cos(a), 0.3, Math.sin(a), 0.1, k * 0.5, 0.5, HEART);
    b.vertex(0, 0.86, 0, Math.cos(a), 0.3, Math.sin(a), 2.4, k * 0.5, 0.7, HEART);
  }
  for (let k = 0; k < around; k++) b.index.push(heart + k * 2, heart + k * 2 + 1, heart + k * 2 + 2);

  const whorls = Math.round(mix(14, 30, fine));
  const perWhorl = fine > 0.7 ? 8 : 5;
  const segments = fine > 0.7 ? 4 : 2;
  const wider = mix(1.45, 1, fine);
  for (let w = 0; w < whorls; w++) {
    const t = (w + 0.2) / whorls;
    // Whorls crowd together towards the tip.
    const y = mix(shape.skirt, 0.985, 1 - Math.pow(1 - t, 1.3));
    const up = (y - shape.skirt) / (1 - shape.skirt);
    const reach = shape.spread * Math.pow(1 - up, shape.taper) + 0.009;
    const count = up > 0.85 ? perWhorl - 2 : perWhorl;
    const turn = w * 2.4 + rnd();
    for (let k = 0; k < count; k++) {
      const a = turn + ((k + (rnd() - 0.5) * 0.7) / count) * Math.PI * 2;
      const length = reach * (1 + (rnd() - 0.62) * shape.wild * 1.6);
      const heightHere = y + (rnd() - 0.5) * 0.022;
      const rise = mix(0.1, 1.25, up * up * up) + (rnd() - 0.5) * 0.18;
      const droop = shape.droop * mix(1.15, 0.5, up) * (0.8 + rnd() * 0.5);
      addBough(b, a, heightHere, length, length * 0.5 * wider * mix(1.05, 0.85, up), rise, droop, segments, rnd() < 0.5 ? 0 : 0.5, up);
    }
  }
  return b.build();
}

function addBough(b: Builder, a: number, y0: number, length: number, half: number, rise: number, droop: number, segments: number, row: number, up: number) {
  const c = Math.cos(a), s = Math.sin(a);
  const base = b.position.length / 3;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const out = length * (t - 0.12 * t * t);
    // Sags under the snow, then the tip lifts a little.
    const y = y0 + length * (rise * t - droop * 1.7 * t * t + droop * 0.75 * t * t * t);
    const slope = rise - droop * 3.4 * t + droop * 2.25 * t * t;
    const open = mix(0.28, 1, Math.pow(t, 0.8)) * mix(0.8, 1, up);
    for (let k = -1; k <= 1; k++) {
      const side = k * half, drop = Math.abs(k) * half * 0.62;
      b.vertex(
        c * out - s * side, y - drop, s * out + c * side,
        // Between the true face and "away from the trunk and up": soft and round, but still shaped.
        c * (0.45 - slope * 0.5) - s * k * 0.62, 0.85, s * (0.45 - slope * 0.5) + c * k * 0.62,
        t, row + 0.25 + k * 0.245, open * (k ? 1 : 0.92), BOUGH,
      );
    }
  }
  for (let i = 0; i < segments; i++) {
    const j = base + i * 3;
    b.index.push(j, j + 1, j + 3, j + 1, j + 4, j + 3, j + 1, j + 2, j + 4, j + 2, j + 5, j + 4);
  }
}
