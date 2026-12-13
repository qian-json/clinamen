/**
 * Moving between map positions and metres.
 *
 * Map tiles at zoom 14 split the world into 16,384 squares a side, and each square into 4,096 steps.
 * We count in those steps ("units") everywhere inside the map code, so points from neighbouring tiles
 * line up as whole numbers. One unit is about 45 cm on the ground at the US and Canada border.
 */

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Point {
  x: number;
  y: number;
}

/** The deepest zoom the tile servers have. All the road shapes come from here. */
export const DEEP_ZOOM = 14;
export const TILE_UNITS = 4096;
const WORLD_UNITS = 2 ** DEEP_ZOOM * TILE_UNITS;
const RAD = Math.PI / 180;

/** The map is drawn on this projection, which can't reach the poles. */
export const MAX_LAT = 85;

export function toUnits({ lat, lon }: LatLon): Point {
  const phi = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * RAD;
  return {
    x: ((lon + 180) / 360) * WORLD_UNITS,
    y: (0.5 - Math.asinh(Math.tan(phi)) / (2 * Math.PI)) * WORLD_UNITS,
  };
}

export function toLatLon({ x, y }: Point): LatLon {
  return {
    lat: Math.atan(Math.sinh((0.5 - y / WORLD_UNITS) * 2 * Math.PI)) / RAD,
    lon: (x / WORLD_UNITS) * 360 - 180,
  };
}

/** Metres on the ground for one unit at this latitude. */
export function metresPerUnit(lat: number): number {
  return (40075016.686 * Math.cos(lat * RAD)) / WORLD_UNITS;
}

/**
 * A flat grid in metres around one place, x east and y north. It uses the true, slightly squashed
 * shape of the Earth. Over a few kilometres the error is a few centimetres.
 */
export function flatGrid(origin: LatLon) {
  const squash = 0.00669437999014;
  const sin = Math.sin(origin.lat * RAD);
  const w = Math.sqrt(1 - squash * sin * sin);
  const north = ((6378137 * (1 - squash)) / (w * w * w)) * RAD;
  const east = (6378137 / w) * Math.cos(origin.lat * RAD) * RAD;
  return {
    toMetres: (p: LatLon): Point => ({ x: (p.lon - origin.lon) * east, y: (p.lat - origin.lat) * north }),
    toLatLon: (p: Point): LatLon => ({ lon: origin.lon + p.x / east, lat: origin.lat + p.y / north }),
  };
}
