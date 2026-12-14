import { STRIDE, type CarSpec, type Drive, type Road } from '../src/core/sim/types';

/** Spots on the edge of the car's body, worked out the slow and obvious way. */
function cornersOf(car?: CarSpec): number[][] {
  const side = (car?.width ?? 1.85) / 2;
  const nose = car ? car.wheelbase * (1 - car.frontShare) + (car.length - car.wheelbase) / 2 : 2.1;
  const tail = car ? car.length - nose : 2.4;
  return [nose, -tail, 0].flatMap((along) => [[along, side], [along, -side]]);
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

/** Points along a winding road, with some of the wobble real map points have. */
export function windingPoints(next: () => number, count = 24): { x: number; y: number }[] {
  const points = [];
  let x = 0;
  let y = 0;
  let heading = next() * 6;
  let bend = 0;
  for (let i = 0; i < count; i++) {
    points.push({ x: x + next() - 0.5, y: y + next() - 0.5 });
    const gap = 10 + 18 * next();
    bend = Math.max(-1 / 35, Math.min(1 / 35, 0.75 * bend + 0.018 * (next() - 0.5) * 2));
    heading += bend * gap;
    x += gap * Math.cos(heading);
    y += gap * Math.sin(heading);
  }
  return points;
}
