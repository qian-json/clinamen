import { describe, expect, it } from 'vitest';
import { STARTERS, type OwnCar } from '../src/core/cars';
import { builtInCurves, encodeShare } from '../src/core/road';
import { mphToMps, roughSlowDown, SURFACES } from '../src/core/sim';
import { questionOf } from '../src/app/drive/course';
import { readAddress, writeAddress } from '../src/app/route/address';
import type { TableVisit } from '../src/app/table/table';
import { aCar, aSpeed } from '../src/app/ui/choices';

const civic: OwnCar = { name: '2019 Honda Civic sedan & friends', shape: 'sedan', spec: { ...STARTERS[1].spec, mass: 1277 } };
const visit = (more: Partial<TableVisit> = {}): TableVisit => ({ curve: builtInCurves[4], name: builtInCurves[4].name, speed: mphToMps(45), surface: 'gravel', car: STARTERS[3], tyres: 'worn', ...more });
const other = { car: STARTERS[0], tyres: 'allSeason' } as const;

describe('the address', () => {
  it('opens on the same board', () => {
    const back = readAddress(writeAddress(visit()), other)!;
    expect(back).toMatchObject({ surface: 'gravel', tyres: 'worn', car: STARTERS[3], name: builtInCurves[4].name });
    expect(back.speed).toBeCloseTo(mphToMps(45), 1);
    expect(back.curve.points).toHaveLength(builtInCurves[4].points.length);
  });
  it('keeps a real car', () => {
    expect(readAddress(writeAddress(visit({ car: civic })), other)!.car).toEqual(civic);
  });
  it('gives whoever opens it the same answer on every road', () => {
    for (const [i, curve] of builtInCurves.entries()) {
      // Hills of its own, so a link that loses them would show.
      const hilly = { ...curve, heights: curve.points.map((_, k) => Math.round(Math.sin(k / (8 + i)) * 60) * 0.1) };
      const mine = visit({ curve: hilly, name: curve.name, speed: mphToMps(30 + (i % 8) * 5) });
      const theirs = readAddress(writeAddress(mine), other)!;
      expect(theirs.curve.at!.lat).toBeCloseTo(curve.at.lat, 5);
      for (const { id } of SURFACES) {
        const [a, b] = [mine, theirs].map((one) => {
          const { road, setup } = questionOf(one.curve, one, id);
          return { ...roughSlowDown(road, setup), curve: road.curve.start };
        });
        expect(b.kind).toBe(a.kind);
        if (a.start !== null) expect(Math.abs(b.curve - b.start! - (a.curve - a.start))).toBeLessThan(0.01);
      }
    }
  });
  it('goes by the grip when the link doesn’t say which road', () => {
    const short = encodeShare({ road: 'skyline-parkway', speed: 16, grip: 0.12 });
    expect(readAddress(`#${short}`, other)!).toMatchObject({ surface: 'ice', ...other, name: 'Skyline Parkway' });
  });
  it('gives up on anything odd', () => {
    for (const hash of ['', '#', '#nonsense', '#AQD8&road=ice', writeAddress(visit()).replace('#A', '#B')]) expect(readAddress(hash, other)).toBeNull();
    const odd = writeAddress(visit()).replace('road=gravel', 'road=lava').replace(/car=[^&]+/, 'car=tank').replace('tires=worn', 'tires=none');
    expect(readAddress(odd, other)!).toMatchObject(other);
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
