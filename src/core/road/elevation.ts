/** Ground height along a road, from the free terrain tiles on AWS. Nice to have, never required. */
import { toUnits, type LatLon } from './geo';
import { fetchBytes, unlessStopped, wasStopped } from './net';
import { HEIGHT_GRAIN, lengthOf, onMap, type RealCurve } from './realCurve';

export const HEIGHT_CREDIT = {
  text: 'Heights: Mapzen terrain tiles. US 3DEP, SRTM and GMTED2010 courtesy of the U.S. Geological Survey. Contains information licensed under the Open Government Licence - Canada.',
  url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
} as const;

/** One pixel is about 14 m here, close to what the ground surveys really measured. */
const ZOOM = 13;
const PIXELS = 256;
const UNITS_PER_PIXEL = (4096 * 2) / PIXELS;
/** Roads are graded smooth. The ground beside them isn't, so blend over this many metres each way. */
const BLEND = 90;
/** About as steep as highways get. Anything above this is a cliff next to the road, not the road. */
const STEEPEST = 0.1;

const kept = new Map<string, Promise<Uint8ClampedArray>>();

function loadHeights(column: number, row: number): Promise<Uint8ClampedArray> {
  const key = `${column}/${row}`;
  let tile = kept.get(key);
  if (!tile) {
    tile = fetchBytes(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${column}/${row}.png`, { timeout: 7000 }).then(async (bytes) => {
      const picture = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const canvas = new OffscreenCanvas(PIXELS, PIXELS);
      const pen = canvas.getContext('2d', { willReadFrequently: true })!;
      pen.drawImage(picture, 0, 0);
      picture.close();
      return pen.getImageData(0, 0, PIXELS, PIXELS).data;
    });
    tile.catch(() => kept.delete(key));
    kept.set(key, tile);
    if (kept.size > 12) kept.delete(kept.keys().next().value!);
  }
  return tile;
}

/** Height above sea level at each spot, in metres. */
export async function heightsAt(spots: readonly LatLon[], signal?: AbortSignal): Promise<number[]> {
  const pixel = async (px: number, py: number) => {
    const data = await loadHeights(Math.floor(px / PIXELS), Math.floor(py / PIXELS));
    const i = ((py % PIXELS) * PIXELS + (px % PIXELS)) * 4;
    return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
  };
  // Stopped all at once. Listening for it at every one of thousands of points takes longer than the rest together.
  return unlessStopped(Promise.all(
    spots.map(async (spot) => {
      const { x, y } = toUnits(spot);
      const [px, py] = [x / UNITS_PER_PIXEL - 0.5, y / UNITS_PER_PIXEL - 0.5];
      const [left, top] = [Math.floor(px), Math.floor(py)];
      const [a, b, c, d] = await Promise.all([pixel(left, top), pixel(left + 1, top), pixel(left, top + 1), pixel(left + 1, top + 1)]);
      const [fx, fy] = [px - left, py - top];
      return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    }),
  ), signal);
}

/** Turns bumpy ground into a drivable road: blended, never too steep, and starting at 0. */
export function gradeRoad(ground: readonly number[], spacing: number): number[] {
  const reach = Math.ceil((BLEND * 2.5) / spacing);
  // The same bell for every point, so it's worked out once.
  const bell = Array.from({ length: 2 * reach + 1 }, (_, j) => Math.exp(-0.5 * (((j - reach) * spacing) / BLEND) ** 2));
  const weight = bell.reduce((sum, g) => sum + g, 0);
  const smooth = ground.map((_, i) => {
    let total = 0;
    for (let k = -reach; k <= reach; k++) total += bell[k + reach] * ground[Math.max(0, Math.min(ground.length - 1, i + k))];
    return total / weight;
  });
  let height = 0;
  return smooth.map((now, i) => {
    const rise = i ? now - smooth[i - 1] : 0;
    height += Math.max(-STEEPEST * spacing, Math.min(STEEPEST * spacing, rise));
    return Math.round(height / HEIGHT_GRAIN) * HEIGHT_GRAIN;
  });
}

/** The same curve with heights. Returns it unchanged when the heights can't be had. */
export async function addHeights(curve: RealCurve, signal?: AbortSignal): Promise<RealCurve> {
  const spots = onMap(curve);
  if (!spots) return curve;
  try {
    const spacing = lengthOf(curve.points) / (curve.points.length - 1);
    return { ...curve, heights: gradeRoad(await heightsAt(spots, signal), spacing) };
  } catch (error) {
    if (wasStopped(error)) throw error;
    return curve;
  }
}
