import { describe, expect, it } from 'vitest';
import { STARTERS } from '../src/core/cars';
import { toUnits } from '../src/core/road/geo';
import type { Layer } from '../src/core/road/vectorTile';
import { mphToMps, SURFACES } from '../src/core/sim';
import { homeRoad } from '../src/app/home/home';
import { createSeasons } from '../src/app/map/seasons';
import { createWalkers } from '../src/app/map/walkers';
import { bendsAlong, bendsAround } from '../src/app/route/around';
import { speedOn, spotFor, type Driving } from '../src/app/route/spots';
import { looseNear } from '../src/app/route/unpaved';
import { roadIn } from '../src/app/route/weather';
import { gap, placeAt } from '../src/app/route/wholeRoad';

const road = homeRoad();
const driving: Driving = { speed: mphToMps(40), car: STARTERS[2], tyres: 'allSeason' };
const bends = bendsAlong(road);
const spots = bends.slice(0, 20).map((bend) => spotFor(bend, driving));

describe('the signs', () => {
  it('stand in driving order, every curve met once', () => {
    expect(bends.length).toBeGreaterThan(30);
    expect(bends.every(({ curve }, i) => !i || curve.start > bends[i - 1].curve.start)).toBe(true);
    expect(new Set(bends.map(({ curve }) => curve.forward)).size).toBe(1);
  });
  it('move farther back on every slipperier road', () => {
    for (const { back } of spots) {
      expect(back.dry).toBeLessThanOrEqual(back.rain + 0.5);
      expect(back.gravel).toBeLessThanOrEqual(back.snow + 0.5);
      expect(back.snow).toBeLessThan(back.ice);
    }
    expect(spots.some(({ back }) => back.dry === 0 && back.ice > 100)).toBe(true);
  });
  it('move back with speed and forward with winter tires', () => {
    const [fast, winter] = [spotFor(bends[4], { ...driving, speed: mphToMps(55) }), spotFor(bends[4], { ...driving, tyres: 'winter' })];
    expect(fast.back.ice).toBeGreaterThan(spots[4].back.ice);
    expect(winter.back.ice).toBeLessThan(spots[4].back.ice);
  });
  it('never expect more speed than people drive on that kind of road', () => {
    expect(speedOn({ ...road, kind: 'minor' }, mphToMps(60))).toBeCloseTo(mphToMps(30));
    expect(speedOn({ ...road, kind: 'minor' }, mphToMps(20))).toBeCloseTo(mphToMps(20));
  });
  it('count a bend that two directions share once around a town', () => {
    const around = bendsAround(road.at, [road]);
    for (const a of around) for (const b of around) if (a !== b) expect(gap(a.curve.at, b.curve.at)).toBeGreaterThanOrEqual(70);
  });
});

describe('a spot on a road', () => {
  it('is on the line, and stops at the ends', () => {
    const { curve } = bends[5];
    const [middle, at] = [toUnits(curve.at), placeAt(road, curve.forward, (curve.start + curve.end) / 2)];
    expect(Math.hypot(middle.x - at.x, middle.y - at.y)).toBeLessThan(12);
    expect(placeAt(road, true, -500)).toEqual(placeAt(road, true, 0));
  });
});

describe('a walk along the road', () => {
  it('ends where the answer is, without turning back', () => {
    const walkers = createWalkers();
    walkers.set(spots, 'dry');
    while (walkers.step(1 / 60, false));
    expect(walkers.all.map(({ now }) => now)).toEqual(spots.map(({ back }) => back.dry));
    walkers.set(spots, 'ice');
    let [before, pictures] = [walkers.all[4].now, 0];
    while (walkers.step(1 / 60, false)) {
      expect(walkers.all[4].now).toBeGreaterThanOrEqual(before - 1e-6);
      before = walkers.all[4].now;
      pictures++;
    }
    expect(before).toBe(spots[4].back.ice);
    expect(pictures / 60).toBeLessThan(2.5);
  });
  it('jumps when motion is turned off', () => {
    const walkers = createWalkers();
    walkers.set(spots, 'snow');
    walkers.step(1 / 60, true);
    expect(walkers.step(1 / 60, true)).toBe(false);
  });
});

describe('the seasons', () => {
  it('change in about a second and end up at the last one asked for', () => {
    const seasons = createSeasons('dry');
    for (const { id } of SURFACES) seasons.set(id, false);
    expect(seasons.now).toBe('ice');
    let time = 0;
    while (seasons.step(1 / 60)) time += 1 / 60;
    expect(time).toBeLessThan(1.6);
    expect((seasons.uniforms.uChange.value as number[]).slice(0, 2)).toEqual([1, 4]);
  });
});

describe('what the map and the weather say', () => {
  const street = (kind: string, surface: string | undefined, y: number) => ({ kind: 2, tags: { kind, ...(surface ? { surface } : {}) }, parts: [Int32Array.from([0, y, 4096, y])] });
  const layer = (...features: ReturnType<typeof street>[]): Layer => ({ extent: 4096, features: features as Layer['features'] });
  it('a gravel road is loose, a paved one is not, and silence is neither', () => {
    expect(looseNear(layer(street('unclassified', 'gravel', 100)), 900, 104)).toBe(true);
    expect(looseNear(layer(street('residential', 'asphalt', 100), street('residential', 'gravel', 130)), 900, 104)).toBe(false);
    expect(looseNear(layer(street('residential', undefined, 100)), 900, 104)).toBe(null);
  });
  it('goes by the road, not a path beside it', () => {
    expect(looseNear(layer(street('footway', 'gravel', 104), street('tertiary', 'asphalt', 100)), 900, 104)).toBe(false);
    expect(looseNear(undefined, 5, 5)).toBe(null);
  });
  it('turns weather into a road', () => {
    expect(roadIn(61, 12, 0).surface).toBe('rain');
    expect(roadIn(66, -1, 0).surface).toBe('ice');
    expect(roadIn(73, -3, 0.1).surface).toBe('snow');
    expect(roadIn(0, -5, 0.2)).toEqual({ surface: 'snow', line: 'Snow on the ground there now' });
    expect(roadIn(0, 8, 0.2).surface).toBe('dry');
    expect(roadIn(45, 4, 0).surface).toBe('dry');
  });
});
