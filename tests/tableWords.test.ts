import { afterEach, describe, expect, it } from 'vitest';
import { lineFor, partsOf, plateFor, roadWords } from '../src/app/table/words';
import { distance, units } from '../src/app/units';
import { mphToMps, type SlowDown } from '../src/core/sim';

const was = units.now;
afterEach(() => void (units.now = was));

const parts = { notice: 45.9, slowing: 27.3, spare: 3.2, after: 54.6 };
const slow = (more: Partial<Extract<SlowDown, { kind: 'slow' }>> = {}): SlowDown =>
  ({ kind: 'slow', speed: mphToMps(20), start: 0, tooLate: 100, parts, care: 1, ...more });
const bend = (mph: number) => ({ start: 50, end: 70, left: false, speed: mphToMps(mph) });
const asked = { back: 131, red: true, dry: slow(), speed: mphToMps(40), surface: 'ice' } as const;
const said = (...about: Parameters<typeof lineFor>) => {
  const { start, feet = '', end = '' } = lineFor(...about);
  return (start + feet + end).replaceAll(' ', ' ');
};

describe('the line on the table', () => {
  it('says slowing only where holding the speed would go wrong', () => {
    units.now = 'us';
    expect(said(slow(), asked)).toBe('Start slowing 430 ft before the curve.');
    expect(said(slow(), { ...asked, red: false })).toBe('Ease off 430 ft before the curve.');
    expect(lineFor(slow(), asked).spare).toBe('On the worst ice, braking hard, you’d still slow down in time.');
  });
  it('says nobody could only where that is so', () => {
    units.now = 'us';
    const unsure = { kind: 'unsure', speed: 5, start: null, tooLate: null, why: 'tooSlippery', nobody: true, usual: null, worksAt: mphToMps(15) } as const;
    expect(said(unsure, asked)).toBe('On the worst ice, nobody could slow down here in time. Try 15 mph.');
    expect(said({ ...unsure, nobody: false, worksAt: null }, asked)).toBe('On the worst ice, even careful drivers could slide off here.');
    expect(said({ ...unsure, nobody: false, worksAt: null }, { ...asked, dry: unsure })).toBe('We’re not sure about this one.');
  });
  it('puts the slowest of the two on the sign', () => {
    expect(plateFor(slow({ bend: bend(30) }), true)).toEqual({ speed: mphToMps(20), left: true, before: false });
    expect(plateFor(slow({ bend: bend(15) }), true)).toEqual({ speed: mphToMps(15), left: false, before: true });
  });
  it('takes the distance apart into parts that add up to it', () => {
    const value = (text: string) => Number(text.replace(/\D/g, ''));
    for (const system of ['us', 'metric'] as const) {
      units.now = system;
      for (let k = 0.1; k < 8; k += 0.13) {
        const scaled = { notice: parts.notice * k, slowing: parts.slowing * k, spare: parts.spare * k, after: parts.after * k };
        const back = Object.values(scaled).reduce((sum, v) => sum + v, 0);
        expect(partsOf(scaled, back).reduce((sum, { feet }) => sum + value(feet), 0)).toBe(value(distance(back)));
      }
    }
  });
});

describe('where a curve is on its road', () => {
  it('counts the curves to slow down for, and only those', () => {
    expect(roadWords({ at: 3, of: 11 })).toBe('Curve 3 of 11');
    expect(roadWords({ at: 0, of: 11 })).toBe('11 curves');
    expect(roadWords({ at: 0, of: 1 })).toBe('1 curve');
  });
});
