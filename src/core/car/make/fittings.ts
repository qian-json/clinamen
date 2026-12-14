/** Small things bolted onto the outside of the body. */
import { block, bar, lean, sculpt } from './sculpt';
import { bspline, smax, smin, smooth, type P2 } from './curves';
import type { Box, Field } from './mesh';
import type { Model } from './model';
import { Part } from './part';
import { endAt, onBody, onFlank, onRoof } from './place';
import { plate } from './plates';
import { seams } from './seams';

type Shade = (p: number[], n: number[]) => number;

export interface Fittings {
  /** Left side only. */
  half: { paint: Part; solid: Part };
  /** One of a kind, so not mirrored. */
  whole: { solid: Part };
}

export async function fittings(model: Model, fine: boolean): Promise<Fittings> {
  const half = { paint: new Part(), solid: new Part() }, whole = { solid: new Part() }, { design: d, shadeAt } = model;
  const open: Shade = (p, n) => 0.15 + 0.85 * shadeAt(p, n);
  await mirrors(half, model, open, fine);
  if (d.rails) rails(half.solid, model, d.rails, fine);
  // Both plates stand upright, so they touch the bumper at its furthest point and leave a small shadow gap elsewhere.
  const { front, rear } = d.plates, touch = (z: number, way: 1 | -1) => [-0.06, 0, 0.06].map((v) => endAt(model, z + v, way) * way);
  const ahead = Math.max(...touch(front, 1)), behind = -Math.max(...touch(rear, -1));
  whole.solid.add(plate(1, front, () => ahead + 0.006, fine)).add(plate(-1, rear, () => behind - 0.004, fine));
  if (fine) {
    await handles(half.paint, model, open);
    wipers(whole.solid, model);
    await aerial(whole.solid, model, open);
  } else half.solid.add(seams(model));
  const extras = await d.extras?.(model, fine);
  if (extras?.half) half.solid.add(extras.half);
  if (extras?.whole) whole.solid.add(extras.whole);
  return { half, whole };
}

async function mirrors({ paint, solid }: Fittings['half'], { design: { mirror } }: Model, open: Shade, fine: boolean) {
  const [X, Y, Z] = mirror.at, { size, tall } = mirror, cell = fine ? 0.006 : 0.012, e = fine ? 1 : 7;
  // Modelled at one size around the middle of its shell, then scaled.
  const sized = (g: Field): Field => (x, y, z) => g((x - X) / size, (y - Y) / size, (z - Z) / (size * tall)) * size;
  const pod = sized((x, a, z) => {
    const [u, w] = lean(x, z, 0.08), half = 0.066 - a * 0.1;
    return smax(block(u + a * 0.2, a, w, 0.064, 0.112, half, 0.044), Math.hypot(u + 0.07, a * 0.62, w * 1.12) - 0.128, 0.03);
  });
  const arm = sized((x, a, z) => {
    const t = Math.min(1, Math.max(0, (a + 0.16) / 0.12));
    return (Math.hypot((x - 0.004) * 0.3, z + 0.062 - 0.02 * t, Math.max(0, Math.abs(a + 0.1) - 0.075)) - 0.015) * 0.9;
  });
  const span = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Box =>
    [X + x0 * size, X + x1 * size, Y + y0 * size, Y + y1 * size, Z + z0 * size * tall, Z + z1 * size * tall];
  const box = span(-0.14, 0.14, -0.145, 0.155, -0.11, 0.12);
  // The painted shell ends at a seam around the back and above a dark lower edge.
  const behind = (x: number, a: number) => x + 0.047 + a * 0.2;
  const painted = sized((x, a, z) => Math.min(z + 0.04, behind(x, a)));
  const glass = sized((x, a, z) => Math.max(behind(x, a) + 0.01, block(0, a, z + 0.002, 0.1, 0.097, 0.05 - a * 0.08, 0.028)));
  paint.add(await sculpt({ field: pod, box, cell, error: 0.0008 * e, turn: 0.004, kind: 'plastic', holes: painted, shade: open }));
  solid.add(await sculpt({
    field: pod, box, cell, error: 0.0012 * e, turn: 0.002, kind: 'trim', also: [[glass, 'mirror']], holes: (x, y, z) => -painted(x, y, z), shade: open,
  }));
  solid.add(await sculpt({ field: arm, box: span(-0.1, 0.1, -0.21, 0.02, -0.11, 0.01), cell, error: 0.0015 * e, turn: 0.002, kind: 'trim', shade: open }));
}

