/**
 * Where one thing stops and the next starts on the body's surface: lamps, glass, doors, trim.
 * Each is a signed distance, negative inside, drawn in the view where it is easiest to draw.
 */
import { box, bspline, graph, outlineDistance, smax, smin, smooth, type P2 } from './curves';
import type { Field } from './mesh';
import {
  ARCH, cabin, cabinPlan, FRONT, HANDLE_HEIGHT, HANDLES, noseBow, PLATE_REAR, REAR, roundNose, roundTail, screenBow, TYRE, ventDistance,
} from './shape';

/** A closed outline. `soft` keeps its sides straight and rounds only the corners. */
function shape(points: P2[], soft?: number) {
  const line = bspline(soft === undefined ? points : corners(points, soft), true, 8);
  const xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return (x: number, y: number) => {
    const far = Math.max(x0 - x, x - x1, y0 - y, y - y1);
    return far > 0.12 ? far : outlineDistance(line, x, y);
  };
}
function corners(p: P2[], soft: number): P2[] {
  const between = (a: P2, b: P2): P2 => [a[0] + (b[0] - a[0]) * soft, a[1] + (b[1] - a[1]) * soft];
  return p.flatMap((b, i) => [between(b, p[(i + p.length - 1) % p.length]), b, between(b, p[(i + 1) % p.length])]);
}

/** Distance to a curve y(x), positive above it. */
function above(points: P2[]) {
  const f = graph(points);
  return (x: number, y: number) => (y - f(x)) / Math.hypot(1, (f(x + 0.004) - f(x - 0.004)) / 0.008);
}

/** Drawn flat, then wrapped round the nose or the tail, or seen from the side. */
const nose = (g: (t: number, z: number) => number): Field => (x, y, z) => (x < 1.4 ? 1.6 - x : g(roundNose(x, y), z));
const tail = (g: (t: number, z: number) => number): Field => (x, y, z) => (x > -1.7 ? x + 1.9 : g(roundTail(x, y), z));
const onSide = (g: (x: number, z: number) => number): Field => (x, y, z) => (Math.abs(y) < 0.45 ? 0.65 - Math.abs(y) : g(x, z));

// Wheel openings, and the dark trim around the bottom of the car.
export const ARCH_TRIM = 0.042;
const fromAxle = (x: number, z: number) => Math.min(Math.hypot(x - FRONT, z - TYRE), Math.hypot(x - REAR, z - TYRE));
export const arch: Field = (x, y, z) => Math.max(fromAxle(x, z) - ARCH, 0.5 - Math.abs(y));
const trimTop = graph([
  [-2.45, 0.4], [-2.3, 0.4], [-2.0, 0.39], [-1.7, 0.34], [-1.1, 0.325], [0.6, 0.325], [1.5, 0.3], [1.8, 0.28], [2.1, 0.276],
]);
export const cladding: Field = (x, y, z) => Math.min(z - trimTop(x), Math.max(fromAxle(x, z) - ARCH - ARCH_TRIM, 0.5 - Math.abs(y)));
export const underside: Field = (_x, _y, z) => z - 0.212;

// Side glass: one curve for the roof line and one for the belt line, which sweeps up to meet it at the back.
const glassTop = above([
  [-2.3, 1.3], [-2.02, 1.388], [-1.72, 1.441], [-1.25, 1.48], [-0.7, 1.492], [-0.3, 1.482], [-0.05, 1.44], [0.15, 1.362], [0.36, 1.247], [0.68, 1.052], [0.9, 0.92],
]);
const belt = above([
  [-2.4, 1.6], [-2.2, 1.49], [-2.06, 1.392], [-1.94, 1.3], [-1.82, 1.229], [-1.68, 1.18], [-1.5, 1.15], [-1.25, 1.132], [-0.9, 1.117],
  [-0.4, 1.101], [0.1, 1.08], [0.5, 1.058], [0.9, 1.03],
]);
const daylight = (x: number, z: number) => smax(glassTop(x, z), -belt(x, z), 0.05);
const pillarB = (x: number, z: number) => x + 0.325 + (z - 1.1) * 0.12;
const pillarC = (x: number, z: number) => x + 1.295 + (z - 1.1) * 0.3;
const EDGE = 0.014;
export const sideGlassFrame = onSide(daylight);
export const frontPane = onSide((x, z) => smax(smax(daylight(x, z) + EDGE, 0.044 - pillarB(x, z), 0.03), x - 0.5, 0.02));
export const rearPane = onSide((x, z) => smax(smax(daylight(x, z) + EDGE, pillarB(x, z) + 0.044, 0.03), 0.03 - pillarC(x, z), 0.03));
export const quarterPane = onSide((x, z) => smax(daylight(x, z) + EDGE, pillarC(x, z) + 0.026, 0.04));

