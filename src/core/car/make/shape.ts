/**
 * The car's body as one smooth distance field. x forward, y left, z up, metres, origin on the
 * ground under the centre of mass. The side view, the plan view and the cross-section are each
 * drawn as curves. The solid is where they overlap, with rounded joins.
 */
import { box, bspline, bump, graph, outlineField, smax, smin, smooth, type P2 } from './curves';

/** Axles, tyre radius, radius of the wheel openings, half the distance between left and right wheels. */
export const FRONT = 1.2, REAR = -1.5, TYRE = 0.34, ARCH = 0.388, TRACK = 0.79;

const lowerSide: P2[] = [
  // Floor, then up the nose: lip, intake, bumper with its step, grille.
  [-1.9, 0.205], [-1.0, 0.2], [0, 0.195], [1.0, 0.195], [1.7, 0.2], [1.94, 0.21], [2.04, 0.222], [2.084, 0.245], [2.088, 0.272],
  [2.072, 0.3], [2.066, 0.36], [2.07, 0.415], [2.086, 0.45], [2.098, 0.49], [2.101, 0.54], [2.098, 0.58], [2.08, 0.606],
  [2.073, 0.65], [2.073, 0.72], [2.07, 0.78], [2.062, 0.83], [2.044, 0.884],
  // Bonnet and beltline.
  [2, 0.918], [1.93, 0.936], [1.8, 0.953], [1.55, 0.98], [1.25, 1.006], [0.9, 1.03], [0.3, 1.04], [-0.6, 1.06], [-1.4, 1.085], [-1.9, 1.098],
  // Tail.
  [-2.2, 1.1], [-2.285, 1.085], [-2.325, 1.04], [-2.345, 0.98], [-2.365, 0.92], [-2.38, 0.85], [-2.386, 0.76], [-2.396, 0.68],
  [-2.418, 0.635], [-2.426, 0.57], [-2.422, 0.46], [-2.405, 0.36], [-2.35, 0.27], [-2.2, 0.22],
];
const upperSide: P2[] = [
  // Windscreen and roof.
  [1.12, 0.93], [0.98, 1.0], [0.8, 1.095], [0.55, 1.235], [0.3, 1.37], [0.1, 1.465], [-0.1, 1.525], [-0.4, 1.556], [-0.8, 1.562],
  [-1.2, 1.55], [-1.6, 1.522], [-1.9, 1.49],
  // Spoiler, rear window, and a floor inside the lower body.
  [-2.06, 1.468], [-2.125, 1.455], [-2.13, 1.435], [-2.06, 1.422], [-2.05, 1.4], [-2.11, 1.29], [-2.2, 1.16], [-2.27, 1.05],
  [-2.28, 0.93], [-2.0, 0.85], [0, 0.85], [1.0, 0.85],
];
const lower = outlineField(bspline(lowerSide, true), -2.75, 2.4, 0, 1.4);
const upper = outlineField(bspline(upperSide, true), -2.75, 2.4, 0.5, 1.8);

/** Half width along the car. */
const plan = graph([
  [-2.6, 0.82], [-2.4, 0.862], [-2.2, 0.886], [-1.95, 0.906], [-1.65, 0.92], [-1.35, 0.922], [-0.9, 0.914], [-0.3, 0.908],
  [0.4, 0.908], [0.9, 0.914], [1.25, 0.918], [1.55, 0.908], [1.8, 0.884], [2.0, 0.85], [2.2, 0.8],
]);
/** How far the side tucks in with height, over the wheels and between them. */
const shoulder: P2[] = [[0.91, -0.012], [0.95, -0.033], [1.0, -0.058], [1.08, -0.105], [1.15, -0.15]];
const overWheels = graph([
  [0.1, -0.1], [0.2, -0.062], [0.28, -0.03], [0.36, -0.012], [0.5, -0.004], [0.65, 0], [0.78, 0.001], [0.85, 0.002], [0.885, 0], ...shoulder,
]);
// The doors lean in towards the bottom, then step out again along one crease from arch to arch.
const overDoors = graph([
  [0.1, -0.1], [0.2, -0.062], [0.28, -0.032], [0.34, -0.015], [0.385, -0.0075], [0.42, -0.0065], [0.436, -0.0085], [0.452, -0.014],
  [0.47, -0.0205], [0.486, -0.0232], [0.51, -0.0235], [0.58, -0.0215], [0.68, -0.0155], [0.78, -0.0075], [0.85, -0.002], [0.885, -0.001], ...shoulder,
]);

