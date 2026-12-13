/** Small things bolted onto the outside of the body. */
import { block, bar, lean, sculpt } from './sculpt';
import { bspline, smax, smin, smooth, type P2 } from './curves';
import type { Field } from './mesh';
import { Part } from './part';
import { endAt, onBody, onRoof } from './place';
import { plate } from './plates';
import { seams } from './seams';
import { shadeAt } from './shade';
import { body, cabin, cabinPlan, HANDLE_HEIGHT, HANDLES, PLATE_REAR, screenBow } from './shape';

const open = (p: number[], n: number[]) => 0.15 + 0.85 * shadeAt(p, n);

export interface Fittings {
  /** Left side only. */
  half: { paint: Part; solid: Part };
  /** One of a kind, so not mirrored. */
  whole: { solid: Part };
}

export async function fittings(fine: boolean): Promise<Fittings> {
  const half = { paint: new Part(), solid: new Part() }, whole = { solid: new Part() };
  await mirrors(half, fine);
  rails(half.solid, fine);
  // Both plates stand upright, so they touch the bumper at its furthest point and leave a small shadow gap elsewhere.
  const front = Math.max(...[0.47, 0.53, 0.59].map((z) => endAt(z, 1))), back = Math.min(...[0.7, 0.757, 0.81].map((z) => endAt(z, -1)));
  whole.solid.add(plate(1, 0.531, () => front + 0.006, fine)).add(plate(-1, PLATE_REAR, () => back - 0.004, fine));
  if (fine) {
    await handles(half.paint);
    wipers(whole.solid);
    await aerial(whole.solid);
  } else half.solid.add(seams());
  return { half, whole };
}

async function mirrors({ paint, solid }: Fittings['half'], fine: boolean) {
  const X = 0.565, Y = 0.93, cell = fine ? 0.006 : 0.012, e = fine ? 1 : 7;
  const pod: Field = (x, y, z) => {
    const a = y - Y, [u, w] = lean(x - X, z - 1.13, 0.08), tall = 0.066 - a * 0.1;
    return smax(block(u + a * 0.2, a, w, 0.064, 0.112, tall, 0.044), Math.hypot(u + 0.07, a * 0.62, w * 1.12) - 0.128, 0.03);
  };
  const arm: Field = (x, y, z) => {
    const t = Math.min(1, Math.max(0, (y - 0.77) / 0.12));
    return (Math.hypot((x - X - 0.004) * 0.3, z - 1.068 - 0.02 * t, Math.max(0, Math.abs(y - 0.83) - 0.075)) - 0.015) * 0.9;
  };
  const box: [number, number, number, number, number, number] = [X - 0.14, X + 0.14, Y - 0.145, Y + 0.155, 1.02, 1.25];
  // The painted shell ends at a seam around the back and above a dark lower edge.
  const behind = (x: number, y: number) => x - X + 0.047 + (y - Y) * 0.2;
  const painted: Field = (x, y, z) => Math.min(z - 1.09, behind(x, y));
  const glass: Field = (x, y, z) => Math.max(behind(x, y) + 0.01, block(0, y - Y, z - 1.128, 0.1, 0.097, 0.05 - (y - Y) * 0.08, 0.028));
  paint.add(await sculpt({ field: pod, box, cell, error: 0.0008 * e, turn: 0.004, kind: 'plastic', holes: painted, shade: open }));
  solid.add(await sculpt({
    field: pod, box, cell, error: 0.0012 * e, turn: 0.002, kind: 'trim', also: [[glass, 'mirror']], holes: (x, y, z) => -painted(x, y, z), shade: open,
  }));
  solid.add(await sculpt({ field: arm, box: [X - 0.1, X + 0.1, 0.72, 0.95, 1.02, 1.14], cell, error: 0.0015 * e, turn: 0.002, kind: 'trim', shade: open }));
}

