import { describe, expect, it } from 'vitest';
import { STARTERS } from '../src/core/cars';
import { toUnits } from '../src/core/road/geo';
import type { Layer } from '../src/core/road/vectorTile';
import { cutCurve } from '../src/core/road';
import { gripOn, mphToMps, slowDown, SURFACES } from '../src/core/sim';
import { wholeRoad } from '../src/app/drive/course';
import { homeRoad } from '../src/app/home/home';
import { createSeasons } from '../src/app/map/seasons';
import { createWalkers } from '../src/app/map/walkers';
import { bendsAlong, bendsAround } from '../src/app/route/around';
import { matchKnown } from '../src/app/route/known';
import { alongRoad, createLessons, onward, placeOn, stepAlong } from '../src/app/route/lesson';
import { ranked, speedOn, spotFor, type Driving } from '../src/app/route/spots';
import { looseNear } from '../src/app/route/unpaved';
import { roadIn } from '../src/app/route/weather';
import { gap, placeAt, roadFromLine } from '../src/app/route/wholeRoad';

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
  it('are never white where the simulated car needs more room', () => {
    // A wide bend on ice, where the formula and the car have disagreed around 35 mph.
    const points = Array.from({ length: 120 }, (_, i) => {
      const turned = Math.max(0, Math.min(0.5, (i * 8 - 400) / 540));
      const past = Math.max(0, i * 8 - 400 - 0.5 * 540);
      return i * 8 < 400 ? { x: i * 8, y: 0 } : { x: 400 + 540 * Math.sin(turned) + past * Math.cos(turned), y: 540 * (1 - Math.cos(turned)) + past * Math.sin(turned) };
    });
    const wide = roadFromLine(points, { name: 'Wide', place: '', ref: '', kind: 'tertiary', at: road.at });
    const curve = wide.curves[0];
    for (let mph = 26; mph <= 46; mph++) {
      const speed = mphToMps(mph);
      const full = slowDown(wholeRoad(cutCurve(wide, curve)), { speed, grip: gripOn('ice', 'allSeason'), surface: 'ice', car: STARTERS[2].spec });
      if (full.kind !== 'fine') expect(spotFor({ road: wide, curve }, { ...driving, speed }).back.ice).toBeGreaterThan(0);
    }
  });
  it('know the hills once the map does, and stand farther back until then', () => {
    const level = spotFor(bends[12], driving, () => 3000);
    expect(level.grounded).toBe(true);
    const unknown = spotFor(bends[13], driving, () => null);
    expect(unknown.grounded).toBe(false);
    const known = spotFor(bends[13], driving, () => 3000);
    expect(known.grounded).toBe(true);
    expect(unknown.back.snow).toBeGreaterThanOrEqual(known.back.snow);
  });
  it('lead with the curves that throw you off, and end with the ones that are fine', () => {
    for (const { id } of SURFACES) {
      const order = ranked(spots, id);
      expect(order).toHaveLength(spots.length);
      const needs = order.map(({ stand }) => stand[id] > 0);
      expect(needs.lastIndexOf(true)).toBe(needs.filter(Boolean).length - 1);
      if (id === 'dry') expect(order.findIndex(({ late }) => late.dry < 1)).toBeGreaterThanOrEqual(order.filter(({ late }) => late.dry > 3).length);
    }
  });
  it('step down where the table has no answer, but not below the ones that need nothing', () => {
    const [first, second] = ranked(spots, 'dry');
    const order = ranked(spots.map((spot) => (spot === first ? { ...spot, sure: { dry: false } } : spot)), 'dry');
    expect(order[0]).toBe(second);
    const at = order.findIndex(({ sure }) => sure.dry === false);
    expect(order.slice(0, at).every(({ stand }) => stand.dry > 0)).toBe(true);
    expect(order.slice(at + 1).every(({ stand }) => stand.dry === 0)).toBe(true);
  });
  it('count a bend that two directions share once around a town', () => {
    const around = bendsAround(road.at, [road]);
    for (const a of around) for (const b of around) if (a !== b) expect(gap(a.curve.at, b.curve.at)).toBeGreaterThanOrEqual(70);
  });
});

