import type { CarState, Drive } from '../../../core/sim';
import { focalOf, horizonAt, type Framing, type Shot } from './camera';
import { clamp, mix, type Line } from './line';

export interface Follow {
  back: number;
  up: number;
  /** Metres to the left of the car. */
  side: number;
  /** How far up the road the camera faces, in metres. */
  ahead: number;
  zoom: number;
}

const spot = { x: 0, y: 0, psi: 0 };

function stand(out: Framing, x: number, y: number, yaw: number, back: number, side: number, up: number) {
  out.yaw = yaw;
  out.eye.set(x - Math.cos(yaw) * back - Math.sin(yaw) * side, up, -(y - Math.sin(yaw) * back + Math.cos(yaw) * side));
}

type Size = () => { width: number; height: number };
const isTall = ({ width, height }: { width: number; height: number }): boolean => width < height * 0.9;
/** As high as asked, or a little lower, so that the back of the car never drops out of the bottom of the picture. */
function seat(up: number, back: number, zoom: number, { width, height }: { width: number; height: number }): number {
  return Math.min(up, (0.9 * height * (1 - horizonAt(width, height)) * (back - 2.3)) / (focalOf(width, height) * zoom));
}

/** Behind and above the car, facing a spot up the road, so the bend is in the picture long before the car is in the bend. */
export function follow(line: Line, car: CarState, set: Follow, size: Size): Shot {
  return (out) => {
    const aim = line.at(car.s + set.ahead, 0, spot), yaw = Math.atan2(aim.y - car.y, aim.x - car.x);
    const now = size(), narrow = isTall(now), back = set.back * (narrow ? 0.98 : 1);
    stand(out, car.x, car.y, yaw, back, narrow ? set.side * 0.35 : set.side, seat(set.up * (narrow ? 1.12 : 1), back, set.zoom, now));
    out.zoom = set.zoom;
    out.shift = 0;
  };
}

/**
 * Right behind the car, for the moment it's decided. Still facing up the road, so the car slides out of it in front
 * of you. `lens` above 1 stands farther back with a longer lens: the car stays as big, and the road ahead of it, with
 * everything that was tried, comes closer.
 */
export function close(line: Line, car: CarState, size: Size, lens = 1): Shot {
  let yaw: number | null = null;
  return (out) => {
    const aim = line.at(car.s + 34, 0, spot), want = Math.atan2(aim.y - car.y, aim.x - car.x);
    yaw = yaw === null ? want : yaw + Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)) * 0.06;
    // With the longer lens it looks across from the inside of the bend, so the far edge of the lane lies broadside.
    const now = size(), narrow = isTall(now), aside = (lens - 1) * (line.road.curve.left ? 1 : -1), back = (narrow ? 17 : 15) * lens;
    stand(out, car.x, car.y, yaw, back, (narrow ? 0.4 : 1.2) + aside * (narrow ? 2 : 6), seat((narrow ? 5.4 : 3.9) + (lens - 1) * 0.7, back, lens, now));
    out.zoom = lens;
    out.shift = (narrow ? 0 : 0.04) - aside * (aside > 0 ? 0.3 : 0.12);
  };
}

/** Where the near end of a surveyed stretch sits between the horizon and the bottom of the picture. */
const NEAR = 0.84;

/**
 * High and a little to one side, as close as it can be with a whole stretch of road in view. `far` is where the
 * far end sits, counted the same way as the near end: closer to the horizon means lower down and longer to look at.
 */
export function survey(line: Line, from: number, to: number, side: number, size: Size, far = 0.33): Shot {
  return (out) => {
    const { width, height } = size(), narrow = isTall({ width, height });
    const near = Math.min(from, to) - 4, long = Math.max(34, Math.abs(to - from) + 8);
    const a = line.at(near, 0), b = line.at(near + long, 0), reach = Math.hypot(b.x - a.x, b.y - a.y);
    const yaw = Math.atan2(b.y - a.y, b.x - a.x) - (narrow ? 0.1 : 0.26) * side;
    // A spot at distance d shows up / d below the horizon. Two spots and two heights give the distance and the height.
    const slope = (far * reach) / (1 - far / NEAR), below = height * (1 - horizonAt(width, height));
    const back = slope / NEAR, up = (slope * below) / focalOf(width, height);
    stand(out, a.x, a.y, yaw, back, 0, up);
    out.zoom = 1;
    // Keep the middle of the stretch near the middle of the picture.
    const m = line.at(near + long * 0.45, 0, spot), dx = m.x - out.eye.x, dy = m.y + out.eye.z;
    const deep = dx * Math.cos(yaw) + dy * Math.sin(yaw), left = dy * Math.cos(yaw) - dx * Math.sin(yaw);
    out.shift = ((left / deep) * focalOf(width, height)) / width;
  };
}

/** Low and close, for driving it yourself. */
export function chase(line: Line, car: CarState, size: Size): Shot {
  let yaw: number | null = null;
  return (out) => {
    const aim = line.at(car.s + 26, 0, spot), want = Math.atan2(aim.y - car.y, aim.x - car.x);
    yaw = yaw === null ? want : yaw + Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)) * 0.08;
    stand(out, car.x, car.y, yaw, 14, 0, seat(4.6, 14, 0.9, size()));
    out.zoom = 0.9;
    out.shift = 0;
  };
}

/** The car at any moment of a drive, between its frames too. */
export function moment(drive: Drive, t: number, out: CarState, stride: number): CarState {
  const f = clamp(t / drive.dt, 0, drive.frames - 1), i = Math.floor(f), k = i * stride, j = Math.min(drive.frames - 1, i + 1) * stride, w = f - i, d = drive.data;
  const at = (n: number) => mix(d[k + n], d[j + n], w);
  out.t = t;
  [out.x, out.y, out.psi, out.u, out.v, out.r, out.steer, out.brake, out.gas, out.s, out.n] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(at);
  return out;
}
