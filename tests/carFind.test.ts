import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CAR_CREDIT, findCars, middleHeight, STARTERS } from '../src/core/cars';
import { HEIGHTS } from '../src/core/cars/heights';

const file = new URL('../src/core/cars/list.bin', import.meta.url);
beforeAll(() => { vi.stubGlobal('fetch', async () => new Response(await readFile(file))); });
const names = async (text: string) => (await findCars(text)).map((c) => c.name);
const first = async (text: string) => (await names(text))[0];

describe('looking up a car', () => {
  it('stays a small file', async () => {
    expect((await readFile(file)).length).toBeLessThan(60_000);
  });

  it.each([
    ['civic', /^Honda Civic sedan, 20/], ['2015 f150', /^2015 Ford F-150 /], ['rav 4', /^Toyota RAV4, /], ['chevy silverado', /^Chevrolet Silverado 1500 crew cab/],
    ['tesla 3', /^Tesla Model 3, /], ['crv 2018', /^2018 Honda CR-V$/], ['silvrado 2012', /^2012 Chevrolet Silverado 1500/], ['toyta corola', /^Toyota Corolla sedan/],
    ['hyndai tuscon', /^Hyundai Tucson, /], ['mazda 3 2014', /^2014 Mazda3 sedan$/], ['328i 2014', /^2014 BMW 3 Series sedan$/], ['rx350', /^Lexus RX, /],
    ['mercedes c300', /^Mercedes-Benz C-Class/], ['FORD F-150 Lariat 2021', /^2021 Ford F-150 crew cab$/], ['x5 18', /^2018 BMW X5$/], ['vw golf', /^Volkswagen Golf hatchback/],
    ['grand caravan 2013', /^2013 Dodge Grand Caravan$/], ['ram 1500 2019', /^2019 Ram 1500 crew cab$/], ['model y', /^Tesla Model Y/], ['equinox ev', /^Chevrolet Equinox EV/],
    ['honda civic coupe 2017', /^2017 Honda Civic coupe$/], ['camry hybrid', /^Toyota Camry hybrid/], ['wrangler', /^Jeep Wrangler/], ['mini cooper s', /^Mini Cooper/], ['civic lx', /^Honda Civic sedan/], ['red jeep wrangler rubicon 2019', /^2019 Jeep Wrangler/],
    ['outlander sport', /^Mitsubishi Outlander Sport/], ['rvr 2015', /^2015 Mitsubishi Outlander Sport \(RVR\)$/], ['rogue sport', /^Nissan Rogue Sport/],
  ])('understands "%s"', async (text, name) => {
    expect(await first(text)).toMatch(name);
  });

  it('gives at most 8, the newest of each first, and nothing for nonsense', async () => {
    for (const text of ['honda', 'civic', 'f-150', 'truck', 'a', '2']) expect((await findCars(text)).length).toBeLessThanOrEqual(8);
    const hondas = await names('honda');
    expect(hondas).toHaveLength(8);
    expect(new Set(hondas.map((n) => n.split(' ')[1])).size).toBe(8);
    for (const text of ['', '   ', 'qwxzjk', '2015', '!!']) expect(await findCars(text)).toEqual([]);
  });

  it('says what it found in numbers that make sense', async () => {
    for (const text of ['civic', 'f150', 'sienna', 'smart', 'suburban', 'miata', 'sprinter', 'tesla', 'leaf', 'mini', 'ram', 'bmw', 'kia', 'subaru', 'jeep', 'porsche']) {
      const found = await findCars(text);
      expect(found.length, text).toBeGreaterThan(0);
      for (const { name, spec: s } of found) {
        expect(s.length, name).toBeGreaterThan(2.4);
        expect(s.length, name).toBeLessThan(7.5);
        expect(s.wheelbase, name).toBeLessThan(s.length);
        expect(s.width, name).toBeGreaterThan(1.4);
        expect(s.width, name).toBeLessThan(2.5);
        expect(s.tall, name).toBeGreaterThan(1.1);
        expect(s.tall, name).toBeLessThan(2.9);
        expect(s.mass, name).toBeGreaterThan(650);
        expect(s.mass, name).toBeLessThan(4600);
        expect(s.frontShare, name).toBeGreaterThan(0.35);
        expect(s.frontShare, name).toBeLessThan(0.7);
        expect(s.height, name).toBeGreaterThan(0.4);
        expect(s.height, name).toBeLessThan(0.85);
      }
    }
  });

  it.each([
    ['2019 civic sedan', 'sedan'], ['2017 civic hatchback', 'hatch'], ['2020 rav4', 'suv'], ['2015 f150', 'pickup'], ['2018 sienna', 'van'], ['2005 tahoe', 'suv'],
    ['2016 golf wagon', 'suv'], ['2015 mustang', 'sedan'], ['2010 yaris hatchback', 'hatch'], ['2012 transit connect', 'van'], ['2022 maverick', 'pickup'],
  ])('gives a %s the shape of a %s', async (text, shape) => {
    expect((await findCars(text))[0].shape).toBe(shape);
  });

  it('puts the middle of the mass where measured cars have it', () => {
    expect(middleHeight(1.45, 'sedan')).toBeCloseTo(0.54, 1);
    expect(middleHeight(1.45, 'sedan', true)).toBeLessThan(middleHeight(1.45, 'sedan'));
    // A van with a high roof is not twice as tippy.
    expect(middleHeight(2.75, 'van')).toBeLessThan(0.8);
    for (const { share } of Object.values(HEIGHTS)) expect(share).toBeGreaterThan(0.3);
    for (const { spec, shape } of STARTERS) expect(spec.height).toBe(middleHeight(spec.tall, shape));
  });

  it('carries the sentence the licence asks for', () => {
    expect(CAR_CREDIT.text).toContain('Contains information licensed under the Open Government Licence – Canada.');
  });
});
