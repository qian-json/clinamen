import { describe, expect, it } from 'vitest';
import { findCurves, iceLimit, rankTraps } from '../src/core/road/curves';
import type { Point } from '../src/core/road/geo';
import { smooth } from '../src/core/road/smooth';

/** The same "random" numbers every run. */
function noise(seed: number) {
  let state = seed;
  const next = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  return (size: number) => Math.sqrt(-2 * Math.log(next() + 1e-9)) * Math.cos(2 * Math.PI * next()) * size;
}

/** A straight, a perfect arc, and another straight, mapped with a point every `gap` metres. */
function mappedCurve(radius: number, degrees: number, gap: number, wobble = 0, seed = 1): Point[] {
  const turned = (degrees * Math.PI) / 180;
  const jitter = noise(seed);
  const points: Point[] = [-300, -200, -100, -40, -15].map((x) => ({ x, y: 0 }));
  for (let a = 0; a < turned; a += gap / radius) points.push({ x: radius * Math.sin(a), y: radius * (1 - Math.cos(a)) });
  for (const s of [0, 15, 40, 100, 200]) {
    points.push({ x: radius * Math.sin(turned) + s * Math.cos(turned), y: radius * (1 - Math.cos(turned)) + s * Math.sin(turned) });
  }
  return points.map((p) => ({ x: p.x + jitter(wobble), y: p.y + jitter(wobble) }));
}

const middleValue = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

describe('smoothing', () => {
  it.each([15, 40, 80, 200])('keeps the radius of a noisy circle of %i m', (radius) => {
    const found = [1, 2, 3, 4, 5, 6, 7].map((seed) => {
      const jitter = noise(seed);
      const count = Math.max(12, Math.round((2 * Math.PI * radius) / 15));
      const circle = Array.from({ length: count }, (_, i) => {
        const a = (i / count) * 1.9 * Math.PI;
        return { x: radius * Math.cos(a) + jitter(0.3), y: radius * Math.sin(a) + jitter(0.3) };
      });
      const { kappa } = smooth(circle);
      const inner = kappa.slice(Math.floor(kappa.length * 0.15), Math.ceil(kappa.length * 0.85));
      return inner.length / inner.reduce((sum, k) => sum + k, 0);
    });
    for (const r of found) expect(Math.abs(r / radius - 1)).toBeLessThan(0.05);
    expect(Math.abs(middleValue(found) / radius - 1)).toBeLessThan(0.02);
  });

  it('keeps a straight road straight', () => {
    const line = smooth([{ x: 0, y: 0 }, { x: 90, y: 90 }, { x: 400, y: 400 }]);
    expect(Math.max(...line.kappa.map(Math.abs))).toBeLessThan(1e-6);
  });

  it('copes with doubled points and very short roads', () => {
    expect(smooth([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 }]).x.length).toBeGreaterThan(1);
    expect(() => smooth([{ x: 1, y: 1 }, { x: 1, y: 1 }])).toThrow();
  });
});

