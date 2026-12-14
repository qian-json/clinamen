/** The pickup: tall square nose, four-door cab, and an open bed with its own walls. */
import { box, smax, type P2 } from '../curves';
import type { Design } from '../design';
import { bothSides, either, inlay, rows, type Flat } from '../draw';
import { swatchIndex } from '../../swatches';
import { Part } from '../part';
import { block, bar } from '../sculpt';
import type { Field } from '../mesh';

const shoulder: P2[] = [[1.1, -0.003], [1.16, -0.012], [1.22, -0.026], [1.3, -0.047], [1.38, -0.07], [1.45, -0.095]];
/** Where the bed's walls stand, inside, and the height of its floor. */
const BED = { front: -1.6, back: -3.175, half: 0.83, floor: 0.88 }, REAR = -2.134, GAP = -1.512;

/** The room in the bed, less the humps over the wheels. */
const bed: Field = (x, y, z) => {
  const room = block(x - (BED.front + BED.back) / 2, y, z - BED.floor - 1, (BED.front - BED.back) / 2, BED.half, 1, 0.035);
  const hump = block(x - REAR, Math.abs(y) - BED.half, z - BED.floor, 0.44, 0.2, 0.17, 0.06);
  return smax(room, -hump, 0.03);
};

/** A step to climb in by, under the doors. */
async function steps(fine: boolean) {
  const part = new Part(), line = [1.02, 0.96, 0.4, -0.2, -0.8, -1.24, -1.3].map((x, i) => [x, i === 0 || i === 6 ? 0.9 : 0.935, 0.385]);
  part.add(bar({ line, up: line.map(() => [0, 0, 1]), wide: 0.062, tall: 0.026, round: fine ? 12 : 6, kind: 'plastic', shade: 0.6 }));
  for (const x of [0.7, -0.1, -0.95]) {
    const face = (nx: number) => part.quad([[x + nx * 0.03, 0.8, 0.46], [x + nx * 0.03, 0.8, 0.37], [x + nx * 0.03, 0.93, 0.41], [x + nx * 0.03, 0.93, 0.365]], [nx, 0, 0], swatchIndex('under'), [0.2, 0.2, 0.3, 0.3]);
    if (fine) { face(1); face(-1); }
  }
  return { half: part };
}

