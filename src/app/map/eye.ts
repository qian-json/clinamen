/** Where the map's camera is. Everything is measured from the spot it looks at, so numbers stay small anywhere on Earth. */
import { PerspectiveCamera, Vector3 } from 'three';
import { metresPerUnit, toLatLon, type Point } from '../../core/road/geo';

const TURN = Math.PI / 180;
/** Metres per CSS pixel at zoom 0 on the equator, the same zoom levels other web maps use. */
const ZOOM_ZERO = 40075016.686 / 256;

/** A whole camera position as plain numbers, so it can be kept, compared and blended. */
export interface Pose {
  /** The spot on the ground it looks at, in map units. */
  x: number;
  y: number;
  /** Metres from the eye to that spot. */
  distance: number;
  /** Degrees away from looking straight down. */
  tilt: number;
  /** Compass direction the view faces, in degrees clockwise from north. */
  bearing: number;
  /** Height of the picture's view, in degrees. */
  fov: number;
}

export class Eye {
  readonly camera = new PerspectiveCamera(30, 1, 1, 1e5);
  pose: Pose = { x: 0, y: 0, distance: 1e4, tilt: 46, bearing: 0, fov: 30 };
  /** Height of the ground at the spot looked at, in metres above the sea, as drawn. */
  ground = 0;
  width = 1;
  height = 1;

  private readonly ray = new Vector3();

  get lat(): number {
    return toLatLon(this.pose).lat;
  }

  /** Metres on the ground per map unit, here. */
  get unit(): number {
    return metresPerUnit(this.lat);
  }

  /** Metres per CSS pixel in the middle of the picture. */
  get metresPerPixel(): number {
    return (2 * this.pose.distance * Math.tan((this.pose.fov / 2) * TURN)) / this.height;
  }

  get zoom(): number {
    return Math.log2((ZOOM_ZERO * Math.cos(this.lat * TURN)) / this.metresPerPixel);
  }

  /** How far back to stand for a zoom level at some place. */
  distanceFor(zoom: number, lat = this.lat, fov = this.pose.fov): number {
    const metresPerPixel = (ZOOM_ZERO * Math.cos(lat * TURN)) / 2 ** zoom;
    return (metresPerPixel * this.height) / (2 * Math.tan((fov / 2) * TURN));
  }

  /** Puts the three.js camera where the pose says. The looked-at spot is at 0, 0 on the ground. */
  place(): void {
    const { distance, tilt, bearing, fov } = this.pose;
    const { camera } = this;
    const [t, b] = [tilt * TURN, bearing * TURN];
    const back = Math.sin(t) * distance;
    camera.position.set(-Math.sin(b) * back, this.ground + Math.cos(t) * distance, Math.cos(b) * back);
    camera.up.set(Math.sin(b), 0.0001, -Math.cos(b));
    if (tilt > 1) camera.up.set(0, 1, 0);
    camera.lookAt(0, this.ground, 0);
    camera.fov = fov;
    camera.aspect = this.width / this.height;
    camera.near = distance * 0.02;
    camera.far = distance * 12;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  /** The spot on flat ground under a pixel, in metres east and south of the middle. Null above the horizon. */
  groundAt(px: number, py: number, height = this.ground): Point | null {
    const { camera, ray } = this;
    ray.set((px / this.width) * 2 - 1, 1 - (py / this.height) * 2, 0.5).unproject(camera).sub(camera.position);
    if (ray.y > -1e-6) return null;
    const reach = (height - camera.position.y) / ray.y;
    return { x: camera.position.x + ray.x * reach, y: camera.position.z + ray.z * reach };
  }

  /** Where a spot lands in the picture. `out.w` is 0 or less behind the camera. */
  toPage(x: number, y: number, height: number, out: { x: number; y: number; w: number }): void {
    const { ray, camera } = this;
    ray.set((x - this.pose.x) * this.unit, height, (y - this.pose.y) * this.unit).applyMatrix4(camera.matrixWorldInverse);
    out.w = -ray.z;
    ray.applyMatrix4(camera.projectionMatrix);
    out.x = (ray.x * 0.5 + 0.5) * this.width;
    out.y = (0.5 - ray.y * 0.5) * this.height;
  }

  /**
   * Can a square of ground be in view, going by its middle in metres east and south, and its side? The view is narrow close by
   * and wide far off, so a box around it has a lot in its near corners that nobody sees.
   */
  sees(east: number, south: number, side: number): boolean {
    const { distance, tilt, bearing, fov } = this.pose;
    const [turn, lean, around] = [bearing * TURN, tilt * TURN, side * Math.SQRT1_2];
    const ahead = Math.max(0, east * Math.sin(turn) - south * Math.cos(turn) + Math.sin(lean) * distance + around);
    const aside = Math.abs(east * Math.cos(turn) + south * Math.sin(turn));
    return aside < Math.tan((fov / 2) * TURN) * (this.width / this.height) * Math.hypot(ahead, Math.cos(lean) * distance) + around;
  }

  /** Keeps whatever is under one pixel under another one, as if the land were being dragged. */
  drag(fromX: number, fromY: number, toX: number, toY: number): void {
    // Near the top of the picture a pixel covers a lot of land, so grab no farther up than this.
    const top = this.height * 0.14;
    const a = this.groundAt(fromX, Math.max(top, fromY));
    const b = this.groundAt(toX, Math.max(top, toY));
    if (a && b) this.shift(a.x - b.x, a.y - b.y);
  }

  /** Moves by metres east and south. */
  shift(east: number, south: number): void {
    this.pose.x += east / this.unit;
    this.pose.y += south / this.unit;
  }

  /** Zooms around a pixel. */
  zoomAt(change: number, px: number, py: number, least: number, most: number): void {
    const to = Math.max(least, Math.min(most, this.zoom + change));
    const by = 2 ** (this.zoom - to);
    const held = this.groundAt(px, Math.max(this.height * 0.14, py));
    this.pose.distance *= by;
    if (held) this.shift(held.x * (1 - by), held.y * (1 - by));
  }
}

const turnTo = (from: number, to: number) => from + (((((to - from) % 360) + 540) % 360) - 180);

/** Starts and ends gently. */
export const gentle = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** A flight from one pose to another. Moving over the land keeps pace with getting closer, so the spot it heads for stays put. */
export function flight(from: Pose, to: Pose, part: number): Pose {
  const closer = to.distance / from.distance;
  return between(from, to, part, Math.abs(Math.log(closer)) > 0.2 ? (closer ** part - 1) / (closer - 1) : part);
}

/** Part way between two poses. Distance is blended as a ratio, so zooming feels steady. */
function between(a: Pose, b: Pose, t: number, travel = t): Pose {
  const mix = (p: number, q: number, k = t) => p + (q - p) * k;
  return {
    x: mix(a.x, b.x, travel),
    y: mix(a.y, b.y, travel),
    distance: Math.exp(mix(Math.log(a.distance), Math.log(b.distance))),
    tilt: mix(a.tilt, b.tilt),
    bearing: mix(a.bearing, turnTo(a.bearing, b.bearing)),
    fov: mix(a.fov, b.fov),
  };
}
