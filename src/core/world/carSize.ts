import { Vector3, Vector4 } from 'three';
import type { Measures } from '../car/types';
import type { Uniforms } from './shade';

/**
 * How big the car on the stage is, as far as light, ground and snow care: two boxes that throw its shadow,
 * where its lamps shine from, and where its tyres touch the road. Everyone holds the same object, so a
 * new car is written once and seen everywhere.
 */
export interface CarSize {
  nose: number;
  tail: number;
  width: number;
  /** Front left, front right, rear left, rear right: forward and to the left of the centre of mass. */
  wheels: [ahead: number, aside: number][];
  /** Half the width of a tyre. */
  tread: number;
  uniforms: Uniforms;
  set(measures: Measures): void;
}

type Needed = Pick<Measures, 'nose' | 'tail' | 'width' | 'tall' | 'axles' | 'track' | 'tyre'> & { halos: Pick<Measures['halos'][number], 'lamp' | 'at'>[] };

/** The SUV a car is when nobody says otherwise. */
const USUAL: Needed = {
  nose: 2.1, tail: -2.42, width: 1.86, tall: 1.56, axles: [1.2, -1.5], track: 0.79, tyre: 0.34,
  halos: [{ lamp: 'head', at: [1.99, 0.79, 0.66] }, { lamp: 'tail', at: [-2.34, 0.93, 0.68] }, { lamp: 'brake', at: [-2.14, 1.45, 0] }],
};

export function makeCarSize(): CarSize {
  const body = new Vector4(), roof = new Vector4(), head = new Vector3(), tail = new Vector3();
  const size: CarSize = {
    nose: 0, tail: 0, width: 0, wheels: [], tread: 0,
    uniforms: { uBody: { value: body }, uRoof: { value: roof }, uHead: { value: head }, uTail: { value: tail } },
    set: (measures) => fill(measures),
  };
  function fill({ nose, tail: end, width, tall, axles: [front, rear], track, tyre, halos }: Needed) {
    size.nose = nose;
    size.tail = end;
    size.width = width;
    size.tread = tyre * 0.3;
    size.wheels = [[front, track], [front, -track], [rear, track], [rear, -track]];
    const at = (lamp: string) => halos.find((h) => h.lamp === lamp)?.at;
    const [hx, hy, hz] = at('head') ?? [nose - 0.1, tall * 0.5, width * 0.35], [tx, ty, tz] = at('tail') ?? [end + 0.08, tall * 0.6, width * 0.37];
    head.set(hx + 0.06, hy, Math.abs(hz));
    tail.set(-tx + 0.01, ty, Math.abs(tz));
    // Middle, half length, half width and top of the part up to the windows, then of the cabin on top of it.
    const belt = Math.max(hy, ty) - 0.06;
    body.set((nose + end) / 2, (nose - end) / 2 - 0.02, width / 2 - 0.08, belt);
    // The roof ends where the high brake lamp sits. On a car with a boot that lamp is lower, and the glass slopes.
    const high = halos.find((h) => h.lamp === 'brake' && h.at[2] === 0 && h.at[1] > tall * 0.85);
    const back = high ? high.at[0] + 0.1 : end + 1, ahead = front - 0.5;
    roof.set((ahead + back) / 2, Math.max(0.4, (ahead - back) / 2), width * 0.37, tall * 0.93);
  }
  fill(USUAL);
  return size;
}
