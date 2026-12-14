/** Fetches shape files, each only when a car of that shape is asked for. Every car on the page shares them. */
import type { BodyShape } from '../cars';
import { unpack, type Shapes } from './unpack';
import hatchHigh from './shapes/hatch-high.bin?url';
import hatchLow from './shapes/hatch-low.bin?url';
import pickupHigh from './shapes/pickup-high.bin?url';
import pickupLow from './shapes/pickup-low.bin?url';
import sedanHigh from './shapes/sedan-high.bin?url';
import sedanLow from './shapes/sedan-low.bin?url';
import suvHigh from './shapes/suv-high.bin?url';
import suvLow from './shapes/suv-low.bin?url';
import vanHigh from './shapes/van-high.bin?url';
import vanLow from './shapes/van-low.bin?url';

export type Level = 'high' | 'low';
const files: Record<BodyShape, Record<Level, string>> = {
  hatch: { high: hatchHigh, low: hatchLow }, sedan: { high: sedanHigh, low: sedanLow }, suv: { high: suvHigh, low: suvLow },
  pickup: { high: pickupHigh, low: pickupLow }, van: { high: vanHigh, low: vanLow },
};
const loading = new Map<string, Promise<Shapes>>();

export function loadShapes(shape: BodyShape, level: Level): Promise<Shapes> {
  const url = files[shape][level];
  let shapes = loading.get(url);
  if (!shapes) {
    shapes = get(url).catch((problem) => {
      // Let the next car try again.
      loading.delete(url);
      throw problem;
    });
    loading.set(url, shapes);
  }
  return shapes;
}

/** Fetch a shape ahead of time, so that changing to it later is instant. */
export async function preloadCar(shape: BodyShape) {
  await Promise.allSettled([loadShapes(shape, 'low'), loadShapes(shape, 'high')]);
}

async function get(url: string) {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) throw new Error(`Could not load the car's shape (${answer.status})`);
  return unpack(answer.body);
}
