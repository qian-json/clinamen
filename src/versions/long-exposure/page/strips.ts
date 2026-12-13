/** The three strips: how fast, how slippery, how tight. */
import type { StripName } from '../story/types';
import { makeStrip, type Strip } from './strip';
import { distance, speed } from './units';
import { surface } from './words';

const SLOWEST = 15, FASTEST = 60, MPH = 0.44704;
const ICIEST = 0.06, DRIEST = 0.8;

/** Grip is pulled by ratio: from 0.06 to 0.12 is as far as from 0.12 to 0.24, because it matters as much. */
const toStrip = Math.log, fromStrip = Math.exp;

export function makeStrips(pull: (name: StripName, value: number) => void, rest: (name: StripName, value: number) => void): Record<StripName, Strip> {
  const speedTicks = Array.from({ length: FASTEST - SLOWEST + 1 }, (_, i) => ({ at: (SLOWEST + i) * MPH, long: (SLOWEST + i) % 5 === 0 }));
  const gripTicks = [...Array(15)].map((_, i) => ({ at: toStrip(0.06 + i * 0.01), long: i === 4 })).concat([...Array(12)].map((_, i) => ({ at: toStrip(0.25 + i * 0.05), long: i % 5 === 1 })));
  const radiusTicks = Array.from({ length: 33 }, (_, i) => ({ at: 40 + i * 5, long: i % 4 === 0 }));

  const grip = makeStrip({
    label: 'Grip', least: toStrip(ICIEST), most: toStrip(DRIEST), ticks: gripTicks, scale: 150, step: 0.06,
    say: (v) => `${surface(fromStrip(v))}, ${fromStrip(v).toFixed(2)}`,
    moved: (v) => pull('grip', fromStrip(v)),
    rested: (v) => rest('grip', fromStrip(v)),
  });
  return {
    speed: makeStrip({
      label: 'Speed', least: SLOWEST * MPH, most: FASTEST * MPH, ticks: speedTicks, scale: 9 / MPH, step: MPH,
      say: speed, moved: (v) => pull('speed', v), rested: (v) => rest('speed', v),
    }),
    // The story thinks in grip, the strip in its logarithm.
    grip: { ...grip, element: grip.element, set: (v) => grip.set(toStrip(v)), get value() { return fromStrip(grip.value); }, get held() { return grip.held; } },
    radius: makeStrip({
      label: 'Curve', least: 40, most: 200, ticks: radiusTicks, scale: 3, step: 2,
      say: (v) => `${distance(v)} radius`, moved: (v) => pull('radius', v), rested: (v) => rest('radius', v),
    }),
  };
}