// Windscreen. The pillars keep an even width because the edge follows the side glass.
const screenSide = (x: number, y: number, z: number, pillar: number) => (Math.abs(y) - cabin(z) - cabinPlan(x) + pillar) * 0.9;
const screen = (pillar: number, low: number, high: number, round: number): Field => (x, y, z) => {
  if (x < -0.1 || z < 0.95) return 0.3;
  const back = x + screenBow(y);
  return smax(smax(screenSide(x, y, z, pillar), back - low, round), high - back, round);
};
export const windscreenFrame = screen(0.07, 0.99, 0.085, 0.055);
export const windscreen = screen(0.094, 0.865, 0.135, 0.065);
const rearScreen = shape([[0, 1.412], [0.505, 1.402], [0.565, 1.28], [0.645, 1.095], [0.4, 1.088], [0, 1.085], [-0.4, 1.088], [-0.4, 1.412]], 0.16);
export const rearWindowFrame: Field = (x, y, z) => (x > -1.9 ? 0.3 : rearScreen(Math.abs(y), z));
export const rearWindow: Field = (x, y, z) => rearWindowFrame(x, y, z) + 0.026;
export const roofGlass: Field = (x, y, z) => (z < 1.4 ? 0.3 : box(x + 0.7, y, 0.62, 0.43, 0.06));

// Headlamps.
const lampShape = shape([[0.505, 0.742], [0.505, 0.8], [0.8, 0.822], [1.1, 0.852], [1.34, 0.884], [1.2, 0.812], [1.05, 0.772], [0.8, 0.75]], 0.1);
/** Middle height of the lamp at a distance round the nose, and where its three lenses are. */
export const lampMiddle = (t: number) => 0.779 + (t - 0.55) * 0.075;
export const LENSES = [0.6, 0.705, 0.81];
/** A thin band that follows a lamp's outline just inside its edge. */
const inlay = (g: (t: number, z: number) => number, inset: number, half: number) => (t: number, z: number) => Math.abs(g(t, z) + inset) - half;
const lampBand = inlay(lampShape, 0.012, 0.0048);
export const headlamp = nose(lampShape);
export const daylamp = nose((t, z) => Math.max(lampBand(t, z), z - lampMiddle(t) + 0.006, 0.525 - t, t - 1.02));
export const indicatorFront = nose((t, z) => Math.max(lampBand(t, z), z - lampMiddle(t) + 0.006, 1.024 - t));

// Grille, number plate, intake, corner slots and lip.
const grilleShape = shape([[0, 0.627], [0.4, 0.629], [0.484, 0.735], [0.488, 0.8], [0, 0.806], [-0.4, 0.806], [-0.4, 0.627]], 0.1);
const rows = (heights: number[], half: number) => nose((_t, z) => Math.min(...heights.map((h) => Math.abs(z - h))) - half);
export const grille = nose(grilleShape);
export const grilleEdge = nose(inlay(grilleShape, 0.0045, 0.0045));
export const grilleBars = rows([0.658, 0.687, 0.716, 0.745, 0.774], 0.006);
const intakeShape = shape([[0, 0.302], [0.68, 0.306], [0.615, 0.424], [0, 0.432], [-0.4, 0.432], [-0.4, 0.302]], 0.1);
export const intake = nose(intakeShape);
export const intakeBars = rows([0.334, 0.367, 0.4], 0.0065);
export const vent = nose((t, z) => ventDistance(t, z) + 0.003);
export const lip = nose(shape([[-0.4, 0.224], [0, 0.224], [0.5, 0.226], [0.74, 0.246], [0.82, 0.262], [0.66, 0.273], [0, 0.272], [-0.4, 0.272]], 0.2));

/** A curve that is drawn as a thin line, and the part of the body it is drawn on. */
export interface Line { g: Field; on: (x: number, y: number, z: number) => boolean }
/** Bonnet edge from the middle of the nose to the foot of the windscreen: y, and x before the nose is bowed. */
export const hoodLine: P2[] = [
  [0, 2.068], [0.25, 2.068], [0.48, 2.066], [0.6, 2.056], [0.69, 2.01], [0.745, 1.9], [0.775, 1.7], [0.79, 1.4], [0.795, 1.15], [0.79, 0.98],
];
const hoodShape = shape([...hoodLine, [0.76, 0.925], [0.65, 0.93], [0.4, 0.955], [0, 0.965], [-0.4, 0.955], [-0.5, 1.5], [-0.4, 2.068]]);
export const hood: Line = { g: (x, y) => hoodShape(Math.abs(y), x + noseBow(y)), on: (_x, _y, z) => z > 0.8 };

// Doors. Below the belt they have edges of their own. Above it they run round the window frame at an even distance.
export const frontEdge = graph([[0.25, 0.728], [0.45, 0.731], [0.6, 0.738], [0.75, 0.75], [0.9, 0.757], [1.02, 0.742], [1.1, 0.715], [1.2, 0.68]]);
export const middleEdge = graph([[0.25, -0.298], [0.6, -0.304], [0.9, -0.313], [1.2, -0.321], [1.6, -0.331]]);
/** Height of the bottom of the doors. */
export const DOOR_FOOT = 0.364;
export const rearEdge = graph([
  [0.2, -0.975], [0.36, -0.982], [0.48, -1.0], [0.59, -1.037], [0.69, -1.097], [0.78, -1.176], [0.86, -1.252], [0.95, -1.306],
  [1.05, -1.327], [1.2, -1.34], [1.5, -1.42],
]);
const doorTop = (x: number, z: number) => smin(belt(x, z) + 0.02, daylight(x, z) - 0.021, 0.05);
const bothDoors = (x: number, z: number) =>
  smax(smax(smax(x - frontEdge(z), rearEdge(z) - x, 0.02), DOOR_FOOT - z, 0.08), doorTop(x, z), 0.03);