/** Pull-out bars that stand a finger's width off their dishes. */
async function handles(paint: Part) {
  for (const at of HANDLES) {
    const handle: Field = (x, y, z) => {
      const d = body(x, y, z), u = x - at, v = z - HANDLE_HEIGHT - 0.002, end = Math.max(0, Math.abs(u) - 0.05);
      const grip = block(u, v, d - 0.0135 + 1.6 * end * end, 0.094, 0.0115 - 0.03 * end, 0.0055, 0.005);
      const foot = block(Math.abs(u) - 0.074, v, d - 0.006, 0.013, 0.0075, 0.012, 0.004);
      return smin(grip, foot, 0.008);
    };
    paint.add(await sculpt({
      field: handle,
      box: [at - 0.11, at + 0.11, 0.84, 0.97, 0.82, 0.88], cell: 0.0035, error: 0.0007, turn: 0.0015, kind: 'plastic', shade: open,
    }));
  }
}

/** Roof rails run along the roof a little above it and slim down into it at both ends. */
function rails(solid: Part, fine: boolean) {
  const first = -0.09, last = -1.83, steps = fine ? 26 : 8;
  const line = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, x = first + (last - first) * t, lift = 0.039 * smooth(0, 0.11, t) * smooth(1, 0.89, t) - 0.004;
    return onRoof(x, cabin(1.505) + cabinPlan(x) - 0.03, lift);
  });
  const taper = (t: number) => 0.3 + 0.7 * Math.sqrt(smooth(0, 0.14, t) * smooth(1, 0.86, t));
  solid.add(bar({ line, up: line.map(() => [0, 0, 1]), wide: 0.0135, tall: 0.0125, round: fine ? 10 : 4, kind: 'gloss', shade: 0.95, taper }));
}

function wipers(solid: Part) {
  const wiper = (blade: P2[], pivot: P2, place: (u: number, v: number) => number[]) => {
    const along = (line: P2[], lift: (t: number) => number) => line.map(([u, v], i) => onBody(place(u, v), lift(i / (line.length - 1))));
    const middle = blade[Math.floor(blade.length / 2)];
    const rubber = along(blade, () => 0.007);
    const bend: P2 = [(pivot[0] + middle[0]) / 2, (pivot[1] + middle[1]) / 2], rise = (t: number) => 0.01 + 0.012 * Math.sin(Math.PI * Math.min(1, t * 1.4));
    const arm = along(bspline([pivot, bend, middle], false, 3), rise);
    solid.add(bar({ line: rubber.map((q) => q.at), up: rubber.map((q) => q.up), wide: 0.0055, tall: 0.008, round: 6, kind: 'plastic', shade: 0.7 }));
    solid.add(bar({ line: arm.map((q) => q.at), up: arm.map((q) => q.up), wide: 0.0075, tall: 0.005, round: 6, kind: 'plastic', shade: 0.7 }));
  };
  const between = (a: P2, b: P2) => Array.from({ length: 9 }, (_, i): P2 => [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8]);
  const onScreen = (y: number, back: number) => [back - screenBow(y), y, 1.1];
  wiper(between([0.62, 0.862], [0.05, 0.83]), [0.12, 0.93], onScreen);
  wiper(between([0.0, 0.868], [-0.57, 0.83]), [-0.5, 0.93], onScreen);
  wiper(between([0.34, 1.142], [0.02, 1.13]), [-0.02, 1.1], (y, z) => [-2.22, y, z]);
}

async function aerial(solid: Part) {
  const fin: Field = (x, y, z) => {
    const u = x + 1.72, h = body(x, y, z), top = 0.05 * smooth(0.1, -0.075, u) ** 0.8;
    return smax(smax(h - top, Math.abs(y) - 0.016 + h * 0.2 + 0.1 * Math.max(0, u), 0.008), -0.075 - u + h * 0.35, 0.012);
  };
  solid.add(await sculpt({ field: fin, box: [-1.85, -1.58, -0.05, 0.05, 1.46, 1.64], cell: 0.005, error: 0.001, turn: 0.002, kind: 'gloss', shade: open }));
}
