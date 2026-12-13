/** Where the map is looking, and how places turn into pixels. */
import { DEEP_ZOOM, MAX_LAT, metresPerUnit, TILE_UNITS, toLatLon, toUnits, type LatLon, type Point } from '../geo';

const WORLD = 2 ** DEEP_ZOOM * TILE_UNITS;
const NORTH = toUnits({ lat: MAX_LAT, lon: 0 }).y;
export const FARTHEST = 3;
export const CLOSEST = 18.5;

export class Camera {
  /** The middle of the view, in map units. */
  x = WORLD / 2;
  y = WORLD / 2;
  zoom = 14;
  width = 1;
  height = 1;

  /** Pixels per map unit. Zoom levels match what other web maps use. */
  get scale(): number {
    return (2 ** this.zoom * 256) / WORLD;
  }

  get metresPerPixel(): number {
    return metresPerUnit(this.centre.lat) / this.scale;
  }

  get centre(): LatLon {
    return toLatLon(this);
  }

  set centre(at: LatLon) {
    ({ x: this.x, y: this.y } = toUnits(at));
    this.keepInside();
  }

  toScreen({ x, y }: Point): Point {
    return { x: (x - this.x) * this.scale + this.width / 2, y: (y - this.y) * this.scale + this.height / 2 };
  }

  fromScreen(px: number, py: number): Point {
    return { x: this.x + (px - this.width / 2) / this.scale, y: this.y + (py - this.height / 2) / this.scale };
  }

  pan(dx: number, dy: number): void {
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.keepInside();
  }

  /** Zooms while keeping whatever is under this pixel in place. */
  zoomAt(change: number, px = this.width / 2, py = this.height / 2): void {
    const held = this.fromScreen(px, py);
    this.zoom = Math.max(FARTHEST, Math.min(CLOSEST, this.zoom + change));
    const now = this.fromScreen(px, py);
    this.x += held.x - now.x;
    this.y += held.y - now.y;
    this.keepInside();
  }

  private keepInside(): void {
    this.x = Math.max(0, Math.min(WORLD - 1, this.x));
    this.y = Math.max(NORTH, Math.min(WORLD - NORTH, this.y));
  }
}