/** Half width of the cabin with height, and how it narrows towards the ends. */
export const cabin = graph([
  [0.8, 0.86], [0.95, 0.825], [1.05, 0.797], [1.15, 0.762], [1.25, 0.722], [1.35, 0.677], [1.45, 0.625], [1.55, 0.565], [1.65, 0.5],
]);
export const cabinPlan = graph([
  [-2.5, -0.15], [-2.2, -0.105], [-1.9, -0.07], [-1.5, -0.032], [-1.0, -0.008], [-0.4, 0], [0.1, -0.004], [0.5, -0.022], [0.9, -0.052], [1.2, -0.085],
]);

/** The windscreen and nose are bowed as seen from above: this is how far their edges sit back. */
export const screenBow = (y: number) => 0.13 * (y / 0.7) ** 2;
export const noseBow = (y: number) => {
  const q = (y / 0.8) ** 2;
  return 0.07 * q + 0.035 * q * q;
};
/** Distance walked round the nose or tail from the middle of the car, as seen from above. */
export const roundNose = (x: number, y: number) => Math.abs(y) + 2.085 - x;
export const roundTail = (x: number, y: number) => Math.abs(y) + x + 2.425;

/** Door handles sit over shallow dishes, so fingers fit behind them. */
export const HANDLES = [-0.165, -1.13], HANDLE_HEIGHT = 0.846;
function dish(x: number, z: number) {
  const v = (z - HANDLE_HEIGHT) / 0.038;
  if (Math.abs(v) > 1.8) return 0;
  return 0.0045 * HANDLES.reduce((sum, at) => sum + Math.exp(-(((x - at) / 0.07) ** 4) - v ** 4), 0);
}

function sideWidth(x: number, z: number) {
  const doors = smooth(-1.42, -1.06, x) * (1 - smooth(0.76, 1.12, x));
  const haunch = 0.01 * bump(z, 0.86, 0.1) * bump(x, REAR, 0.6) + 0.006 * bump(z, 0.84, 0.09) * bump(x, FRONT, 0.5);
  return plan(x) - dish(x, z) + haunch + overWheels(z) * (1 - doors) + overDoors(z) * doors;
}

/** The hollow the rear number plate sits in. */
export const PLATE_REAR = 0.757;
const plateHollow = (x: number, y: number, z: number) =>
  x > -2 ? 0 : 0.036 * (1 - smooth(-0.026, 0.006, box(y, z - PLATE_REAR, 0.212, 0.098, 0.03)));

/** Air slots in the corners of the front bumper, deeper towards the middle of the car. */
export const ventDistance = (t: number, z: number) => {
  const low = 0.333 - z, high = z - 0.592, inner = 0.772 + (z - 0.33) * 0.37 - t, outer = t - 0.9 - (z - 0.33) * 0.1;
  return smax(smax(low, high, 0.03), smax(inner, outer, 0.03), 0.04);
};
const vents = (x: number, y: number, z: number) => {
  if (x < 1.7 || z > 0.66) return 0;
  const t = roundNose(x, y);
  return 0.05 * (1 - smooth(-0.04, 0.03, ventDistance(t, z))) * (1 - 0.75 * smooth(0.78, 0.92, t));
};

function lowerBody(x: number, y: number, z: number) {
  const a = Math.abs(y), q = (a / 0.8) ** 2, front = smooth(-0.6, 1.0, x);
  const bow = noseBow(y) * front - (1 - front) * (0.06 * q + 0.03 * q * q);
  const top = smooth(0.62, 0.95, z);
  const d = lower(x + bow, z + top * (0.022 * q + 0.006 * q * q));
  const ends = smooth(1.45, 2.0, x) + smooth(-1.95, -2.35, x);
  return smax(d, a - sideWidth(x, z), 0.055 + ends * 0.15 * (1 - 0.45 * smooth(0.7, 0.95, z))) + plateHollow(x, y, z) + vents(x, y, z);
}

function upperBody(x: number, y: number, z: number) {
  const a = Math.abs(y), q = (a / 0.7) ** 2, front = smooth(-0.9, 0.4, x);
  const d = upper(x + front * screenBow(y) - (1 - front) * 0.075 * q, z + 0.03 * q);
  return smax(d, (a - cabin(z) - cabinPlan(x)) * 0.93, 0.13);
}

export const body = (x: number, y: number, z: number) => smin(lowerBody(x, y, z), upperBody(x, y, z), 0.045);
