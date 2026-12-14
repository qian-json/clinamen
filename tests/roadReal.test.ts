import { describe, expect, it } from 'vitest';
import type { Point } from '../src/core/road/geo';
import { findCurves } from '../src/core/road/curves';
import { smooth } from '../src/core/road/smooth';
import { ironed, isCurve, isRealCurve, windings, type Surroundings } from '../src/core/road/real';

const distances = (path: readonly Point[]) => path.reduce<number[]>((all, p, i) => [...all, i ? all[i - 1] + Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) : 0], []);
/** East for 200 m, round an arc to the left, and 200 m on. */
function bend(radius: number, degrees: number): Point[] {
  const turned = (degrees * Math.PI) / 180;
  const points: Point[] = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }];
  const steps = Math.ceil((radius * turned) / 6);
  for (let i = 1; i <= steps; i++) points.push({ x: 200 + radius * Math.sin((turned * i) / steps), y: radius * (1 - Math.cos((turned * i) / steps)) });
  const last = points[points.length - 1];
  return [...points, { x: last.x + 100 * Math.cos(turned), y: last.y + 100 * Math.sin(turned) }, { x: last.x + 200 * Math.cos(turned), y: last.y + 200 * Math.sin(turned) }];
}
const around = (path: Point[], more: Partial<Surroundings> = {}): Surroundings =>
  ({ path, along: distances(path), splits: [], oneWay: [], ...more, roads: [{ points: path, oneWay: !!more.oneWay?.length, lesser: false }, ...(more.roads ?? [])] });
const curveOf = (radius: number, angle: number) => ({ start: 200, end: 200 + (radius * angle * Math.PI) / 180, radius, angle });

describe('a curve by its size', () => {
  it('is a curve on a hairpin, a farm road and a gentle sweep', () => {
    for (const [radius, angle] of [[12, 175], [20, 88], [60, 60], [300, 20]]) expect(isCurve(curveOf(radius, angle))).toBe(true);
  });
  it('is not one on a street corner or a kink in the line', () => {
    for (const [radius, angle] of [[10, 80], [13, 71], [30, 20], [35, 30], [60, 18]]) expect(isCurve(curveOf(radius, angle))).toBe(false);
  });
});

describe('a curve by what’s around it', () => {
  it('counts when nothing else is there', () => expect(isRealCurve(curveOf(40, 90), around(bend(40, 90)))).toBe(true));

  it('does not count where a road splits into its two sides, unless it really turns', () => {
    expect(isRealCurve(curveOf(50, 30), around(bend(50, 30), { splits: [205] }))).toBe(false);
    expect(isRealCurve(curveOf(80, 86), around(bend(80, 86), { splits: [205] }))).toBe(true);
  });

  it('does not count on a roundabout, however it’s cut up', () => {
    const ring = (from: number, to: number) => Array.from({ length: 9 }, (_, i) => {
      const turned = from + ((to - from) * i) / 8;
      return { x: 200 + 22 * Math.sin(turned), y: 22 - 22 * Math.cos(turned) };
    });
    const pieces = [ring(0, 2), ring(2, 4.2), ring(4.2, 2 * Math.PI)].map((points) => ({ points, oneWay: true, lesser: false }));
    const path = bend(22, 90);
    expect(isRealCurve(curveOf(22, 90), around(path, { oneWay: [[200, 235]], roads: pieces }))).toBe(false);
    // The way in bends too.
    expect(isRealCurve({ start: 160, end: 190, radius: 60, angle: 40 }, around(path, { roads: pieces }))).toBe(false);
  });

  it('does not count where you turn off and another road as big goes straight on', () => {
    const straight = { points: [{ x: 200, y: 0 }, { x: 260, y: 0 }, { x: 400, y: 0 }], oneWay: false, lesser: false };
    expect(isRealCurve(curveOf(40, 90), around(bend(40, 90), { roads: [straight] }))).toBe(false);
    // A big road that bends while a lane goes straight on is one of the worst there are.
    expect(isRealCurve(curveOf(40, 90), around(bend(40, 90), { roads: [{ ...straight, lesser: true }] }))).toBe(true);
  });

  it('does not count where you turn back on a divided road, but a mountain hairpin does', () => {
    expect(isRealCurve(curveOf(12, 170), around(bend(12, 170), { oneWay: [[0, 400]] }))).toBe(false);
    expect(isRealCurve(curveOf(12, 170), around(bend(12, 170)))).toBe(true);
  });
});

describe('ironing out a split', () => {
  const aside = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }, { x: 215, y: 5 }, { x: 300, y: 5 }, { x: 400, y: 5 }];
  it('draws the road straight through', () => {
    const points = ironed(aside, distances(aside), [200]);
    const turns = points.slice(1, -1).map((p, i) => Math.abs(Math.atan2(points[i + 2].y - p.y, points[i + 2].x - p.x) - Math.atan2(p.y - points[i].y, p.x - points[i].x)));
    expect(Math.max(...turns)).toBeLessThan(0.07);
    expect(points[0]).toEqual(aside[0]);
    expect(points.at(-1)).toEqual(aside.at(-1));
  });
  it('leaves a real curve alone, and a road without a split', () => {
    const real = bend(90, 60);
    expect(ironed(real, distances(real), [230])).toEqual(real);
    expect(ironed(aside, distances(aside), [])).toEqual(aside);
  });
});

describe('tight bends that are real', () => {
  /** Straight bits with a turn of `radius` between them, one way and then the other. */
  function zigzag(turns: number, radius: number, leg: number): Point[] {
    const points: Point[] = [{ x: 0, y: 0 }, { x: 60, y: 0 }];
    let heading = 0;
    for (let i = 0; i < turns; i++) {
      const way = i % 2 ? -1 : 1;
      for (let k = 0; k < 8; k++) {
        heading += (way * 110 * Math.PI) / 180 / 8;
        const last = points[points.length - 1], step = (radius * 110 * Math.PI) / 180 / 8;
        points.push({ x: last.x + step * Math.cos(heading), y: last.y + step * Math.sin(heading) });
      }
      const last = points[points.length - 1], far = i === turns - 1 ? 60 : leg;
      points.push({ x: last.x + far * Math.cos(heading), y: last.y + far * Math.sin(heading) });
    }
    return points;
  }
  const found = (path: Point[], more: Partial<Surroundings> = {}) => windings(findCurves(smooth(path)), around(path, more));

  it('finds a row of them with no junction in between', () => {
    expect(found(zigzag(6, 6, 12))).toHaveLength(1);
    expect(found(zigzag(6, 6, 12), { oneWay: [[0, 400]] })).toHaveLength(1);
  });
  it('leaves two street corners alone, and a row with a street in it', () => {
    expect(found(zigzag(2, 6, 12))).toHaveLength(0);
    const path = zigzag(6, 6, 12), middle = path[Math.floor(path.length / 2)];
    expect(found(path, { roads: [{ points: [middle, { x: middle.x + 40, y: middle.y - 40 }], oneWay: false, lesser: true }] })).toHaveLength(0);
  });
  it('finds a hairpin that turns right back, but not on a divided road', () => {
    expect(found(bend(6, 170))).toHaveLength(1);
    expect(found(bend(6, 170), { oneWay: [[0, 500]] })).toHaveLength(0);
    expect(found(bend(6, 90))).toHaveLength(0);
  });
});
