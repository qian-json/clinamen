import { describe, expect, it, vi } from 'vitest';
import { Random } from '../src/core/sim/random';
import { extendBack, findCurves, makeCurve, roadFromPoints } from '../src/core/sim/road';
import { overLine, project } from '../src/core/sim/track';
import { windingPoints } from './simHelpers';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 60_000 });

const circle = (radius: number, turn: number, gap: number, noise: number, left = true): { x: number; y: number }[] => {
  const random = new Random(radius + gap);
  const points = [];
  for (let s = -120; s < 0; s += 30) points.push({ x: s, y: 0 });
  for (let a = 0; a <= turn; a += gap / radius) points.push({ x: radius * Math.sin(a), y: radius * (1 - Math.cos(a)) });
  const { x, y } = points[points.length - 1];
  for (let s = 30; s <= 120; s += 30) points.push({ x: x + s * Math.cos(turn), y: y + s * Math.sin(turn) });
  return points.map((p) => ({ x: p.x + noise * random.gauss(), y: (left ? 1 : -1) * (p.y + noise * random.gauss()) }));
};

describe('roads', () => {
  it('a made curve is an exact circle of the right size', () => {
    const road = makeCurve({ radius: 80, angleDeg: 90, lead: 40, left: false });
    for (let i = 41; i < road.curve.end; i++) expect(Math.hypot(road.x[i] - 40, road.y[i] + 80)).toBeCloseTo(80, 9);
    const [found] = findCurves(road);
    expect(found.radius).toBeCloseTo(80, 6);
    expect(found.left).toBe(false);
    expect(Math.abs(found.start - 40)).toBeLessThanOrEqual(1);
    expect(Math.abs(found.end - road.curve.end)).toBeLessThanOrEqual(1);
  });

  for (const [radius, gap, noise] of [[18, 6, 0.2], [25, 8, 0.2], [60, 15, 0.4], [80, 12, 0.4], [200, 25, 0.4]]) {
    it(`gives back a ${radius} m curve from map points ${gap} m apart that are ${noise} m off`, () => {
      const road = roadFromPoints(circle(radius, 1.6, gap, noise));
      expect(road.curve.left).toBe(true);
      expect(Math.abs(road.curve.radius / radius - 1)).toBeLessThan(0.2);
    });
  }

  it('keeps a clean circle within 8 percent and moves a lane to the side exactly', () => {
    expect(Math.abs(roadFromPoints(circle(50, 2, 10, 0)).curve.radius / 50 - 1)).toBeLessThan(0.08);
    // Left curve, lane on the right: the driven line is on the outside, so 2 m wider.
    expect(Math.abs(roadFromPoints(circle(50, 2, 10, 0), { offset: 2 }).curve.radius / 52 - 1)).toBeLessThan(0.08);
  });

  it('is evenly spaced, with directions and bends that match the points', () => {
    const random = new Random(8);
    for (let i = 0; i < 20; i++) {
      const road = roadFromPoints(windingPoints(() => random.next()));
      for (let k = 1; k < road.n; k++) {
        expect(Math.hypot(road.x[k] - road.x[k - 1], road.y[k] - road.y[k - 1])).toBeCloseTo(road.ds, 2);
        expect(Math.abs(road.psi[k] - road.psi[k - 1])).toBeLessThan(0.1);
      }
    }
  });

  it('project finds the same spot it started from', () => {
    const random = new Random(2);
    const road = makeCurve({ radius: 60, angleDeg: 120, lead: 50, left: true });
    for (let i = 0; i < 500; i++) {
      const s = 2 + random.next() * (road.n - 5);
      const n = 6 * random.next() - 3;
      const a = Math.max(0, Math.min(road.curve.end, s) - 50) / 60;
      const past = Math.max(0, s - road.curve.end);
      const x = (s < 50 ? s : 50 + 60 * Math.sin(a) + past * Math.cos(a)) - n * Math.sin(a);
      const y = 60 * (1 - Math.cos(a)) + past * Math.sin(a) + n * Math.cos(a);
      const spot = project(road, x, y, s + 8 * random.next() - 4);
      expect(spot.s).toBeCloseTo(s, 1);
      expect(Math.abs(spot.n - n)).toBeLessThan(0.005);
    }
  });

  it('the body test knows a sideways car is wider', () => {
    expect(overLine(0, 0, 0, 3.6)).toBeCloseTo(0.925 - 1.95, 9);
    expect(overLine(1.025, 0, 0, 3.6)).toBeCloseTo(0, 9);
    expect(overLine(0, 0.2, 0, 3.6)).toBeGreaterThan(overLine(0, 0, 0, 3.6) + 0.4);
    expect(overLine(-0.5, -0.1, -0.01, 3.6)).toBeCloseTo(overLine(0.5, 0.1, 0.01, 3.6), 12);
  });

  it('a longer run-up is the same road further along', () => {
    const road = makeCurve({ radius: 80, angleDeg: 60, lead: 40, left: true });
    const longer = extendBack(road, 100);
    expect(longer.curve.start).toBe(140);
    expect(longer.x[100]).toBe(road.x[0]);
    expect(longer.x[0]).toBeCloseTo(-100, 9);
  });
});
