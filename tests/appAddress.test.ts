import { describe, expect, it } from 'vitest';
import { STARTERS, type OwnCar } from '../src/core/cars';
import { builtInCurves, encodeShare } from '../src/core/road';
import { mphToMps } from '../src/core/sim';
import { readAddress, writeAddress } from '../src/app/route/address';
import type { TableVisit } from '../src/app/table/table';
import { aCar, aSpeed } from '../src/app/ui/choices';

const civic: OwnCar = { name: '2019 Honda Civic sedan & friends', shape: 'sedan', spec: { ...STARTERS[1].spec, mass: 1277 } };
const visit = (more: Partial<TableVisit> = {}): TableVisit => ({ curve: builtInCurves[4], name: builtInCurves[4].name, speed: mphToMps(45), surface: 'gravel', car: STARTERS[3], tyres: 'worn', ...more });
const other = { car: STARTERS[0], tyres: 'allSeason' } as const;

describe('the address', () => {
  it('opens on the same board', () => {
    const back = readAddress(writeAddress(visit(), false), other)!;
    expect(back.driving).toBe(false);
    expect(back.visit).toMatchObject({ surface: 'gravel', tyres: 'worn', car: STARTERS[3], name: builtInCurves[4].name });
    expect(back.visit.speed).toBeCloseTo(mphToMps(45), 1);
    expect(back.visit.curve.points).toHaveLength(builtInCurves[4].points.length);
  });
  it('keeps a real car, and knows when it was being driven', () => {
    const back = readAddress(writeAddress(visit({ car: civic }), true), other)!;
    expect(back.driving).toBe(true);
    expect(back.visit.car).toEqual(civic);
  });
  it('does not say where the road is', () => {
    const back = readAddress(writeAddress(visit(), false), other)!;
    expect(back.visit.curve.at).toBeUndefined();
    expect(readAddress(writeAddress(visit(), false), other, { lat: 1, lon: 2 })!.visit.curve.at).toEqual({ lat: 1, lon: 2 });
  });
  it('reads an older link, with a guess in it and no road', () => {
    const old = encodeShare({ road: 'skyline-parkway', speed: 16, grip: 0.12, guess: 40, from: 'Sam' });
    expect(readAddress(`#${old}`, other)!.visit).toMatchObject({ surface: 'ice', ...other, name: 'Skyline Parkway' });
  });
  it('gives up on anything odd', () => {
    for (const hash of ['', '#', '#nonsense', '#AQD8&road=ice', writeAddress(visit(), false).replace('#A', '#B')]) expect(readAddress(hash, other)).toBeNull();
    const odd = writeAddress(visit(), false).replace('road=gravel', 'road=lava').replace(/car=[^&]+/, 'car=tank').replace('tires=worn', 'tires=none');
    expect(readAddress(odd, other)!.visit).toMatchObject(other);
  });
});

describe('remembered choices', () => {
  it('only come back when they make sense', () => {
    expect(aCar(JSON.parse(JSON.stringify(civic)))).toEqual(civic);
    expect(aCar({ ...civic, spec: { ...civic.spec, mass: 90_000 } })).toBeNull();
    expect(aCar({ name: 'x', shape: 'boat', spec: civic.spec })).toBeNull();
    expect(aSpeed(900)).toBeNull();
    expect(aSpeed('20')).toBeNull();
  });
});