describe('a road learned curve by curve', () => {
  const needs = alongRoad(spots, spots[0], 'dry');
  it('goes the way you drive it, only where slowing down helps', () => {
    expect(needs.length).toBeGreaterThan(3);
    expect(needs.every(({ back, curve }, i) => back.dry > 0 && (!i || curve.start > needs[i - 1].curve.start))).toBe(true);
    expect(placeOn(spots, needs[2], 'dry')).toEqual({ at: 3, of: needs.length });
  });
  it('steps to the neighbours, and stops at the ends', () => {
    expect(stepAlong(spots, needs[2], 'dry', 1)).toBe(needs[3]);
    expect(stepAlong(spots, needs[2], 'dry', -1)).toBe(needs[1]);
    expect(stepAlong(spots, needs[0], 'dry', -1)).toBeNull();
    expect(stepAlong(spots, needs[needs.length - 1], 'dry', 1)).toBeNull();
    expect(stepAlong(spots, needs[2], 'dry', 'first')).toBe(needs[0]);
    expect(stepAlong(spots, needs[0], 'dry', 'first')).toBeNull();
    // From a curve that needs nothing, to the next one that does.
    const fine = spots.find(({ back, curve }) => !back.dry && curve.start > needs[0].curve.start && curve.start < needs[needs.length - 1].curve.start)!;
    expect(placeOn(spots, fine, 'dry')).toEqual({ at: 0, of: needs.length });
    expect(stepAlong(spots, fine, 'dry', 1)).toBe(needs.find(({ curve }) => curve.start > fine.curve.start));
  });
  it('goes on along the road, then back to the start of it, each curve once', () => {
    const take = (spot: (typeof spots)[number]) => spot;
    expect(onward(spots, needs[2], 'dry', [], take)).toBe(needs[3]);
    const last = needs[needs.length - 1];
    expect(onward(spots, last, 'dry', [needs[0].curve], take)).toBe(needs[1]);
    expect(onward(spots, needs[2], 'dry', [needs[3].curve], take)).toBe(needs[4] ?? needs[0]);
    expect(onward(spots, needs[0], 'dry', needs.map(({ curve }) => curve), (spot) => (spot.back.dry ? spot : null))).toBeNull();
  });
  it('works out the rest of the road where the map signs only some of it', async () => {
    const some = spots.filter((_, i) => i % 3);
    let lessons: ReturnType<typeof createLessons>;
    await new Promise<void>((done) => {
      lessons = createLessons(() => 3000, done);
      expect(lessons.with(some, some[0], driving)).toBe(some);
    });
    const all = lessons!.with(some, some[0], driving);
    expect(all.length).toBe(bends.length);
    // The ones the map has stay the map's own.
    expect(all.slice(0, some.length)).toEqual(some);
    expect(alongRoad(all, some[0], 'dry').length).toBeGreaterThan(alongRoad(some, some[0], 'dry').length);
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
    expect(walkers.all.map(({ sign }) => sign.now)).toEqual(spots.map(({ stand }) => stand.dry));
    walkers.set(spots, 'ice');
    let [before, pictures] = [walkers.all[4].sign.now, 0];
    while (walkers.step(1 / 60, false)) {
      expect(walkers.all[4].sign.now).toBeGreaterThanOrEqual(before - 1e-6);
      before = walkers.all[4].sign.now;
      pictures++;
    }
    expect(before).toBe(spots[4].stand.ice);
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

describe('the roads that ship with the page', () => {
  it('are found by name', () => {
    expect(matchKnown('tail of the dragon')).toMatchObject({ sure: true, places: [{ name: 'Tail of the Dragon, US 129' }] });
    expect(matchKnown('Tail of the dr')).toMatchObject({ sure: false, places: [{ name: 'Tail of the Dragon, US 129' }] });
    expect(matchKnown('kancamagus highway').sure).toBe(true);
  });
  it('stay out of the way of towns and other roads', () => {
    for (const text of ['Duluth', 'Cleveland', 'Colorado', 'the', 'us 6 denver', 'Dragon Street', 'Highway']) expect(matchKnown(text).sure).toBe(false);
    expect(matchKnown('Duluth').places).toEqual([]);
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
