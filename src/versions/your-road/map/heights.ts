/** Ground heights for the map, one square at a time, from the free terrain tiles on AWS. */
import { fetchBytes } from '../../../core/road/net';

/** Points along one side of a square. */
export const SIDE = 256;
/** The deepest squares worth asking for. Finer ones hold no more real detail in most places. */
export const DEEPEST = 13;

export async function loadHeights(zoom: number, column: number, row: number): Promise<Float32Array> {
  const bytes = await fetchBytes(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${column}/${row}.png`, { timeout: 8000, tries: 1 });
  const data = await pixels(new Blob([bytes as BlobPart], { type: 'image/png' }), SIDE);
  const heights = new Float32Array(SIDE * SIDE);
  // The sea floor is in there too. A map of roads wants the surface.
  for (let i = 0; i < heights.length; i++) heights[i] = Math.max(-5, data[i * 4] * 256 + data[i * 4 + 1] + data[i * 4 + 2] / 256 - 32768);
  return heights;
}

export async function pixels(picture: Blob, size: number): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(picture, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(bitmap, 0, 0);
  bitmap.close();
  return pen.getImageData(0, 0, size, size).data;
}
