/** What you see through the glass: lining, seats, dashboard and steering wheel. */
import { smax, smin, smooth } from './curves';
import type { Field } from './mesh';
import { Part } from './part';
import * as R from './regions';
import { block, lean, sculpt } from './sculpt';
import { body } from './shape';

/** Light inside comes down through the glass. */
const indoors = (p: number[], n: number[]) => (0.16 + 0.5 * smooth(0.55, 1.35, p[2])) * (0.72 + 0.28 * n[2]);

interface Seat { x: number; y: number; half: number; top: number; /** How far from the middle the headrests are. */ head: number }
const FRONT_SEAT: Seat = { x: -0.2, y: 0.36, half: 0.255, top: 0.6, head: 0.36 };
const REAR_SEAT: Seat = { x: -1.13, y: 0, half: 0.66, top: 0.52, head: 0.37 };

const seat = ({ x: x0, y: y0, half, top, head }: Seat): Field => (x, y, z) => {
  const a = y - y0, [u, w] = lean(x - x0 + 0.17, z - 0.6, -0.33), [cu, cw] = lean(x - x0 - 0.1, z - 0.6, 0.12);
  const narrow = 0.06 * smooth(0.28, top + 0.05, w), curl = 0.035 * Math.min(1, (a / half) ** 2) ** 2;
  const back = block(u - curl, a, w - top / 2, 0.062 + 0.02 * smooth(top, 0, w), half - narrow, top / 2 + 0.04, 0.06);
  const base = block(cu, a, cw - curl * 0.6, 0.27, half, 0.08, 0.065);
  const b = Math.abs(y) - head, rest = block(u - 0.018 + 0.02 * (b / 0.12) ** 2, b, w - top - 0.125, 0.048, 0.128, 0.078, 0.047);
  const posts = Math.max(Math.hypot(u, Math.abs(b) - 0.05) - 0.008, Math.abs(w - top - 0.05) - 0.05);
  return Math.min(smin(back, base, 0.05), rest, posts);
};

/** Left half, and the things that only the driver has. */
export async function cabin(fine: boolean) {
  const half = new Part(), whole = new Part();
  const room: Field = (x, y, z) => smax(smax(body(x, y, z) + 0.022, 0.42 - z, 0.05), x - 0.9, 0.05);
  const panes = [R.frontPane, R.rearPane, R.quarterPane, R.windscreen, R.rearWindow];
  half.add(await sculpt({
    field: room, box: [-2.5, 1.0, 0, 1.0, 0.36, 1.6], cell: 0.02, error: fine ? 0.006 : 0.02, turn: 0.001, kind: 'cabin',
    also: [[(_x, _y, z) => 1.435 - z, 'lining']], holes: (x, y, z) => Math.min(...panes.map((p) => p(x, y, z))) + 0.004, inside: true, shade: indoors,
  }));

  const front = seat(FRONT_SEAT), rear = seat(REAR_SEAT);
  const seats: [Field, [number, number, number, number, number, number]][] = [
    [front, [-0.75, 0.35, 0.02, 0.7, 0.42, 1.46]], [rear, [-1.75, -0.7, 0, 0.75, 0.42, 1.42]],
  ];
  for (const [field, box] of seats) {
    half.add(await sculpt({ field, box, cell: fine ? 0.013 : 0.03, error: fine ? 0.0022 : 0.025, turn: 0.003, kind: 'seat', shade: indoors }));
  }

  const dash: Field = (x, y, z) => {
    const [u, w] = lean(x - 0.66, z - 0.8, -0.16), board = smax(block(u, y, w, 0.25, 0.85, 0.17, 0.06), body(x, y, z) + 0.03, 0.02);
    return fine ? Math.min(board, block(x - 0.05, y, z - 0.5, 0.45, 0.11, 0.13, 0.04)) : board;
  };
  half.add(await sculpt({ field: dash, box: [-0.45, 0.98, 0, 0.9, 0.42, 1.06], cell: 0.02, error: fine ? 0.006 : 0.02, turn: 0.002, kind: 'cabin', shade: indoors }));
  if (!fine) return { half, whole };

  const steering: Field = (x, y, z) => {
    const a = y - 0.37, [u, w] = lean(x - 0.31, z - 0.955, 0.42), r = Math.hypot(a, w);
    const rim = Math.hypot(r - 0.178, u) - 0.0155, hub = block(u, a, w, 0.022, 0.065, 0.05, 0.02);
    const arms = Math.max(Math.min(Math.abs(w) - 0.018, Math.max(Math.abs(a) - 0.02, w)), Math.abs(u) - 0.01, r - 0.175);
    const column = Math.max(r - 0.035, u - 0.2, -u);
    return smin(Math.min(rim, smin(hub, arms, 0.015)), column, 0.01);
  };
  whole.add(await sculpt({ field: steering, box: [0.1, 0.56, 0.16, 0.58, 0.74, 1.17], cell: 0.008, error: 0.004, turn: 0.0005, kind: 'cabin', shade: indoors }));
  const screens: Field = (x, y, z) => {
    const [u, w] = lean(x - 0.43, z - 1.0, -0.12);
    return Math.min(block(u, y, w, 0.012, 0.15, 0.08, 0.01), block(x - 0.5, y - 0.37, z - 0.985, 0.07, 0.15, 0.045, 0.03));
  };
  whole.add(await sculpt({ field: screens, box: [0.36, 0.6, -0.17, 0.55, 0.9, 1.1], cell: 0.009, error: 0.003, turn: 0.001, kind: 'gloss', shade: indoors }));
  const glance: Field = (x, y, z) => block(x - 0.3, y, z - 1.315, 0.018, 0.12, 0.034, 0.016);
  whole.add(await sculpt({ field: glance, box: [0.26, 0.34, -0.14, 0.14, 1.27, 1.36], cell: 0.008, error: 0.002, turn: 0.001, kind: 'cabin', shade: indoors }));
  return { half, whole };
}
