/**
 * Stretches a modelled car to the size of a real one. First the whole car grows or shrinks evenly, wheels
 * included. What is then still missing goes into the places that can take it: the doors, the parts ahead
 * of and behind the wheels, and everything above them. Around each wheel nothing is bent, so the openings
 * stay round and the wheels sit in their middle.
 */
import { BufferAttribute, BufferGeometry } from 'three';
import type { CarSpec } from '../sim/types';
import type { Measures } from './types';

/** The part of a spec that changes how a car looks. */
export type Size = Pick<CarSpec, 'length' | 'width' | 'tall' | 'wheelbase' | 'frontShare'>;

export interface Fit {
  measures: Measures;
  /** How much the wheels grow. */
  wheel: number;
  /** A copy of part of the body in its new size. */
  bend(g: BufferGeometry): BufferGeometry;
}

/** Nothing is pulled or squeezed further than this, whatever the numbers say. */
const LEAST = 0.3, MOST = 1.7;
const keep = (v: number) => Math.min(MOST, Math.max(LEAST, v));
/** Metres over which stretching fades in next to a wheel. */
const FADE = 0.2;

/** 1 near an axle, 0 where the body may stretch, and how that changes in between. */
function ease(far: number, hold: number, fade: number) {
  const t = Math.min(1, Math.max(0, (far - hold) / fade));
  return 1 - t * t * (3 - 2 * t);
}

/** A map along one axis, given its slope at each spot. `fixed` goes to `to`. */
function bent(slope: (v: number) => number, from: number, until: number, fixed: number, to: number) {
  const steps = 600, step = (until - from) / steps, sums = new Float64Array(steps + 1);
  for (let i = 0; i < steps; i++) sums[i + 1] = sums[i] + slope(from + (i + 0.5) * step) * step;
  const raw = (v: number) => {
    const u = (v - from) / step, i = Math.min(steps - 1, Math.max(0, Math.floor(u)));
    return sums[i] + (sums[i + 1] - sums[i]) * (u - i);
  };
  const shift = to - raw(fixed);
  return (v: number) => raw(v) + shift;
}

export function fitTo(m: Measures, size: Size): Fit {
  const [front, rear] = m.axles, length = m.nose - m.tail;
  const all = Math.sqrt((size.length / length) * (size.tall / m.tall)), side = size.width / m.width;

  // Everything below is in the modelled car's metres, so real lengths are divided by the even growth first.
  const hold = m.arch + 0.02, ends = [m.nose - front, rear - m.tail], fades = ends.map((e) => Math.min(FADE, (e - hold) * 0.8));
  const stiffDoors = 2 * hold + FADE, stiffEnds = 2 * hold + (fades[0] + fades[1]) / 2;
  const doors = keep((size.wheelbase / all - stiffDoors) / (front - rear - stiffDoors));
  const overhang = keep(((size.length - size.wheelbase) / all - stiffEnds) / (ends[0] + ends[1] - stiffEnds));
  const along = (x: number) => {
    const near = x > (front + rear) / 2 ? front : rear, outside = near === front ? x > front : x < rear;
    const w = ease(Math.abs(x - near), hold, outside ? fades[near === front ? 0 : 1] : FADE);
    return w + (1 - w) * (outside ? overhang : doors);
  };
  const low = m.tyre + m.arch, lift = 0.12, above = keep((size.tall / all - low - lift / 2) / (m.tall - low - lift / 2));
  const upward = (z: number) => { const w = ease(z, low, lift); return w + (1 - w) * above; };

  const x = bent(along, m.tail - 0.4, m.nose + 0.4, front, (size.wheelbase * (1 - size.frontShare)) / all);
  const y = bent(upward, 0, m.tall + 0.4, 0, 0);
  return {
    wheel: all,
    measures: {
      nose: x(m.nose) * all, tail: x(m.tail) * all, width: m.width * side, tall: y(m.tall) * all,
      axles: [x(front) * all, x(rear) * all], track: m.track * side, tyre: m.tyre * all, arch: m.arch * all,
      halos: m.halos.map((h) => ({ ...h, at: [x(h.at[0]) * all, y(h.at[1]) * all, h.at[2] * side], size: h.size * all })),
    },
    bend(g) {
      const from = g.attributes.position, pos = new Float32Array(from.array), nor = new Float32Array(g.attributes.normal.array);
      for (let i = 0; i < pos.length; i += 3) {
        // A surface turns the opposite way to how its points move.
        const a = nor[i] / along(pos[i]), b = nor[i + 1] / upward(pos[i + 1]), c = (nor[i + 2] / side) * all, l = Math.hypot(a, b, c) || 1;
        nor[i] = a / l;
        nor[i + 1] = b / l;
        nor[i + 2] = c / l;
        pos[i] = x(pos[i]) * all;
        pos[i + 1] = y(pos[i + 1]) * all;
        pos[i + 2] *= side;
      }
      const next = new BufferGeometry();
      next.setAttribute('position', new BufferAttribute(pos, 3));
      next.setAttribute('normal', new BufferAttribute(nor, 3));
      // The rest is the same, but every geometry frees its own buffers.
      next.setAttribute('uv', new BufferAttribute(g.attributes.uv.array, 2));
      next.setAttribute('ao', new BufferAttribute(g.attributes.ao.array, 1, true));
      if (g.index) next.setIndex(new BufferAttribute(g.index.array, 1));
      next.computeBoundingSphere();
      return next;
    },
  };
}

/** The modelled car just as it is. */
export const asModelled = (measures: Measures): Fit => ({ measures, wheel: 1, bend: (g) => g });

/** The size a modelled car has by itself. */
export const sizeOf = ({ nose, tail, width, tall, axles: [front, rear] }: Measures): Size =>
  ({ length: nose - tail, width, tall, wheelbase: front - rear, frontShare: -rear / (front - rear) });
