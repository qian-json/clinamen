import { describe, expect, it } from 'vitest';
import { joined, ribbon, rounded, thinned } from '../src/app/map/ribbon';

const pairs = (line: number[]) => Array.from({ length: line.length / 2 }, (_, i) => [line[i * 2], line[i * 2 + 1]] as const);
/** Shortest distance from a point to a line made of straight pieces. */
const away = (line: number[], x: number, y: number) =>
  Math.min(...pairs(line).slice(1).map(([bx, by], i) => {
    const [ax, ay] = pairs(line)[i];
    const [dx, dy] = [bx - ax, by - ay];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(ax + dx * t - x, ay + dy * t - y);
  }));
const turns = (line: number[]) => {
  const p = pairs(line);
  return p.slice(2).map(([cx, cy], i) => {
    const [[ax, ay], [bx, by]] = [p[i], p[i + 1]];
    const [u, v] = [Math.atan2(by - ay, bx - ax), Math.atan2(cy - by, cx - bx)];
    return Math.abs(((v - u + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  });
};

describe('a road drawn on the map', () => {
  // A bending road the way map tiles give it: straight pieces between corners, in map units of about half a metre.
  const bending = [0, 0, 40, 0, 78, 10, 110, 30, 134, 60, 146, 96];

  it('starts and ends where the road does, and passes close to every corner', () => {
    const line = rounded(bending, 30);
    expect(line.slice(0, 2)).toEqual([0, 0]);
    expect(line.slice(-2)).toEqual([146, 96]);
    for (const [x, y] of pairs(bending)) expect(away(line, x, y)).toBeLessThan(2.6);
  });

  it('turns a little at a time instead of all at once at the corners', () => {
    expect(Math.max(...turns(bending))).toBeGreaterThan(0.25);
    expect(Math.max(...turns(rounded(bending, 30)))).toBeLessThan(0.1);
  });

  it('keeps a street corner square, and long straight pieces straight', () => {
    const corner = rounded([0, 0, 100, 0, 100, 100], 30);
    expect(away(corner, 100, 0)).toBe(0);
    for (const [x, y] of pairs(corner)) expect(x === 100 || y === 0).toBe(true);
  });

  it('has no piece longer than asked for, so it can follow the hills', () => {
    const line = rounded([0, 0, 1000, 0, 1000, 5, 2000, 5], 30);
    for (const [[ax, ay], [bx, by]] of pairs(line).slice(1).map((p, i) => [pairs(line)[i], p])) expect(Math.hypot(bx - ax, by - ay)).toBeLessThanOrEqual(30.001);
  });

  it('closes a roundabout without a kink where it began', () => {
    const ring = Array.from({ length: 13 }, (_, i) => [Math.round(40 * Math.cos((i / 12) * 2 * Math.PI)), Math.round(40 * Math.sin((i / 12) * 2 * Math.PI))]).flat();
    const line = rounded(ring, 30);
    expect(line.slice(-2)).toEqual(line.slice(0, 2));
    const closing = [...line.slice(-4), ...line.slice(2, 4)];
    expect(Math.max(...turns(closing))).toBeLessThan(0.1);
  });
});

describe('a finely spaced road', () => {
  it('keeps both ends and enough points to turn smoothly', () => {
    const arc = Array.from({ length: 200 }, (_, i) => [100 * Math.cos(i / 100), 100 * Math.sin(i / 100)]).flat();
    const keep = thinned(arc, 1000);
    expect(keep[0]).toBe(0);
    expect(keep[keep.length - 1]).toBe(199);
    expect(keep.length).toBeLessThan(150);
    expect(Math.max(...turns(keep.flatMap((i) => [arc[i * 2], arc[i * 2 + 1]])))).toBeLessThan(0.04);
  });

  it('keeps a point at least every so often on a straight', () => {
    const straight = Array.from({ length: 100 }, (_, i) => [i * 2, 0]).flat();
    const keep = thinned(straight, 20);
    for (let i = 1; i < keep.length; i++) expect((keep[i] - keep[i - 1]) * 2).toBeLessThanOrEqual(22);
  });
});

describe('a ribbon', () => {
  it('lays two points a corner, two past each end for round caps, and no triangle twice', () => {
    const laid = ribbon([{ points: [0, 0, 10, 0, 20, 5], style: 2 }, { points: [5, 5, 6, 6], style: 0 }], 0, 0);
    expect(laid.ranges).toEqual([[0, 10], [10, 8]]);
    expect(laid.starts).toEqual([0, 24]);
    expect(laid.index.length).toBe((4 + 3) * 2 * 3);
    const seen = new Set<string>();
    for (let i = 0; i < laid.index.length; i += 3) {
      const key = [...laid.index.slice(i, i + 3)].sort((a, b) => a - b).join();
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    // The end has nothing after it, and its cap reaches past it.
    expect([...laid.after.slice(16, 18)]).toEqual([20, 5]);
    expect(laid.shape[9 * 4 + 1]).toBe(1);
  });

  it('joins up a closed line instead of capping it', () => {
    const laid = ribbon([{ points: [0, 0, 10, 0, 10, 10, 0, 10, 0, 0], style: 0 }], 0, 0);
    expect(laid.ranges).toEqual([[0, 8]]);
    expect(laid.index.length).toBe(4 * 2 * 3);
    expect([...laid.before.slice(0, 2)]).toEqual([0, 10]);
  });

  it('remembers how far along each point is, and only lets a stretch that comes and goes be moved', () => {
    const laid = ribbon([{ points: [0, 0, 10, 0], style: 0, along: [30, 0], reaches: true, end: -5 }, { points: [0, 0, 10, 0], style: 0 }], 0, 0);
    expect(laid.shape[2 * 4 + 3]).toBe(30);
    expect([...laid.reach.slice(0, 2)]).toEqual([0, -5]);
    expect(laid.reach[8 * 2]).toBe(-1);
  });
});

describe('roads split into pieces by the map', () => {
  it('are drawn as one line where one piece simply carries on from the last, whichever way round', () => {
    const lines = joined([{ points: [0, 0, 10, 0], style: 1 }, { points: [20, 0, 10, 0], style: 1 }, { points: [20, 0, 30, 5], style: 1 }]);
    expect(lines).toHaveLength(1);
    expect(lines[0].points).toEqual([0, 0, 10, 0, 20, 0, 30, 5]);
  });

  it('stay apart at a junction, and between different kinds of road', () => {
    const junction = joined([{ points: [0, 0, 10, 0], style: 1 }, { points: [10, 0, 20, 0], style: 1 }, { points: [10, 0, 10, 10], style: 1 }]);
    expect(junction).toHaveLength(3);
    expect(joined([{ points: [0, 0, 10, 0], style: 1 }, { points: [10, 0, 20, 0], style: 2 }])).toHaveLength(2);
  });

  it('stay apart where the map cut a U-turn, so no sharp point sticks out', () => {
    // Two sides of a divided road that the tiles glue at one point and the map cuts apart again.
    expect(joined([{ points: [0, 0, 100, 0], style: 1 }, { points: [100, 0, 0, 20], style: 1 }])).toHaveLength(2);
    // A sharp corner short of that still joins.
    expect(joined([{ points: [0, 0, 100, 0], style: 1 }, { points: [100, 0, 80, 60], style: 1 }])).toHaveLength(1);
  });

  it('make a ring that ends where it began', () => {
    const ring = joined([{ points: [0, 0, 10, 0, 10, 10], style: 0 }, { points: [10, 10, 0, 10, 0, 0], style: 0 }]);
    expect(ring).toHaveLength(1);
    expect(ring[0].points.slice(0, 2)).toEqual(ring[0].points.slice(-2));
  });
});

describe('an end cut off at the edge of a map square', () => {
  it('is flat, so the next square carries on without a seam', () => {
    const laid = ribbon([{ points: [0, 0, 10, 0], style: 0, flat: [true, false] }], 0, 0);
    expect(laid.shape[1]).toBe(0);
    expect(laid.shape[6 * 4 + 1]).toBe(1);
  });
});