/** Pull-out bars that stand a finger's width off their dishes. */
async function handles(paint: Part, model: Model, open: Shade) {
  const { body, design: { handles: h } } = model;
  for (const at of h.x) {
    const side = onFlank(model, at, h.z);
    const handle: Field = (x, y, z) => {
      const d = body(x, y, z), u = x - at, v = z - h.z - 0.002, end = Math.max(0, Math.abs(u) - 0.05);
      const grip = block(u, v, d - 0.0135 + 1.6 * end * end, 0.094, 0.0115 - 0.03 * end, 0.0055, 0.005);
      const foot = block(Math.abs(u) - 0.074, v, d - 0.006, 0.013, 0.0075, 0.012, 0.004);
      return smin(grip, foot, 0.008);
    };
    paint.add(await sculpt({
      field: handle,
      box: [at - 0.11, at + 0.11, side - 0.055, side + 0.06, h.z - 0.026, h.z + 0.034], cell: 0.0035, error: 0.0007, turn: 0.0015, kind: 'plastic', shade: open,
    }));
  }
}

/** Roof rails run along the roof a little above it and slim down into it at both ends. */
function rails(solid: Part, model: Model, [first, last, height]: [number, number, number], fine: boolean) {
  const { cabin, cabinPlan } = model, steps = fine ? 26 : 8;
  const line = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, x = first + (last - first) * t, lift = 0.039 * smooth(0, 0.11, t) * smooth(1, 0.89, t) - 0.004;
    return onRoof(model, x, cabin(height) + cabinPlan(x) - 0.03, lift);
  });
  const taper = (t: number) => 0.3 + 0.7 * Math.sqrt(smooth(0, 0.14, t) * smooth(1, 0.86, t));
  solid.add(bar({ line, up: line.map(() => [0, 0, 1]), wide: 0.0135, tall: 0.0125, round: fine ? 10 : 4, kind: 'gloss', shade: 0.95, taper }));
}

function wipers(solid: Part, model: Model) {
  const { screenBow, design: d } = model, low = d.screen.low - 0.865, wide = d.wipers.wide / 0.62, cowl = d.glass.belt[d.glass.belt.length - 1][1] + 0.07;
  const wiper = (blade: P2[], pivot: P2, place: (u: number, v: number) => number[]) => {
    const along = (line: P2[], lift: (t: number) => number) => line.map(([u, v], i) => onBody(model, place(u, v), lift(i / (line.length - 1))));
    const middle = blade[Math.floor(blade.length / 2)];
    const rubber = along(blade, () => 0.007);
    const bend: P2 = [(pivot[0] + middle[0]) / 2, (pivot[1] + middle[1]) / 2], rise = (t: number) => 0.01 + 0.012 * Math.sin(Math.PI * Math.min(1, t * 1.4));
    const arm = along(bspline([pivot, bend, middle], false, 3), rise);
    solid.add(bar({ line: rubber.map((q) => q.at), up: rubber.map((q) => q.up), wide: 0.0055, tall: 0.008, round: 6, kind: 'plastic', shade: 0.7 }));
    solid.add(bar({ line: arm.map((q) => q.at), up: arm.map((q) => q.up), wide: 0.0075, tall: 0.005, round: 6, kind: 'plastic', shade: 0.7 }));
  };
  const between = (a: P2, b: P2) => Array.from({ length: 9 }, (_, i): P2 => [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8]);
  const onScreen = (y: number, back: number) => [back + low - screenBow(y * wide), y * wide, cowl];
  wiper(between([0.62, 0.862], [0.05, 0.83]), [0.12, 0.93], onScreen);
  wiper(between([0.0, 0.868], [-0.57, 0.83]), [-0.5, 0.93], onScreen);
  if (d.wipers.rear) {
    const [x, z] = d.wipers.rear;
    wiper(between([0.34, 0.042], [0.02, 0.03]), [-0.02, 0], (y, up) => [x, y, z + up]);
  }
}

async function aerial(solid: Part, { body, design: { aerial: at, tall } }: Model, open: Shade) {
  const fin: Field = (x, y, z) => {
    const u = x - at, h = body(x, y, z), top = 0.05 * smooth(0.1, -0.075, u) ** 0.8;
    return smax(smax(h - top, Math.abs(y) - 0.016 + h * 0.2 + 0.1 * Math.max(0, u), 0.008), -0.075 - u + h * 0.35, 0.012);
  };
  solid.add(await sculpt({ field: fin, box: [at - 0.13, at + 0.14, -0.05, 0.05, tall - 0.1, tall + 0.08], cell: 0.005, error: 0.001, turn: 0.002, kind: 'gloss', shade: open }));
}
