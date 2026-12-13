/** Finds where to stand so that a stretch of road fits the free part of the page, from any side. */
import type { Shot } from '../../../core/world';
import type { Room } from '../map/winterMap';

const TURN = Math.PI / 180;

/** A view of the scene in the simulation's metres. The map uses the same numbers, so one can turn into the other. */
export interface Stand {
  x: number;
  y: number;
  distance: number;
  /** Degrees away from looking straight down. */
  tilt: number;
  /** Degrees clockwise from north. */
  bearing: number;
  fov: number;
}

export interface Place { x: number; y: number }

export function fitStand(places: readonly Place[], page: { width: number; height: number }, room: Room, tilt: number, bearing: number, fov: number): Stand {
  const [xs, ys] = [places.map((p) => p.x), places.map((p) => p.y)];
  const stand: Stand = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, distance: 400, tilt, bearing, fov };
  const [t, b] = [tilt * TURN, bearing * TURN];
  const focal = page.height / 2 / Math.tan((fov / 2) * TURN);
  const [w, h] = [Math.max(60, page.width - room.left - room.right), Math.max(60, page.height - room.top - room.bottom)];
  const middle = { x: room.left + w / 2 - page.width / 2, y: room.top + h / 2 - page.height / 2 };
  for (let i = 0; i < 40; i++) {
    let [l, r, up, down] = [Infinity, -Infinity, Infinity, -Infinity];
    let deepest = Infinity;
    for (const p of places) {
      const [east, north] = [p.x - stand.x, p.y - stand.y];
      const along = east * Math.sin(b) + north * Math.cos(b);
      const across = east * Math.cos(b) - north * Math.sin(b);
      const depth = stand.distance + along * Math.sin(t);
      deepest = Math.min(deepest, depth);
      const [px, py] = [(across / Math.max(1, depth)) * focal, (-along * Math.cos(t) / Math.max(1, depth)) * focal];
      [l, r, up, down] = [Math.min(l, px), Math.max(r, px), Math.min(up, py), Math.max(down, py)];
    }
    if (deepest < stand.distance * 0.15) {
      stand.distance *= 1.5;
      continue;
    }
    const [dx, dy] = [(l + r) / 2 - middle.x, (up + down) / 2 - middle.y];
    const across = (dx * stand.distance) / focal;
    const along = (-dy * stand.distance) / focal / Math.cos(t);
    stand.x += (across * Math.cos(b) + along * Math.sin(b)) * 0.8;
    stand.y += (-across * Math.sin(b) + along * Math.cos(b)) * 0.8;
    stand.distance *= Math.max(0.6, Math.min(1.6, Math.max((r - l) / w, (down - up) / h))) ** 0.7;
  }
  return stand;
}

/** Where the camera itself is for a stand, in metres, and how high. */
export function eyeOf({ x, y, distance, tilt, bearing }: Stand): Place & { up: number } {
  const back = Math.sin(tilt * TURN) * distance;
  return { x: x - Math.sin(bearing * TURN) * back, y: y - Math.cos(bearing * TURN) * back, up: Math.cos(tilt * TURN) * distance };
}

/** Says whether something round and upright stands in the way of seeing these spots from there. */
export function blocker(stand: Stand, spots: readonly Place[]): (x: number, y: number, radius: number, tall: number) => boolean {
  const eye = eyeOf(stand);
  const lines = spots.map((spot) => {
    const [dx, dy] = [spot.x - eye.x, spot.y - eye.y];
    const far = Math.hypot(dx, dy);
    return { x: dx / far, y: dy / far, far };
  });
  return (x, y, radius, tall) => {
    const [tx, ty] = [x - eye.x, y - eye.y];
    return lines.some((line) => {
      const along = tx * line.x + ty * line.y;
      return along > 1 && along < line.far - 1 && Math.abs(tx * line.y - ty * line.x) < radius && eye.up * (1 - along / line.far) < tall;
    });
  };
}

/** The stand as a shot for the stage's camera, which measures its view a little differently on narrow pages. */
export function standShot(stand: Stand, page: { width: number; height: number }): Shot {
  const [t, b] = [stand.tilt * TURN, stand.bearing * TURN];
  const narrow = Math.max(1, 0.74 / (page.width / page.height));
  const fov = (2 * Math.atan(Math.tan((stand.fov / 2) * TURN) / narrow)) / TURN;
  return (out) => {
    const back = Math.sin(t) * stand.distance;
    out.look.set(stand.x, 0, -stand.y);
    out.eye.set(stand.x - Math.sin(b) * back, Math.cos(t) * stand.distance, -(stand.y - Math.cos(b) * back));
    out.fov = fov;
  };
}