describe('finding curves', () => {
  it.each([[25, 90, 7], [80, 60, 18], [150, 45, 25]])('finds one %i m curve of %i degrees, in the right place', (radius, degrees, gap) => {
    const radii: number[] = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const curves = findCurves(smooth(mappedCurve(radius, degrees, gap, 0.3, seed)));
      expect(curves).toHaveLength(1);
      expect(curves[0].left).toBe(true);
      // The eased ends fall outside the curve, so the angle reads a few degrees low.
      expect(Math.abs(curves[0].angle - degrees)).toBeLessThan(10);
      expect(Math.abs(curves[0].start - 300)).toBeLessThan(12);
      radii.push(curves[0].radius);
    }
    expect(Math.abs(middleValue(radii) / radius - 1)).toBeLessThan(0.07);
  });

  it.each([[20, 25, 0.15], [40, 25, 0.04], [80, 25, 0.04], [20, 45, 0.04], [40, 45, 0.04], [80, 45, 0.04]])('gets a short bend right: %i m, %i degrees', (radius, degrees, off) => {
    const [curve, ...others] = findCurves(smooth(mappedCurve(radius, degrees, (radius * degrees * Math.PI) / 180 / Math.max(2, Math.round((radius * degrees * Math.PI) / 900)))));
    expect(others).toEqual([]);
    expect(Math.abs(curve.radius / radius - 1)).toBeLessThan(off);
    expect(Math.abs(curve.start - 300)).toBeLessThan(5);
  });

  it.each([[40, 45], [80, 25], [80, 45]])('is right on average for a short bend on a rough map: %i m, %i degrees', (radius, degrees) => {
    const radii = Array.from({ length: 41 }, (_, i) => findCurves(smooth(mappedCurve(radius, degrees, 8, 0.2, i + 1)))[0].radius);
    expect(Math.abs(middleValue(radii) / radius - 1)).toBeLessThan(0.1);
  });

  it('reads a long curve drawn with a few far-apart points as one curve', () => {
    const curves = findCurves(smooth(mappedCurve(240, 50, 45)));
    expect(curves).toHaveLength(1);
    expect(Math.abs(curves[0].radius / 240 - 1)).toBeLessThan(0.1);
  });

  it('stays on the map over a long twisty road', () => {
    const jitter = noise(4);
    const road = Array.from({ length: 250 }, (_, i) => ({ x: i * 12 + jitter(0.3), y: 60 * Math.sin(i / 9) + 25 * Math.sin(i / 3.7) + jitter(0.3) }));
    const { x, y, mapX, mapY } = smooth(road);
    const away = Array.from(x, (_, i) => Math.hypot(x[i] - mapX[i], y[i] - mapY[i]));
    expect(Math.max(...away)).toBeLessThan(2.5);
  });

  it('keeps the two halves of an S apart', () => {
    const first = mappedCurve(60, 70, 12);
    const end = first[first.length - 1];
    const heading = (70 * Math.PI) / 180;
    const second = mappedCurve(60, 70, 12).slice(5).map(({ x, y }) => ({
      x: end.x + x * Math.cos(heading) + y * Math.sin(heading),
      y: end.y + x * Math.sin(heading) - y * Math.cos(heading),
    }));
    expect(findCurves(smooth([...first.slice(0, -1), ...second])).map((c) => c.left)).toEqual([true, false]);
  });
});

describe('ranking', () => {
  const curve = (start: number, radius: number, angle = 60) => ({ start, end: start + (radius * angle * Math.PI) / 180, radius, angle, left: true });

  it('puts the medium bend after a long straight above the gentle one', () => {
    const [worst] = rankTraps([curve(400, 450, 30), curve(1400, 110)], 2200, { usual: 24 });
    expect(worst.radius).toBe(110);
  });

  it('knows you arrive slowly right after a tight bend', () => {
    const traps = rankTraps([curve(500, 20, 120), curve(560, 90)], 1500, { usual: 24, oneWay: true });
    expect(traps.find((t) => t.radius === 90)!.arrival).toBeLessThan(16);
    expect(traps.find((t) => t.radius === 20)!.arrival).toBe(24);
  });

  it('leaves out street corners, and never starts a run-up before one', () => {
    const traps = rankTraps([curve(300, 5, 90), curve(400, 60), curve(700, 60)], 1200, { usual: 15, oneWay: true });
    expect(traps.map((t) => t.start).sort()).toEqual([400, 700]);
    expect(traps.find((t) => t.start === 400)!.room[0]).toBeGreaterThan(300);
  });

  it('leaves out the way back where it runs on its own lanes', () => {
    const traps = rankTraps([curve(300, 80), curve(700, 80)], 1200, { usual: 20, split: [[250, 500]] });
    expect(traps.filter((t) => !t.forward).map((t) => 1200 - t.end)).toEqual([700]);
    expect(traps.filter((t) => t.forward)).toHaveLength(2);
  });

  it('matches the hand formula on a long curve', () => {
    // sqrt(0.12 x 9.81 x 80) is 9.7 m/s, plus a little for the room inside the lane.
    expect(iceLimit({ radius: 80, angle: 170 }, 0.12)).toBeGreaterThan(9.7);
    expect(iceLimit({ radius: 80, angle: 170 }, 0.12)).toBeLessThan(9.9);
  });
});