const sideLine = (g: (x: number, z: number) => number, on: (x: number, z: number) => boolean = () => true): Line => ({
  g: (x, _y, z) => g(x, z), on: (x, y, z) => Math.abs(y) > 0.45 && on(x, z),
});
export const doors = sideLine(bothDoors);
export const doorSplit = sideLine((x, z) => x - middleEdge(z), (x, z) => bothDoors(x, z) < 0.004);

// Where the bumpers meet the wings, from the wheel opening up to the lamp.
const frontSeam = graph([[0.2, 1.628], [0.45, 1.634], [0.56, 1.65], [0.66, 1.68], [0.75, 1.722], [0.84, 1.774], [0.95, 1.84]]);
const rearSeam = graph([[0.2, -1.928], [0.45, -1.936], [0.56, -1.955], [0.66, -1.988], [0.75, -2.026], [0.84, -2.063], [0.95, -2.1]]);
export const frontBumper = sideLine((x, z) => x - frontSeam(z), (x, z) => x > 1.5 && z < 0.86);
export const rearBumper = sideLine((x, z) => x - rearSeam(z), (x, z) => x < -1.8 && z < 0.95);
export const fuelDoor: Line = { g: (x, _y, z) => box(x + 1.64, z - 0.9, 0.085, 0.072, 0.03), on: (_x, y) => y > 0.5 };

// Tail lamps.
const tailShape = shape([
  [0, 0.918], [0.44, 0.917], [0.53, 0.862], [0.8, 0.862], [1.05, 0.884], [1.32, 0.95], [1.15, 0.968], [0.55, 0.966], [0.3, 0.957], [0, 0.955],
  [-0.4, 0.955], [-0.4, 0.918],
], 0.1);
const tailBand = inlay(tailShape, 0.0125, 0.006);
export const taillamp = tail(tailShape);
// One bar across the car that forks to run round each lamp.
const tailBar = (t: number, z: number) => Math.max(Math.abs(z - 0.9365) - 0.0075 - 0.006 * smooth(0.2, 0.36, t), t - 0.45);
export const tailStrip = tail((t, z) => (t < 0.36 ? tailBar(t, z) : Math.min(tailBand(t, z), tailBar(t, z))));
/** The same from far away: the bar, and all of each lamp. */
export const tailGlow = tail((t, z) => (t < 0.43 ? tailBar(t, z) : tailShape(t, z)));
// Five leaning blocks side by side.
export const brakeLamp = tail((t, z) => Math.min(...[0, 1, 2, 3, 4].map((i) => box(t - 0.648 - i * 0.077 - (z - 0.93) * 0.7, z - 0.93, 0.0335, 0.0125, 0.004))));
export const indicatorRear = tail((t, z) => box(t - 0.825, z - 0.8945, 0.085, 0.0085, 0.004));
export const reverseLamp = tail((t, z) => box(t - 0.655, z - 0.8945, 0.058, 0.0085, 0.004));
export const highLamp: Field = (x, y, z) => (x > -2.09 ? 0.2 : box(y, z + 0.03 * (y / 0.7) ** 2 - 1.4465, 0.2, 0.0075, 0.004));

// Tailgate: round the plate, past the lamps, and into the corner of the rear window.
export const gateLine: P2[] = [
  [0, 0.588], [0.36, 0.59], [0.52, 0.604], [0.622, 0.652], [0.668, 0.74], [0.684, 0.84], [0.687, 0.94], [0.68, 1.02], [0.655, 1.085],
];
const gateShape = shape([...gateLine, [0.6, 1.14], [0.5, 1.2], [0, 1.22], [-0.5, 1.2], [-0.5, 0.6]]);
export const tailgate: Line = { g: (_x, y, z) => gateShape(Math.abs(y), z), on: (x, _y, z) => x < -1.95 && z < 1.16 };
export const plateHollow: Field = (x, y, z) => (x > -2 ? 0.3 : box(y, z - PLATE_REAR, 0.24, 0.125, 0.03));
export const handles = onSide((x, z) => Math.min(...HANDLES.map((h) => box(x - h, z - HANDLE_HEIGHT, 0.1, 0.045, 0.02))));
export const reflector = tail((t, z) => box(t - 0.8, z - 0.475, 0.095, 0.011, 0.008));
export const skidRear = tail(shape([[-0.4, 0.258], [0, 0.258], [0.42, 0.26], [0.6, 0.3], [0.66, 0.336], [0.5, 0.34], [0, 0.34], [-0.4, 0.34]], 0.2));
