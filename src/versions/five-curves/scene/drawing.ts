import { BufferAttribute, BufferGeometry } from 'three';
import { dice, mix } from './line';

/** The colours a backdrop can use, by place in the list. */
export const TONE = { farLit: 0, farShade: 1, nearLit: 2, nearShade: 3, water: 4, light: 5, paper: 6 } as const;
type Tone = number;

/**
 * A flat drawing wrapped around the horizon. Across is an angle from the road's direction, positive to the
 * left. Up is a share of the sky's height, so the same drawing fits a wide screen and a tall one.
 */
export class Drawing {
  private readonly at: number[] = [];
  private readonly tone: number[] = [];

  triangle(a: [number, number], b: [number, number], c: [number, number], tone: Tone): this {
    this.at.push(...a, ...b, ...c);
    this.tone.push(tone, tone, tone);
    return this;
  }
  quad(a: [number, number], b: [number, number], c: [number, number], d: [number, number], tone: Tone): this {
    return this.triangle(a, b, c, tone).triangle(a, c, d, tone);
  }
  /** From the right edge `x` to the left edge `x + w`. */
  block(x: number, y: number, w: number, h: number, tone: Tone): this {
    return this.quad([x, y], [x + w, y], [x + w, y + h], [x, y + h], tone);
  }
  /** Something that goes all the way round. */
  ring(low: number, high: number, tone: Tone): this {
    for (let i = 0; i < 24; i++) this.block((i / 24) * Math.PI * 2 - Math.PI, low, Math.PI / 12 + 0.002, high - low, tone);
    return this;
  }
  build(): BufferGeometry {
    return new BufferGeometry()
      .setAttribute('position', new BufferAttribute(new Float32Array(this.at.length * 1.5), 3))
      .setAttribute('aAt', new BufferAttribute(new Float32Array(this.at), 2))
      .setAttribute('aTone', new BufferAttribute(new Float32Array(this.tone), 1));
  }
}

/** One mountain: two jagged outlines and a crooked ridge between them that splits light from shade. */
function peak(d: Drawing, roll: () => number, x: number, high: number, wide: number, lit: Tone, dim: Tone, lightFromLeft: boolean) {
  const steps = 7, side = lightFromLeft ? 1 : -1;
  const right: [number, number][] = [], left: [number, number][] = [], spine: [number, number][] = [];
  let lean = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, y = high * (1 - t), rough = i === 0 || i === steps ? 0 : (roll() - 0.5) * wide * 0.13;
    const spread = wide * 0.5 * (t ** 0.9);
    right.push([x - spread + rough, y]);
    left.push([x + spread * 1.08 + (i && i < steps ? (roll() - 0.5) * wide * 0.13 : 0), y]);
    lean += (roll() - 0.42) * wide * 0.1 * side;
    spine.push([x + (i ? lean * t * 1.3 : 0), y]);
  }
  for (let i = 0; i < steps; i++) {
    d.quad(left[i], spine[i], spine[i + 1], left[i + 1], lightFromLeft ? lit : dim);
    d.quad(spine[i], right[i], right[i + 1], spine[i + 1], lightFromLeft ? dim : lit);
  }
  // Ribs: slivers of shade down the light side, and of light down the dark side.
  for (let i = 1; i < steps - 1; i++) {
    const edgeOf = (line: [number, number][]) => line[i], towards = (a: [number, number], b: [number, number], t: number): [number, number] => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
    const a = towards(edgeOf(spine), edgeOf(left), 0.2 + roll() * 0.5), b = towards(edgeOf(spine), edgeOf(right), 0.15 + roll() * 0.5);
    const drop = high * (0.16 + roll() * 0.2), thin = wide * (0.02 + roll() * 0.035);
    d.triangle(a, [a[0] + thin * 1.6, Math.max(0, a[1] - drop)], [a[0] + thin * 0.3, Math.max(0, a[1] - drop * 0.8)], lightFromLeft ? dim : lit);
    d.triangle(b, [b[0] - thin * 0.4, Math.max(0, b[1] - drop * 0.8)], [b[0] - thin * 1.7, Math.max(0, b[1] - drop)], lightFromLeft ? lit : dim);
  }
}

export function range(d: Drawing, seed: number, count: number, high: number, vary: number, lit: Tone, dim: Tone, lightFromLeft: boolean): void {
  const roll = dice(seed), gap = (Math.PI * 2) / count;
  const peaks = Array.from({ length: count }, (_, i) => ({ x: -Math.PI + (i + 0.25 + roll() * 0.5) * gap, high: high * (1 - vary + roll() * vary) }));
  peaks.sort((a, b) => b.high - a.high).forEach((p) => peak(d, roll, p.x, p.high, gap * (1.5 + roll() * 0.7) * (0.6 + 0.4 * (p.high / high)), lit, dim, lightFromLeft));
}

/** Long low hills, with a fringe of treetops if `teeth` is above zero. */
export function hills(d: Drawing, seed: number, high: number, tone: Tone, teeth: number): void {
  const roll = dice(seed), steps = teeth ? 720 : 240, a = roll() * 6, b = roll() * 6;
  const top = (x: number) => high * (0.62 + 0.24 * Math.sin(x * 3 + a) + 0.14 * Math.sin(x * 7 + b));
  for (let i = 0; i < steps; i++) {
    const x = -Math.PI + (i / steps) * Math.PI * 2, w = (Math.PI * 2) / steps;
    d.quad([x, 0], [x + w * 1.02, 0], [x + w * 1.02, top(x + w)], [x, top(x)], tone);
    if (teeth) d.triangle([x - w * 0.25, top(x) * 0.9], [x + w * 1.25, top(x) * 0.9], [x + w * 0.5, top(x) + teeth * (0.4 + roll() * 0.9)], tone);
  }
}
