import { describe, expect, it } from 'vitest';
import { builtInCurve, builtInCurves } from '../src/core/road/builtIn';
import { lengthOf, onMap, toRoad, type RealCurve } from '../src/core/road/realCurve';
import { cutCurve } from '../src/core/road/pick';
import { roadFromLine } from '../src/app/route/wholeRoad';
import { decodeShare, encodeShare, packCurve, tidyName, unpackCurve } from '../src/core/road/share';

const loveland = builtInCurve('loveland-pass')!;

describe('built-in curves', () => {
  it('has about a dozen, each with its own id', () => {
    expect(builtInCurves.length).toBeGreaterThanOrEqual(12);
    expect(new Set(builtInCurves.map((c) => c.id)).size).toBe(builtInCurves.length);
  });

  it.each(builtInCurves.map((c) => [c.id, c] as const))('%s is drivable and matches its own numbers', (_, curve) => {
    const road = toRoad(curve);
    expect(road.n).toBeGreaterThan(200);
    expect(curve.start).toBeGreaterThan(80);
    expect(curve.end + 40).toBeLessThan(road.n);
    for (let i = 1; i < road.n; i++) {
      expect(Math.abs(Math.hypot(road.x[i] - road.x[i - 1], road.y[i] - road.y[i - 1]) - 1)).toBeLessThan(0.01);
    }
    // Turning by the promised angle, the promised way, means the shape and the numbers agree.
    const turned = ((road.psi[Math.round(curve.end)] - road.psi[Math.round(curve.start)]) * 180) / Math.PI;
    expect(Math.sign(turned)).toBe(curve.left ? 1 : -1);
    expect(Math.abs(turned)).toBeGreaterThan(curve.angle * 0.8);
    expect(Math.abs(turned)).toBeLessThan(curve.angle * 1.1);
    const bends = Array.from(road.kappa.slice(Math.round(curve.start), Math.round(curve.end)), Math.abs);
    expect(1 / Math.max(...bends)).toBeGreaterThan(curve.radius * 0.7);
    expect(1 / Math.max(...bends)).toBeLessThan(curve.radius * 1.1);
  });

  it('sits where it says on the map', () => {
    const path = onMap(loveland)!;
    expect(Math.min(...path.map((p) => Math.hypot(p.lat - loveland.at.lat, p.lon - loveland.at.lon)))).toBeLessThan(5e-5);
  });
});

