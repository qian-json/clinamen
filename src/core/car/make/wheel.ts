/**
 * One wheel around the origin. The axle runs along y and the side you see faces +y. Everything is drawn
 * for a tyre 0.34 m in radius with a rim 0.24 m in radius, then fitted to the car's own.
 */
import { swatchIndex, type Swatch } from '../swatches';
import { clamp, graph, smax, smin, smooth, type P2 } from './curves';
import type { Design, WheelStyle } from './design';
import type { Field } from './mesh';
import { Part } from './part';
import { lathe, sculpt, stroke, type Ring } from './sculpt';
import { shadeAt } from './shade';

/** How far out the front of the spokes stands at each radius. */
const face = graph([[0, 0.07], [0.04, 0.07], [0.07, 0.071], [0.11, 0.078], [0.16, 0.089], [0.21, 0.098], [0.25, 0.101]]);

/** The angle folded so that every one of `count` equal slices looks the same. */
const slice = (turn: number, count: number) => turn - Math.round((turn * count) / (Math.PI * 2)) * ((Math.PI * 2) / count);

/** Hub and spokes, which may each split in two on the way out. From far away the bolt holes are left out. */
const star = ({ spokes, half, split, nuts: count }: WheelStyle, bolts: boolean): Field => (x, y, z) => {
  const r = Math.hypot(x, z), turn = Math.atan2(x, z), a = slice(turn, spokes);
  const u = r * Math.cos(a), v = Math.abs(r * Math.sin(a)), front = face(r);
  const arm = stroke(u, v, 0.08, split?.[0] ?? 0, 0.242, split?.[1] ?? 0) - half + 0.006 * smooth(0.08, 0.2, u);
  const stem = split ? smin(stroke(u, v, 0.03, 0, 0.1, 0) - 0.027, arm, 0.012) : arm;
  const plan = smin(stem, r - 0.06, 0.03);
  const solid = smax(plan, Math.abs(y - front + 0.016) - 0.016, 0.009);
  if (!bolts) return Math.max(solid, r - 0.2405);
  const b = slice(turn, count), nuts = Math.hypot(r * Math.cos(b) - 0.041, r * Math.sin(b)) - 0.0085, cap = smax(r - 0.026, y - front - 0.002, 0.004);
  const drilled = smax(solid, -Math.max(nuts, front - 0.014 - y), 0.003);
  return Math.min(Math.max(drilled, r - 0.2405), Math.max(cap, 0.03 - y));
};
const machinedFace: Field = (x, y, z) => {
  const r = Math.hypot(x, z);
  return Math.max(face(r) - 0.0016 - y, r - 0.2395);
};
const centreCap: Field = (x, _y, z) => Math.hypot(x, z) - 0.0235;
/** The machined faces are perfectly smooth, so they get the direction of the face itself. */
function machined(p: number[], kind: Swatch) {
  if (kind !== 'alloy') return undefined;
  const r = Math.hypot(p[0], p[2]), slope = (face(r + 0.002) - face(r - 0.002)) / 0.004, l = Math.hypot(1, slope), k = slope / l / (r || 1);
  return [-p[0] * k, 1 / l, -p[2] * k];
}

type Step = [radius: number, along: number, kind: Swatch, shade: number];
const turned = (into: Part, steps: Step[], sides: number) => lathe(into, steps.map(([r, y, k, s]): Ring => [r, y, swatchIndex(k), s]), sides);

const T = 0.34;
const groove = (y: number): Step[] => {
  const r = T - 0.0015 * (y / 0.05) ** 2;
  return [[r, y - 0.0045, 'tyre', 0.7], [r - 0.0075, y - 0.003, 'gap', 0.15], [r - 0.0075, y + 0.003, 'tyre', 0.15], [r, y + 0.0045, 'tyre', 0.7]];
};
/** From the inner edge, over the tread and down the outer side. */
const FINE_TYRE: Step[] = [
  [0.28, -0.115, 'tyre', 0.35], [0.322, -0.1075, 'tyre', 0.5], [T - 0.0065, -0.094, 'tyre', 0.6],
  ...[-0.045, 0, 0.045].flatMap(groove),
  [T - 0.0065, 0.094, 'tyre', 0.85], [0.3255, 0.1055, 'tyre', 1], [0.3235, 0.1085, 'tyre', 0.75], [0.31, 0.114, 'tyre', 1], [0.294, 0.116, 'tyre', 1],
  [0.277, 0.1145, 'tyre', 1], [0.2745, 0.112, 'tyre', 0.7], [0.26, 0.1085, 'tyre', 0.85], [0.249, 0.1, 'tyre', 0.4],
];
const ROUGH_TYRE: Step[] = [
  [0.28, -0.11, 'tyre', 0.4], [T - 0.003, -0.092, 'tyre', 0.5], [T - 0.003, 0.092, 'tyre', 0.85], [0.3, 0.115, 'tyre', 1], [0.243, 0.1, 'tyre', 0.7],
];
/** The bright outer edge, then the barrel behind the spokes. */
const RIM: Step[] = [
  [0.2515, 0.099, 'alloy', 0.6], [0.2515, 0.1055, 'alloy', 1], [0.2475, 0.1085, 'alloy', 1], [0.2425, 0.1065, 'alloy', 1], [0.2385, 0.0975, 'alloyDark', 0.8],
  [0.2355, 0.07, 'alloyDark', 0.6], [0.226, 0, 'alloyDark', 0.4], [0.232, -0.1, 'alloyDark', 0.2],
];
const DISC: Step[] = [
  [0.163, 0.012, 'disc', 0.4], [0.163, 0.03, 'disc', 0.9], [0.088, 0.03, 'caliper', 0.6], [0.083, 0.036, 'caliper', 0.7], [0.05, 0.036, 'caliper', 0.6],
];

