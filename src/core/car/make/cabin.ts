/** What you see through the glass: lining, seats, dashboard and steering wheel. */
import { smax, smin, smooth } from './curves';
import type { Seat } from './design';
import type { Box, Field } from './mesh';
import type { Model } from './model';
import { Part } from './part';
import { onRoof } from './place';
import { block, lean, sculpt } from './sculpt';

const seat = ({ x: x0, y: y0, z: z0, half, top, head }: Seat): Field => (x, y, z) => {
  const a = y - y0, [u, w] = lean(x - x0 + 0.17, z - z0, -0.33), [cu, cw] = lean(x - x0 - 0.1, z - z0, 0.12);
  const narrow = 0.06 * smooth(0.28, top + 0.05, w), curl = 0.035 * Math.min(1, (a / half) ** 2) ** 2;
  const back = block(u - curl, a, w - top / 2, 0.062 + 0.02 * smooth(top, 0, w), half - narrow, top / 2 + 0.04, 0.06);
  const base = block(cu, a, cw - curl * 0.6, 0.27, half, 0.08, 0.065);
  const b = Math.min(...head.map((h) => Math.abs(y - h))), rest = block(u - 0.018 + 0.02 * (b / 0.12) ** 2, b, w - top - 0.125, 0.048, 0.128, 0.078, 0.047);
  const posts = Math.max(Math.hypot(u, Math.abs(b) - 0.05) - 0.008, Math.abs(w - top - 0.05) - 0.05);
  return Math.min(smin(back, base, 0.05), rest, posts);
};

/** Left half, and the things that only the driver has. */
export async function cabin(model: Model, fine: boolean) {
  const { body, regions: { panes }, design: d } = model;
  const half = new Part(), whole = new Part(), { floor, lining, seats, front, back, driver: [dx, dz] } = d.inside;
  // Light inside comes down through the glass.
  const indoors = (p: number[], n: number[]) => (0.16 + 0.5 * smooth(floor + 0.13, lining - 0.085, p[2])) * (0.72 + 0.28 * n[2]);
  const room: Field = (x, y, z) => {
    const g = smax(smax(body(x, y, z) + 0.022, floor - z, 0.05), x - front, 0.05);
    return back === undefined ? g : smax(g, back - x, 0.05);
  };
  half.add(await sculpt({
    field: room, box: [(back ?? d.tail) - 0.075, front + 0.1, 0, d.box[3], floor - 0.06, d.tall + 0.038], cell: 0.02, error: fine ? 0.006 : 0.02, turn: 0.001, kind: 'cabin',
    also: [[(_x, _y, z) => lining - z, 'lining']], holes: (x, y, z) => Math.min(...panes.map((p) => p(x, y, z))) + 0.004, inside: true, shade: indoors,
  }));

  for (const s of seats) {
    const box: Box = [s.x - 0.6, s.x + 0.55, Math.max(0, s.y - s.half - 0.09), s.y + s.half + 0.09, s.z - 0.18, s.z + s.top + 0.3];
    half.add(await sculpt({ field: seat(s), box, cell: fine ? 0.013 : 0.03, error: fine ? 0.0022 : 0.025, turn: 0.003, kind: 'seat', shade: indoors }));
  }

  // The driver's things are drawn where they are in the suv, then moved.
  const moved = (g: Field): Field => (x, y, z) => g(x - dx, y, z - dz);
  const at = ([x0, x1, y0, y1, z0, z1]: Box): Box => [x0 + dx, x1 + dx, y0, y1, z0 + dz, z1 + dz];
  const dash = moved((x, y, z) => {
    const [u, w] = lean(x - 0.66, z - 0.8, -0.16), board = smax(block(u, y, w, 0.25, 1.1, 0.17, 0.06), body(x + dx, y, z + dz) + 0.03, 0.02);
    return fine ? Math.min(board, block(x - 0.05, y, z - 0.5, 0.45, 0.11, 0.13, 0.04)) : board;
  });
  half.add(await sculpt({ field: dash, box: at([-0.45, 0.98, 0, 1.1, 0.36, 1.06]), cell: 0.02, error: fine ? 0.006 : 0.02, turn: 0.002, kind: 'cabin', shade: indoors }));
  if (!fine) return { half, whole };

  const steering = moved((x, y, z) => {
    const a = y - 0.37, [u, w] = lean(x - 0.31, z - 0.955, 0.42), r = Math.hypot(a, w);
    const rim = Math.hypot(r - 0.178, u) - 0.0155, hub = block(u, a, w, 0.022, 0.065, 0.05, 0.02);
    const arms = Math.max(Math.min(Math.abs(w) - 0.018, Math.max(Math.abs(a) - 0.02, w)), Math.abs(u) - 0.01, r - 0.175);
    const column = Math.max(r - 0.035, u - 0.2, -u);
    return smin(Math.min(rim, smin(hub, arms, 0.015)), column, 0.01);
  });
  whole.add(await sculpt({ field: steering, box: at([0.1, 0.56, 0.16, 0.58, 0.74, 1.17]), cell: 0.008, error: 0.004, turn: 0.0005, kind: 'cabin', shade: indoors }));
  const screens = moved((x, y, z) => {
    const [u, w] = lean(x - 0.43, z - 1.0, -0.12);
    return Math.min(block(u, y, w, 0.012, 0.15, 0.08, 0.01), block(x - 0.5, y - 0.37, z - 0.985, 0.07, 0.15, 0.045, 0.03));
  });
  whole.add(await sculpt({ field: screens, box: at([0.36, 0.6, -0.17, 0.55, 0.9, 1.1]), cell: 0.009, error: 0.003, turn: 0.001, kind: 'gloss', shade: indoors }));
  // The inside mirror hangs below the top of the windscreen.
  const high = d.screen.high + 0.165, up = onRoof(model, high, 0, -0.075)[2];
  const glance: Field = (x, y, z) => block(x - high, y, z - up, 0.018, 0.12, 0.034, 0.016);
  whole.add(await sculpt({ field: glance, box: [high - 0.04, high + 0.04, -0.14, 0.14, up - 0.045, up + 0.045], cell: 0.008, error: 0.002, turn: 0.001, kind: 'cabin', shade: indoors }));
  return { half, whole };
}
