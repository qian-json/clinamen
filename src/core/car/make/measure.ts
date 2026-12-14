/** The finished car's real sizes, read off the model. */
import type { Measures } from '../types';
import type { Model } from './model';
import { endAt, onFlank, onRoof } from './place';

const range = (from: number, to: number, steps: number) => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
const tidy = (v: number) => +v.toFixed(4);

export function measure(model: Model): Measures {
  const { design: d } = model, [front, rear] = d.axles, heights = range(d.floor + 0.1, d.glass.belt[0][1] - 0.1, 12);
  const half = Math.max(...range(rear, front, 20).flatMap((x) => heights.map((z) => onFlank(model, x, z))));
  return {
    nose: tidy(Math.max(...heights.map((z) => endAt(model, z, 1)))), tail: tidy(Math.min(...heights.map((z) => endAt(model, z, -1)))),
    width: tidy(half * 2), tall: tidy(Math.max(...range(rear, front, 20).map((x) => onRoof(model, x, 0, 0)[2]))),
    axles: d.axles, track: d.track, tyre: d.tyre, arch: d.arch + d.trim.arch, halos: d.halos,
  };
}
