import { describe, expect, it, vi } from 'vitest';
import { builtInCurves } from '../src/core/road/builtIn';
import { toRoad } from '../src/core/road/realCurve';
import { startState } from '../src/core/sim/drive';
import { driveWith, ordinaryDriver } from '../src/core/sim/driver';
import { makeCurve } from '../src/core/sim/road';
import { findCrash, runUp } from '../src/core/sim/runUp';
import { F, STRIDE } from '../src/core/sim/types';
import { mphToMps } from '../src/core/sim/units';

// Slow is fine when the machine is busy. Wrong is not.
vi.setConfig({ testTimeout: 60_000 });

const roadOf = (id: string) => toRoad(builtInCurves.find((curve) => curve.id === id)!);

describe('where to start', () => {
  it('leaves room to brake plus a few quiet seconds, and no more', () => {
    const road = makeCurve({ radius: 80, angleDeg: 90, lead: 300, left: true });
    // Limit 9.70 m/s. (15² - 9.70²) / (2 x 0.12 x 9.81) = 55.6 m, plus 2.5 s at 15 m/s = 37.5 m.
    expect(runUp(road, { speed: 15, grip: 0.12 })).toBeCloseTo(300 - 55.6 - 37.5, 0);
  });

  it('never starts in a bend the car can barely hold when there is a straighter spot before it', () => {
    // The usual spot for this one, 227 m, is in a bend that needs more grip than there is.
    const road = roadOf('gaspe-coast');
    const setup = { speed: mphToMps(45), grip: 0.12 };
    const from = runUp(road, setup);
    expect(setup.speed ** 2 * Math.abs(road.kappa[Math.round(from)])).toBeLessThan(0.5 * setup.grip * 9.81);
  });
});

describe('which curve gets you', () => {
  it('names an earlier bend when the car never makes it to the chosen curve', () => {
    const road = roadOf('million-dollar-highway');
    const setup = { speed: mphToMps(50), grip: 0.2 };
    const found = findCrash(road, setup);
    expect(found.road.curve.end).toBeLessThan(road.curve.start);
    expect(findCrash(road, setup).road).toBe(found.road);
  });

  it('keeps the road as it is when its own curve is the one, or nobody crashes', () => {
    const road = roadOf('innerbelt-curve');
    expect(findCrash(road, { speed: mphToMps(45), grip: 0.12 }).road).toBe(road);
    expect(findCrash(road, { speed: mphToMps(30), grip: 0.8 }).road).toBe(road);
  });

  it('always names the curve the car leaves the lane in', () => {
    for (const curve of builtInCurves) {
      const road = toRoad(curve);
      for (const [mph, grip] of [[35, 0.12], [45, 0.12], [50, 0.2], [55, 0.1]]) {
        const setup = { speed: mphToMps(mph), grip };
        const { road: about, from } = findCrash(road, setup);
        const drive = driveWith(about, startState(about, setup, from), setup, ordinaryDriver);
        if (drive.leftLaneAt === null) continue;
        const s = drive.data[Math.round(drive.leftLaneAt / drive.dt) * STRIDE + F.s];
        expect(s).toBeLessThan(about.curve.end + 40);
        // A bend that tightens can throw the car out on the way into its tight part.
        const bendStart = Math.max(0, about.curve.start - 5);
        const sign = about.curve.left ? 1 : -1;
        for (let i = Math.ceil(s); i < bendStart; i++) expect(about.kappa[i] * sign).toBeGreaterThan(0);
      }
    }
  });
});
