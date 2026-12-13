/** Where the camera stands for each way of looking at a photograph. */
import { Vector3 } from 'three';
import { brakingDistance, curveSpeedLimit, stateAt, type CarState, type Road } from '../../../core/sim';
import { ordinaryOf, type Exposure } from '../exposure/types';
import type { View } from './eye';
import type { Corner } from './fit';

export type Shape = 'wide' | 'tall';

const roadSpot = (road: Road, s: number) => {
  const at = Math.max(0, Math.min(road.n - 1.001, s / road.ds)), i = Math.floor(at), f = at - i;
  const past = Math.min(0, s);
  return {
    x: road.x[i] + (road.x[i + 1] - road.x[i]) * f + Math.cos(road.psi[0]) * past,
    y: road.y[i] + (road.y[i + 1] - road.y[i]) * f + Math.sin(road.psi[0]) * past,
    psi: road.psi[i],
  };
};

/** Where the drive starts, and where the car leaves the road. */
const ends = ({ drive, timing }: Exposure) => ({ begin: stateAt(drive, 0), out: stateAt(drive, timing.end / drive.dt) });

/** Metres of road the camera keeps between itself and the bend, so there's room to drag the car back. */
function room({ road, setup }: Exposure): number {
  return Math.max(30, Math.min(95, brakingDistance(setup.speed, curveSpeedLimit(road.curve.radius, setup.grip), setup.grip)));
}

/** A tripod on a ladder in the middle of the road, some way before the bend, looking at where the car goes off. */
export function photoView(exposure: Exposure, shape: Shape): View {
  const { road } = exposure, { out } = ends(exposure), { left } = road.curve;
  const s = Math.max(road.curve.start - 6, out.s - 22), at = roadSpot(road, s), stand = roadSpot(road, s - 18);
  const far = room(exposure) + 6;
  return {
    at: new Vector3(at.x, 0, -at.y),
    turn: stand.psi + (left ? 0.02 : -0.02),
    tilt: shape === 'wide' ? 0.22 - (far - 36) * 0.0012 : 0.3,
    far: shape === 'wide' ? far : far * 1.12,
    wide: shape === 'wide' ? 38 : 50,
    aside: shape === 'wide' ? (left ? 0.08 : 0.1) : 0,
    above: shape === 'wide' ? -0.02 : -0.06,
  };
}

/** Metres one second climbs. A long drive makes a taller sculpture, though not by as much as it's longer. */
export function climbFor(exposure: Exposure, shape: Shape): number {
  const { begin, out } = ends(exposure);
  return ((shape === 'wide' ? 6.2 : 10.5) * Math.sqrt(Math.max(40, Math.hypot(out.x - begin.x, out.y - begin.y)))) / exposure.timing.end;
}

/** The sculpture seen from the outer side of the road, so the wall of light bends away and shows its whole length. `fit` finds the distance. */
export function sculptureView(exposure: Exposure, shape: Shape): View {
  const { timing, road } = exposure, { left, start } = road.curve, { out } = ends(exposure);
  const back = roadSpot(road, start - 70), turn = Math.atan2(out.y - back.y, out.x - back.x), side = shape === 'wide' ? 1.12 : 0.72;
  const high = climbFor(exposure, shape) * timing.end, middle = roadSpot(road, start - 30);
  return {
    at: new Vector3(middle.x, high * 0.4, -middle.y),
    turn: turn + (left ? side : -side),
    tilt: shape === 'wide' ? 0.27 : 0.24, far: 160, wide: shape === 'wide' ? 34 : 46, aside: 0, above: 0,
  };
}

/** Metres of road before the curve that stay in view at least, so a mark can move back along it before the camera has to. */
const SLACK: Record<Shape, number> = { wide: 120, tall: 75 };
/** Pixels that stay free beside the marks on the edge of the sculpture, for their names. */
const NAMES: Record<Shape, number> = { wide: 250, tall: 168 };
/** Every how many moments a few lines are followed, to see how far the light reaches, and the shares of their way to look at. */
const EVERY = 5, ALONG = [0.12, 0.3, 0.45, 0.6, 0.72];

/**
 * The outermost spots of the sculpture. The same spot always means the same thing, whatever the road, so two lists
 * can be mixed.
 */
export function outline({ road, timing, chance, from, drive, lines, grid }: Exposure, shape: Shape, climb: number): Corner[] {
  const { start } = road.curve, edge = chance.leavesAt === null ? timing.end : (chance.t ?? 0), out: Corner[] = [];
  const ground = (s: number): number => out.push({ ...roadSpot(road, s), high: 0 });
  const riding = (t: number, free = 0): void => {
    const { x, y } = stateAt(drive, t / drive.dt);
    out.push({ x, y, high: climb * t, free });
  };
  for (const s of [Math.min(from, start - SLACK[shape]), start, start + 30, start + 60]) ground(s);
  riding(timing.person, NAMES[shape]);
  riding(edge, NAMES[shape]);
  // A little past the end, because the car's own lights run on up there.
  for (let i = 1; i <= 4; i++) riding(edge + ((timing.end + 0.5 - edge) * i) / 4);
  // The lines themselves: the first ordinary driver and the first pair of perfect hands from every few moments.
  const size = (grid.points + 1) * 4;
  for (let k = 0; k < grid.moments; k += EVERY) {
    for (const i of [0, ordinaryOf(grid.tries)]) {
      for (const share of ALONG) {
        const at = (k * grid.tries + i) * size + Math.round(share * (grid.points - 1)) * 4;
        out.push({ x: lines[at], y: lines[at + 1], high: climb * timing.moments[k] });
      }
    }
  }
  return out;
}

/** Low behind the car, looking where it's going. `lead` is the direction of the road a little way ahead. */
export function chaseView(car: CarState, lead: number, shape: Shape, out: View): View {
  const ahead = 10;
  out.at.set(car.x + Math.cos(lead) * ahead, 1, -(car.y + Math.sin(lead) * ahead));
  out.turn = lead;
  out.tilt = 0.21;
  out.far = ahead + (shape === 'wide' ? 12 : 13);
  out.wide = shape === 'wide' ? 42 : 58;
  out.aside = 0;
  out.above = shape === 'wide' ? -0.01 : -0.02;
  return out;
}

/** High over one spot on the road, with room to tell two lines apart. */
export function craneView({ road }: Exposure, spot: CarState, shape: Shape): View {
  const { left } = road.curve, into = roadSpot(road, spot.s - 12).psi;
  return {
    at: new Vector3(spot.x, 0, -spot.y),
    turn: into + (left ? 0.1 : -0.1),
    tilt: 0.44,
    far: shape === 'wide' ? 46 : 62,
    wide: shape === 'wide' ? 38 : 48,
    aside: shape === 'wide' ? 0.08 : 0,
    above: shape === 'wide' ? 0.02 : -0.04,
  };
}