describe('share links', () => {
  const picked: RealCurve = { ...loveland, id: undefined, name: 'The bend by the school' };

  it('brings back exactly the same road', () => {
    const back = decodeShare(encodeShare({ road: picked, speed: 16.09, grip: 0.12 }))!;
    expect(back).toMatchObject({ speed: 16.09, grip: 0.12 });
    const road = back.road as RealCurve;
    expect(road.points).toEqual(picked.points);
    expect(Array.from(toRoad(road).kappa)).toEqual(Array.from(toRoad(picked).kappa));
    expect(road).toMatchObject({ name: 'The bend by the school', start: picked.start, end: picked.end, radius: picked.radius, left: picked.left });
  });

  it('says where the road is, to about 10 cm, and opens without it', () => {
    for (const at of [loveland.at, { lat: -33.865143, lon: 151.2099 }]) {
      const road = decodeShare(encodeShare({ road: { ...picked, at }, speed: 15, grip: 0.1 }))!.road as RealCurve;
      expect(road.at!.lat).toBeCloseTo(at.lat, 6);
      expect(road.at!.lon).toBeCloseTo(at.lon, 6);
    }
    expect((decodeShare(encodeShare({ road: { ...picked, at: undefined }, speed: 15, grip: 0.1 }))!.road as RealCurve).at).toBeUndefined();
  });

  it('stays short', () => {
    expect(encodeShare({ road: 'loveland-pass', speed: 16, grip: 0.12 }).length).toBeLessThan(50);
    for (const curve of builtInCurves) expect(encodeShare({ road: curve, speed: 16, grip: 0.12 }).length).toBeLessThan(700);
  });

  it('carries heights', () => {
    const hilly = { ...picked, heights: picked.points.map((_, i) => Math.round(i * 3) * 0.1) };
    expect(unpackCurve(packCurve(hilly))!.heights).toHaveLength(picked.points.length);
  });

  it('says no to anything damaged', () => {
    const good = encodeShare({ road: picked, speed: 16, grip: 0.12 });
    for (const bad of ['', ' ', 'hello', '%%%', '💥', good.slice(0, -1), good.slice(5), good + 'A', good.repeat(20), 'A'.repeat(5000)]) {
      expect(decodeShare(bad)).toBeNull();
    }
    for (let i = 0; i < good.length; i += 3) {
      const swapped = good.slice(0, i) + (good[i] === 'B' ? 'C' : 'B') + good.slice(i + 1);
      const read = decodeShare(swapped);
      // Unused bits at the very end can change without changing the content.
      if (read) expect(read).toEqual(decodeShare(good));
    }
  });

  it('says no to a link whose numbers don\'t match its road', () => {
    const straight = Array.from({ length: 60 }, (_, i) => ({ x: i * 5, y: 0 }));
    const made = { name: 'x', place: '', start: 100, end: 150, radius: 50, angle: 57, left: true };
    const open = (change: Partial<RealCurve>) => decodeShare(encodeShare({ road: { ...picked, ...change }, speed: 15, grip: 0.12 }));
    expect(open({})).not.toBeNull();
    expect(open({ ...made, points: straight })).toBeNull();
    expect(open({ ...made, points: straight.map((p, i) => ({ x: (i % 2) * 5, y: p.y })) })).toBeNull();
    expect(open({ ...made, points: Array.from({ length: 400 }, (_, i) => ({ x: i * 11, y: 0 })) })).toBeNull();
    expect(open({ left: !picked.left })).toBeNull();
    expect(open({ radius: picked.radius * 4 })).toBeNull();
  });

  it('never throws or returns a broken road for random bytes with a valid check', () => {
    let state = 99;
    const next = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let round = 0; round < 3000; round++) {
      const body = [1, ...Array.from({ length: 3 + Math.floor(next() * 80) }, () => Math.floor(next() * 256))];
      let [a, b] = [1, 0];
      for (const byte of body) {
        a = (a + byte) % 251;
        b = (b + a) % 251;
      }
      const read = decodeShare(btoa(String.fromCharCode(...body, b, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''));
      if (read && typeof read.road !== 'string') expect(Number.isFinite(lengthOf(read.road.points))).toBe(true);
    }
  });

  it('cleans names', () => {
    expect(tidyName('  Sam\n‮evil  ', 20)).toBe('Sam evil');
    expect(tidyName('x'.repeat(99), 20)).toHaveLength(20);
    expect(decodeShare(encodeShare({ road: { ...picked, name: '\n\n' }, speed: 15, grip: 0.1 }))!.road).toMatchObject({ name: 'Unnamed road' });
  });

  it('brings back every curve of a road like the Stelvio, however tight', () => {
    let tried = 0;
    for (let radius = 2.5; radius < 40; radius *= 1.25) {
      // Up and up in hairpins, one way and the other, the way maps draw them.
      const points = [{ x: 0, y: 0 }, { x: 120, y: 0 }];
      for (let i = 0, heading = 0; i < 5; i++) {
        const way = i % 2 ? -1 : 1, turned = (150 + i * 8) * (Math.PI / 180), steps = Math.max(4, Math.ceil((radius * turned) / 4));
        for (let k = 0; k < steps; k++) {
          heading += (way * turned) / steps;
          const { x, y } = points[points.length - 1], far = (radius * turned) / steps;
          points.push({ x: x + far * Math.cos(heading), y: y + far * Math.sin(heading) });
        }
        const { x, y } = points[points.length - 1];
        points.push({ x: x + 110 * Math.cos(heading), y: y + 110 * Math.sin(heading) });
      }
      const at = { lat: 46.5297, lon: 10.4518 };
      const road = roadFromLine(points, { name: 'Stelvio', place: '', ref: '', kind: 'secondary', at });
      for (const trap of road.curves) {
        const cut = cutCurve(road, trap), curve: RealCurve = { ...cut, heights: cut.points.map((_, i) => Math.round(i * 2.3) * 0.1) };
        const back = decodeShare(encodeShare({ road: curve, speed: 13.4, grip: 0.8 }))?.road as RealCurve | undefined;
        expect(back, `${curve.radius} m, ${curve.angle} degrees`).toBeDefined();
        expect(back!.points).toEqual(curve.points);
        expect(back!.heights).toEqual(curve.heights);
        expect(back).toMatchObject({ start: curve.start, end: curve.end, radius: curve.radius, angle: curve.angle, left: curve.left });
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(40);
  });
});
