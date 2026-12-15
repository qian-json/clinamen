/** Where a spot on the road is, and a drive at any moment, also between two of its stored ones. */
import { F, stateAt, STRIDE, type CarState, type Drive, type Road } from '../../core/sim';
import { edgesAt, usualEdges } from '../../core/world/ground/edges';

/** A spot along the road, `n` metres left of the middle of your lane, and the way the road runs there. */
export function pointOn({ x, y, psi, ds, n: count }: Road, s: number, n = 0): { x: number; y: number; psi: number } {
  const at = Math.max(0, Math.min(count - 1.001, s / ds));
  const k = Math.floor(at);
  const part = at - k;
  const way = psi[k] + (psi[k + 1] - psi[k]) * part;
  return { x: x[k] + (x[k + 1] - x[k]) * part - Math.sin(way) * n, y: y[k] + (y[k + 1] - y[k]) * part + Math.cos(way) * n, psi: way };
}

/** The paved edges of the road, in metres left of the middle of your lane. The other lane is on your left, or on your right where people drive on the left. */
export interface Paved { right: number; left: number }
/** At a distance along the road, because tight bends are wider. Without one it's the usual width. */
export const pavedOn = (road: Road, leftHand: boolean, s?: number): Paved => (s === undefined ? usualEdges(road.lane, leftHand) : edgesAt(road, leftHand, s));

const SMOOTH = ['x', 'y', 'psi', 'u', 'v', 'r', 'steer', 's', 'n'] as const;

/** A drive between two of its frames, so 50 frames a second still look smooth on a faster screen. */
export function momentOf(drive: Drive, seconds: number): CarState {
  const at = Math.max(0, Math.min(drive.frames - 1, seconds / drive.dt));
  const k = Math.min(drive.frames - 1, Math.floor(at));
  const state = stateAt(drive, k);
  const part = at - k;
  if (part > 0 && k + 1 < drive.frames) {
    const [a, b] = [k * STRIDE, (k + 1) * STRIDE];
    for (const name of SMOOTH) state[name] = drive.data[a + F[name]] + (drive.data[b + F[name]] - drive.data[a + F[name]]) * part;
  }
  state.t = Math.min(seconds, (drive.frames - 1) * drive.dt);
  return state;
}

/** Lets a car someone drives use the other lane's paving, as far as it's drawn. Once for each road. */
export function paveAcross(road: Road, leftHand: boolean): Road {
  if (road.across) return road;
  const reach = Float64Array.from({ length: road.n }, (_, i) => {
    const edges = edgesAt(road, leftHand, i * road.ds);
    return leftHand ? -edges.right : edges.left;
  });
  road.across = { side: leftHand ? -1 : 1, reach };
  return road;
}
