import { describe, expect, it } from 'vitest';
import { roadFromLine } from '../src/app/route/wholeRoad';
import { findCurves } from '../src/core/road/curves';
import { cutCurve, laneOffsets } from '../src/core/road/pick';
import { toRoad } from '../src/core/road/realCurve';
import type { Point } from '../src/core/road/geo';

/** 150 m east, round to the left or right, and 150 m on. */
function bend(radius: number, degrees: number): Point[] {
  const turned = (degrees * Math.PI) / 180, side = Math.sign(turned), steps = Math.max(5, Math.ceil((radius * Math.abs(turned)) / 3));
  const points: Point[] = [0, 50, 100, 150].map((x) => ({ x, y: 0 }));
  for (let i = 1; i <= steps; i++) {
    const angle = (Math.abs(turned) * i) / steps;
    points.push({ x: 150 + radius * Math.sin(angle), y: side * radius * (1 - Math.cos(angle)) });
  }
  const last = points[points.length - 1];
  return [...points, ...[50, 100, 150].map((far) => ({ x: last.x + far * Math.cos(turned), y: last.y + far * Math.sin(turned) }))];
}
/** Italy keeps right, Cumbria left. */
const PLACES = { right: { lat: 46.53, lon: 10.45 }, left: { lat: 54.6, lon: -3.13 } } as const;

describe('your lane', () => {
  it('stays half a lane from the middle of the road where that can be driven', () => {
    for (const radius of [8, 12, 25, 60, 300]) for (const usual of [1.8, -1.8]) for (const side of [1, -1]) {
      const kappa = Float64Array.from({ length: 200 }, (_, i) => (i * 2 > 150 && i * 2 < 150 + radius * 2.8 ? side / radius : 0));
      expect(new Set(laneOffsets(kappa, 2, usual))).toEqual(new Set([usual]));
    }
  });

  for (const [keeps, at] of Object.entries(PLACES)) for (const degrees of [165, -165]) {
    it(`can be driven round a hairpin to the ${degrees > 0 ? 'left' : 'right'} where people keep ${keeps}, without a step or a bend of its own`, () => {
      for (const radius of [3.5, 4.5, 6, 9]) {
        const road = roadFromLine(bend(radius, degrees), { name: 'Pass', place: '', ref: '', kind: 'secondary', at });
        const found = findCurves(road.line).find(({ angle }) => angle > 130)!;
        const curve = cutCurve(road, { ...found, at, path: [], forward: true, arrival: 18, limit: 4, brakeAhead: 0, surprise: 0, room: [0, road.length] }), lane = toRoad(curve);
        expect(curve.radius).toBeGreaterThanOrEqual(5.4);
        const tightest = (from: number, to: number) => 1 / Math.max(...Array.from(lane.kappa.slice(Math.round(from), Math.round(to)), Math.abs));
        expect(tightest(curve.start, curve.end)).toBeGreaterThan(3.5);
        // Up to where it eases into the hairpin, whatever the lane does to get there is nothing anyone would slow down for.
        expect(tightest(5, curve.start - 15)).toBeGreaterThan(60);
      }
    });
  }
});
