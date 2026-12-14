/** Soft shade baked into the corners: how much of the sky and surroundings each point can see. */
import type { Field } from './mesh';
import type { Regions } from './regions';
import type { Shape } from './shape';

// Evenly spread directions over a half ball, more of them straight up.
const RAYS = 72;
const rays = Array.from({ length: RAYS }, (_, i) => {
  const z = Math.sqrt(1 - (i + 0.5) / RAYS), r = Math.sqrt(1 - z * z), a = i * 2.39996;
  return [Math.cos(a) * r, Math.sin(a) * r, z];
});

type Ground = (x: number, y: number) => number;

/** Shade on one car, from its body, its wheels and the ground. */
export function shadeOf({ design: d, body, plan }: Shape, { arch }: Regions) {
  const wheel = (x: number, y: number, z: number, axle: number) =>
    Math.max(Math.hypot(x - axle, z - d.tyre) - d.tyre, Math.abs(Math.abs(y) - d.track) - 0.11 * d.wheel.wide);
  const solidCar: Field = (x, y, z) => Math.min(Math.max(body(x, y, z), -arch(x, y, z)), wheel(x, y, z, d.axles[0]), wheel(x, y, z, d.axles[1]));
  const middle = (d.nose + d.tail) / 2, long = (d.nose - d.tail) / 2, wide = plan(d.axles[1]);
  // The ground under and near the car counts as dark.
  const ground: Ground = (x, y) => {
    const out = Math.max(Math.abs(x - middle) - long, Math.abs(y) - wide);
    return out < 0 ? 0.04 : Math.min(1, 0.25 + out * 1.6);
  };
  return (p: ArrayLike<number>, n: ArrayLike<number>) => shadeAt(p, n, solidCar, 1.4, ground);
}

/** Share of light reaching a point, 0 to 1. */
export function shadeAt(p: ArrayLike<number>, n: ArrayLike<number>, field: Field, reach: number, ground: Ground = () => 1) {
  // Two directions along the surface.
  const up = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const cross = (a: ArrayLike<number>, b: ArrayLike<number>) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const raw = cross(up, n), l = Math.hypot(...raw), t = raw.map((v) => v / l), b = cross(n, t);
  let light = 0;
  for (const ray of rays) {
    const [dx, dy, dz] = [0, 1, 2].map((c) => t[c] * ray[0] + b[c] * ray[1] + n[c] * ray[2]);
    let far = 0.012, got = 1;
    while (far < reach) {
      const x = p[0] + dx * far, y = p[1] + dy * far, z = p[2] + dz * far;
      if (z < 0) { got = ground(x, y); break; }
      const d = field(x, y, z);
      if (d < 0.001) { got = Math.min(0.75, far / reach); break; }
      far += Math.max(0.008, d * 0.8);
    }
    light += got;
  }
  return light / RAYS;
}
