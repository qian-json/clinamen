import { packState } from '../src/core/sim/car';
import { run } from '../src/core/sim/drive';
import { machineFor } from '../src/core/sim/machine';
import { dreamUp, LINE_SIZE, planHands, stretchFrom } from '../src/core/sim/plan';
import { Random } from '../src/core/sim/random';
import { trackOf } from '../src/core/sim/track';
import { STRIDE, type CarSpec, type CarState, type Drive, type Road, type Setup } from '../src/core/sim/types';

/** Spots on the edge of the car's body, worked out the slow and obvious way. */
function cornersOf(car?: CarSpec): number[][] {
  const side = (car?.width ?? 1.85) / 2;
  const nose = car ? car.wheelbase * (1 - car.frontShare) + (car.length - car.wheelbase) / 2 : 2.1;
  const tail = car ? car.length - nose : 2.4;
  return [nose, -tail, 0].flatMap((along) => [[along, side], [along, -side]]);
}

/** Two roads in a row, about the curve of the second. */
export function joined(first: Road, next: Road): Road {
  const last = first.n - 1;
  const [cos, sin] = [Math.cos(first.psi[last]), Math.sin(first.psi[last])];
  const add = (key: 'x' | 'y' | 'psi' | 'kappa' | 'z', change: (i: number) => number): Float64Array =>
    Float64Array.from([...first[key].slice(0, last), ...next[key].map((_, i) => change(i))]);
  return {
    ...next,
    n: last + next.n,
    x: add('x', (i) => first.x[last] + next.x[i] * cos - next.y[i] * sin),
    y: add('y', (i) => first.y[last] + next.x[i] * sin + next.y[i] * cos),
    psi: add('psi', (i) => first.psi[last] + next.psi[i]),
    kappa: add('kappa', (i) => next.kappa[i]),
    z: add('z', () => 0),
    curve: { ...next.curve, start: next.curve.start + last, end: next.curve.end + last },
  };
}

/** The same road going steadily up or down, by this many metres per metre. */
export function tilted(road: Road, rise: number): Road {
  return { ...road, z: road.z.map((_, i) => i * road.ds * rise) };
}

/**
 * Farthest any part of the body gets from the lane centre line over a whole drive, metres. Shares no
 * code with the engine: plain distances from points on the body to the line between road points.
 */
export function widestReach(road: Road, drive: Drive, car?: CarSpec): number {
  const corners = cornersOf(car);
  let widest = 0;
  const end = road.n - 1;
  for (let k = 0; k < drive.frames; k++) {
    const [x, y, psi] = drive.data.subarray(k * STRIDE);
    const near = Math.floor(drive.data[k * STRIDE + 9] / road.ds);
    for (const [along, across] of corners) {
      const px = x + along * Math.cos(psi) - across * Math.sin(psi);
      const py = y + along * Math.sin(psi) + across * Math.cos(psi);
      const before = (px - road.x[0]) * Math.cos(road.psi[0]) + (py - road.y[0]) * Math.sin(road.psi[0]) < 0;
      const after = (px - road.x[end]) * Math.cos(road.psi[end]) + (py - road.y[end]) * Math.sin(road.psi[end]) > 0;
      if (before || after) continue;
      let closest = Infinity;
      for (let i = Math.max(0, near - 8); i < Math.min(end, near + 10); i++) {
        const dx = road.x[i + 1] - road.x[i];
        const dy = road.y[i + 1] - road.y[i];
        const t = Math.max(0, Math.min(1, ((px - road.x[i]) * dx + (py - road.y[i]) * dy) / (dx * dx + dy * dy)));
        closest = Math.min(closest, Math.hypot(px - road.x[i] - t * dx, py - road.y[i] - t * dy));
      }
      widest = Math.max(widest, closest);
    }
  }
  return widest;
}

/** Highest steady speed around a curve, m/s: grip g has to supply v² / radius. */
export const curveSpeedLimit = (radius: number, grip: number): number => Math.sqrt(grip * 9.81 * radius);

/** Metres to slow from v0 to v1 using all the grip. */
export const brakingDistance = (v0: number, v1: number, grip: number): number => (v0 * v0 - v1 * v1) / (2 * grip * 9.81);

/** Many different good tries from one moment: brake, then use the lane, each in its own way. */
export function attempts(road: Road, start: CarState, setup: Setup, count: number): Drive[] {
  const track = trackOf(road);
  const machine = machineFor(setup.car, setup.surface);
  const stretch = stretchFrom(track, packState(start), setup.grip, machine);
  const random = new Random(99);
  return Array.from({ length: count }, () => {
    const numbers = new Float64Array(LINE_SIZE);
    dreamUp(numbers, road.curve.left ? 1 : -1, setup.grip, random);
    const hands = planHands(track, { kind: 'line', numbers, stretch }, setup.grip, machine);
    return run(road, start, setup, hands, { seconds: Math.max(20, 8 + 1.2 * stretch.seconds), afterClear: 0.5 });
  });
}