/** Cuts across the outer shoulder of the tread, laid a hair above the rubber. */
function treadBlocks(into: Part) {
  const count = 48, kind = swatchIndex('gap'), line: P2[] = [[T - 0.0015, 0.068], [T - 0.0055, 0.0935], [0.3265, 0.105]];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2, base = into.count;
    line.forEach(([r, y], k) => {
      for (const side of [-1, 1]) {
        const b = a + k * 0.018 + (side * 0.00375) / r, c = Math.cos(b), s = Math.sin(b);
        into.point([c * (r + 0.0006), y, s * (r + 0.0006)], [c, 0.3, s], kind, 0.2);
      }
    });
    for (const b of [base, base + 2]) {
      into.face(b, b + 2, b + 1);
      into.face(b + 1, b + 2, b + 3);
    }
  }
}

/** Moves every point out or in so that tyre and rim get their real sizes. */
function fit(part: Part, { tyre, wheel: { rim, wide } }: Design) {
  const size = tyre / T, inner = 0.2515, edge = inner * rim;
  for (let i = 0; i < part.pos.length; i += 3) {
    const r = Math.hypot(part.pos[i], part.pos[i + 2]) || 1, to = r < inner ? r * rim : edge + ((r - inner) / (T - inner)) * (T - edge);
    part.pos[i] *= (to / r) * size;
    part.pos[i + 1] *= size * wide;
    part.pos[i + 2] *= (to / r) * size;
  }
  return part;
}

export async function wheel(design: Design, fine: boolean) {
  const part = new Part(), E = 0.26, spokes = star(design.wheel, fine);
  // Shade from the wheel itself and the brake behind it, far away from the ground.
  const near: Field = (x, y, z) => Math.min(spokes(x, y, z - 5), Math.max(Math.hypot(x, z - 5) - 0.17, Math.abs(y - 0.02) - 0.012));
  const shade = (p: number[], n: number[]) => clamp(0.08 + 1.05 * shadeAt([p[0], p[1], p[2] + 5], n, near, 0.3)) * (0.5 + 0.5 * smooth(-0.02, 0.07, p[1]));
  part.add(await sculpt({
    field: spokes, box: [-E, E, 0.02, 0.115, -E, E], cell: fine ? 0.0042 : 0.007, error: fine ? 0.0015 : 0.0045, turn: 0.001,
    kind: 'alloyDark', also: [[centreCap, 'gloss'], [machinedFace, 'alloy']], facing: machined, shade,
  }));
  turned(part, fine ? RIM : RIM.slice(1, 6), fine ? 72 : 24);
  turned(part, fine ? FINE_TYRE : ROUGH_TYRE, fine ? 60 : 24);
  if (!fine) {
    turned(part, [[0.236, 0.02, 'under', 0.3], [0, 0.02, 'under', 0.3]], 12);
    return fit(part, design);
  }
  treadBlocks(part);
  turned(part, DISC, 32);
  // A dark plate at the back, so you never look straight through to the ground behind.
  turned(part, [[0.231, -0.096, 'under', 0.3], [0.04, -0.096, 'under', 0.3]], 24);
  return fit(part, design);
}

/** Brake caliper: turns with the steering but does not spin. Sits towards -x. */
export const caliper = async (design: Design) => fit(await sculpt({
  field: (x, y, z) => {
    const r = Math.hypot(x, z), a = Math.atan2(z, -x);
    return smax(smax(Math.abs(r - 0.146) - 0.036, (Math.abs(a) - 0.5) * 0.146, 0.012), Math.abs(y - 0.028) - 0.026, 0.012);
  },
  box: [-0.2, -0.06, -0.01, 0.07, -0.11, 0.11], cell: 0.006, error: 0.002, turn: 0.002, kind: 'caliper', shade: () => 0.7,
}), design);