export const pickup: Design = {
  name: 'pickup',
  box: [-3.52, 2.68, 0, 1.28, 0.2, 2.2],
  axles: [1.546, REAR], tyre: 0.402, arch: 0.462, track: 0.86,
  wheel: { spokes: 6, half: 0.0285, rim: 0.93, wide: 1.06, nuts: 6 },

  lower: [
    // Floor, bumper, then the upright nose.
    [-2.6, 0.5], [-1.5, 0.44], [0, 0.43], [1.3, 0.43], [1.9, 0.43], [2.2, 0.435], [2.36, 0.45], [2.42, 0.475], [2.45, 0.515],
    [2.478, 0.56], [2.492, 0.62], [2.493, 0.7], [2.488, 0.755], [2.465, 0.785], [2.444, 0.805], [2.44, 0.86], [2.442, 0.95], [2.442, 1.04],
    [2.434, 1.11], [2.408, 1.158],
    // Bonnet, beltline and bed rails.
    [2.34, 1.187], [2.2, 1.205], [1.9, 1.23], [1.5, 1.257], [1.1, 1.278], [0.6, 1.295], [0, 1.31], [-0.8, 1.325], [-1.4, 1.338], [-1.8, 1.345],
    [-2.4, 1.35], [-3.0, 1.355], [-3.17, 1.358], [-3.235, 1.35],
    // Tailgate, and the bumper below it.
    [-3.252, 1.31], [-3.25, 1.2], [-3.25, 1.05], [-3.25, 0.9], [-3.254, 0.82], [-3.285, 0.79], [-3.335, 0.776], [-3.354, 0.74],
    [-3.355, 0.67], [-3.35, 0.61], [-3.325, 0.57], [-3.25, 0.55], [-3.0, 0.54],
  ],
  upper: [
    [1.42, 1.1], [1.3, 1.19], [1.12, 1.29], [0.88, 1.43], [0.65, 1.573], [0.47, 1.693], [0.31, 1.795], [0.14, 1.872], [-0.1, 1.917],
    [-0.5, 1.937], [-0.95, 1.94], [-1.22, 1.932], [-1.37, 1.91], [-1.418, 1.86], [-1.425, 1.74], [-1.442, 1.5], [-1.462, 1.3],
    [-1.47, 1.15], [-1.3, 1.05], [0, 1.05], [1.2, 1.05],
  ],
  tall: 1.94, nose: 2.49, tail: -3.25,

  plan: [
    [-3.5, 0.965], [-3.25, 0.985], [-3.0, 0.994], [-2.5, 1.0], [-2.1, 1.001], [-1.5, 0.999], [-1.0, 0.997], [0, 0.997],
    [0.9, 1.0], [1.5, 1.003], [1.9, 0.997], [2.15, 0.978], [2.35, 0.945], [2.6, 0.88],
  ],
  overWheels: [[0.3, -0.1], [0.42, -0.055], [0.5, -0.027], [0.58, -0.012], [0.7, -0.004], [0.88, 0], [1.02, 0.001], ...shoulder],
  overDoors: [
    [0.3, -0.1], [0.42, -0.052], [0.49, -0.029], [0.55, -0.02], [0.62, -0.021], [0.72, -0.0265], [0.84, -0.0245], [0.94, -0.0155], [1.02, -0.005], ...shoulder,
  ],
  doorZone: [-1.62, -1.3, 1.02, 1.36],
  haunch: [[0.014, 0.92, 0.14, 0.5], [0.012, 0.9, 0.14, 0.48]],
  cabin: [
    [1.05, 0.955], [1.2, 0.936], [1.32, 0.917], [1.42, 0.895], [1.52, 0.869], [1.62, 0.838], [1.72, 0.801], [1.82, 0.757], [1.92, 0.706], [2.02, 0.64],
  ],
  cabinPlan: [
    [-1.8, -0.04], [-1.45, -0.026], [-1.1, -0.012], [-0.5, 0], [0.1, -0.003], [0.6, -0.018], [1.0, -0.042], [1.4, -0.08],
  ],
  cabinEdge: 0.1, fold: 0.035,
  bow: { screen: 0.12, back: 0.02, nose: [0.05, 0.03], tail: [0.012, 0.008], bonnet: [0.02, 0.006], roof: 0.026 },
  middle: { body: [-0.6, 1.4], cabin: [-1.0, 0.4] },
  corners: { front: [2.0, 2.42], back: [-3.05, -3.3], edge: 0.05, round: 0.07, sharper: [0.9, 1.15] },
  carve: bed,

  glass: {
    top: [
      [-1.6, 1.79], [-1.3, 1.803], [-0.9, 1.812], [-0.4, 1.813], [-0.02, 1.8], [0.2, 1.742], [0.4, 1.632], [0.62, 1.49], [0.88, 1.33], [1.1, 1.19],
    ],
    belt: [[-1.7, 1.39], [-1.2, 1.386], [-0.6, 1.378], [0, 1.366], [0.4, 1.352], [0.62, 1.325], [0.9, 1.3], [1.15, 1.285]],
    at: 1.4,
    pillars: [{ x: -0.14, lean: 0.06, back: 0.048, ahead: 0.048, round: [0.03, 0.03] }],
    front: 0.84, back: -1.2,
  },
  screen: { pillar: 0.145, low: 1.075, high: 0.32, round: 0.065, frame: [0.122, 1.2, 0.265, 0.055] },
  rearWindow: { outline: [[0, 1.79], [0.6, 1.778], [0.66, 1.62], [0.705, 1.45], [0.5, 1.44], [0, 1.44], [-0.4, 1.44], [-0.4, 1.79]], soft: 0.14, from: -1.25 },

  // The lamps stand at the corners of the nose, with the grille between them.
  head: {
    outline: [[0.645, 0.935], [0.645, 1.1], [0.8, 1.118], [1.02, 1.122], [1.2, 1.128], [1.15, 1.04], [1.06, 0.965], [0.84, 0.93]], soft: 0.1,
    lenses: [[0.75, 1.026, 1.85], [0.9, 1.028, 1.85]],
    day: (lamp) => { const band = inlay(lamp, 0.014, 0.0065); return (t, z) => Math.max(band(t, z), t - 1.0); },
    turn: (lamp) => { const band = inlay(lamp, 0.014, 0.0065); return (t, z) => Math.max(band(t, z), 1.005 - t); },
  },
  rear: {
    outline: [[0.82, 0.9], [0.815, 1.27], [0.87, 1.295], [1.0, 1.295], [1.1, 1.28], [1.1, 0.92], [1.02, 0.88], [0.88, 0.88]], soft: 0.12,
    tail: (lamp) => inlay(lamp, 0.0145, 0.0065),
    far: (lamp) => lamp,
    brake: either(...[0, 1, 2, 3, 4].map((i): Flat => (t, z) => box(t - 0.94, z - 1.245 + i * 0.032, 0.085, 0.009, 0.004))),
    turn: (t, z) => box(t - 0.94, z - 1.06, 0.085, 0.017, 0.005),
    reverse: (t, z) => box(t - 0.94, z - 0.975, 0.085, 0.032, 0.005),
    reach: 0.07,
  },
  highLamp: [-1.3, 1.868, 0.16],
  halos: [
    ...bothSides([
      { lamp: 'head', at: [2.4, 1.028, 0.75], way: 1, size: 1.0 },
      { lamp: 'tail', at: [-3.26, 1.12, 0.9], way: -1, size: 0.55 },
      { lamp: 'brake', at: [-3.26, 1.18, 0.9], way: -1, size: 0.95 },
      { lamp: 'reverse', at: [-3.26, 0.975, 0.9], way: -1, size: 0.45 },
      { lamp: 'right', at: [2.3, 1.06, 0.95], way: 1, size: 0.45 },
      { lamp: 'right', at: [-3.26, 1.06, 0.9], way: -1, size: 0.5 },
    ]),
    { lamp: 'brake', at: [-1.42, 1.868, 0], way: -1, size: 0.5 },
  ],

  grille: {
    outline: [[0, 0.845], [0.56, 0.847], [0.61, 0.9], [0.61, 1.09], [0.56, 1.115], [0, 1.118], [-0.4, 1.118], [-0.4, 0.845]], soft: 0.12,
    bars: either(rows([0.93, 1.03], 0.015), rows([0.88, 0.98, 1.08], 0.004)), bar: 'alloyDark', edge: 'satin',
  },
  intake: { outline: [[0, 0.555], [0.52, 0.556], [0.56, 0.6], [0.54, 0.65], [0, 0.652], [-0.4, 0.652], [-0.4, 0.555]], soft: 0.12, bars: rows([0.588, 0.62], 0.005) },
  patches: [
    { view: 'any', g: (x, y, z) => Math.max(bed(x, y, z) - 0.012, z - 1.325), kind: 'plastic', depth: 0, far: true },
    // Dark bumper ends, a plain dark valance, and fog lamps.
    { view: 'nose', g: (t, z) => box(t - 0.82, z - 0.64, 0.085, 0.045, 0.02), kind: 'housing', depth: 0.004, fine: 0.01 },
    { view: 'nose', g: (_t, z) => z - 0.53, kind: 'plastic', depth: 0, far: true },
    { view: 'any', g: (x, _y, z) => smax(z - 0.803, x + 3.09, 0.06), kind: 'satin', depth: 0, far: true },
    { view: 'tail', g: (t, z) => box(t, z - 1.235, 0.13, 0.036, 0.015), kind: 'gloss', depth: 0.004, far: true, fine: 0.01 },
  ],
  trim: { top: [[-3.4, 0.5], [-2.5, 0.5], [-1.4, 0.475], [1.0, 0.475], [2.0, 0.49], [2.6, 0.49]], arch: 0.036 },
  floor: 0.455,

  bonnet: {
    line: [[0, 2.385], [0.3, 2.385], [0.55, 2.38], [0.72, 2.355], [0.82, 2.28], [0.865, 2.12], [0.885, 1.85], [0.89, 1.5], [0.885, 1.25]],
    close: [[0.85, 1.16], [0.7, 1.165], [0.4, 1.195], [0, 1.205], [-0.4, 1.195], [-0.5, 1.8], [-0.4, 2.385]], low: 1.12,
  },
  doors: {
    front: [[0.4, 1.0], [0.7, 1.005], [0.95, 1.012], [1.15, 1.014], [1.25, 1.0], [1.32, 0.97], [1.42, 0.93]],
    middle: [[0.4, -0.122], [0.8, -0.126], [1.2, -0.13], [1.45, -0.14], [1.9, -0.168]],
    rear: [[0.4, -1.235], [0.8, -1.24], [1.2, -1.245], [1.45, -1.25], [1.9, -1.27]],
    foot: 0.515,
  },
  bumpers: {
    front: [[0.4, 2.05], [0.6, 2.06], [0.7, 2.075], [0.8, 2.1], [0.9, 2.13]], frontTop: 0.8,
    rear: [[0.4, -2.64], [0.6, -2.64], [0.9, -2.64]], rearTop: 0.3,
  },
  gate: {
    line: [[0, 0.832], [0.5, 0.832], [0.7, 0.834], [0.765, 0.85], [0.78, 0.9], [0.782, 1.1], [0.782, 1.3], [0.782, 1.42]],
    close: [[0.78, 1.52], [0.6, 1.56], [0, 1.56], [-0.5, 1.56], [-0.5, 0.832]], ahead: -3.165, top: 1.37, lid: -3.25,
  },
  fuelDoor: [-1.72, 1.0],
  // The cab and the bed are two pieces with daylight between them.
  lines: [
    { g: (x) => x - GAP, on: (_x, y, z) => z > 0.5 && (Math.abs(y) > 0.45 || z > 1.25), half: 0.011 },
    // The bumper sits a little below the nose.
    { g: (_x, _y, z) => z - 0.796, on: (x) => x > 2.06, half: 0.004 },
  ],

  plates: { front: 0.71, rear: 0.685, hollow: 0 },
  handles: { x: [0.01, -1.09], z: 1.1, dish: 0.005 },
  mirror: { at: [0.84, 1.075, 1.46], size: 1.16, tall: 1.32 },
  wipers: { wide: 0.68 },
  aerial: -0.95,
  extras: (_model, fine) => steps(fine),

  inside: {
    driver: [0.2, 0.31], floor: 0.75, lining: 1.8, front: 1.1, back: -1.37,
    seats: [{ x: 0.0, y: 0.4, z: 0.92, half: 0.275, top: 0.62, head: [0.4] }, { x: -0.92, y: 0, z: 0.92, half: 0.72, top: 0.56, head: [0.42] }],
  },
};
