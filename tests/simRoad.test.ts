import { describe, expect, it, vi } from 'vitest';
import { Random } from '../src/core/sim/random';
import { extendBack, makeCurve } from '../src/core/sim/road';
import { laneAt, overLine, project } from '../src/core/sim/track';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 300_000 });

describe('roads', () => {
  it('a made curve is an exact circle of the right size', () => {
    const road = makeCurve({ radius: 80, angleDeg: 90, lead: 40, left: false });
    for (let i = 41; i < road.curve.end; i++) expect(Math.hypot(road.x[i] - 40, road.y[i] + 80)).toBeCloseTo(80, 9);
    expect(road.curve).toMatchObject({ start: 40, radius: 80, left: false });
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

  it('a lane is wider in a tight bend, and the usual width from a radius of 25 m up', () => {
    const inside = (radius: number) => makeCurve({ radius, angleDeg: 90, lead: 100, left: true, runout: 100 });
    for (const radius of [25, 40, 200]) expect(laneAt(inside(radius), 100 + radius / 2)).toBe(3.6);
    // Never more than the French rule of 25 / radius, and no wider still for a lane tighter than the rule goes.
    for (const radius of [5, 8, 15, 24]) {
      const wider = laneAt(inside(radius), 100 + radius / 2) - 3.6;
      expect(wider).toBeGreaterThan(0);
      expect(wider).toBeLessThan(25 / radius);
    }
    expect(laneAt(inside(3), 102)).toBe(laneAt(inside(5), 102));
    const hairpin = inside(8);
    for (let s = 60; s < 100; s++) expect(laneAt(hairpin, s + 1) - laneAt(hairpin, s)).toBeGreaterThanOrEqual(0);
    expect(laneAt(hairpin, 70)).toBe(3.6);
  });

  it('a longer run-up is the same road further along', () => {
    const road = makeCurve({ radius: 80, angleDeg: 60, lead: 40, left: true });
    const longer = extendBack(road, 100);
    expect(longer.curve.start).toBe(140);
    expect(longer.x[100]).toBe(road.x[0]);
    expect(longer.x[0]).toBeCloseTo(-100, 9);
  });
});
