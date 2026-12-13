import { expect, test } from 'vitest';
import { builtInCurves, toRoad } from '../../../core/road';
import { mphToMps, type UnitSystem } from '../../../core/sim';
import { REACTION, worseThan } from '../sign/margin';
import { stepFor, wholeDistance } from '../sign/steps';
import { approachTo } from './approach';
import { answerFor, driveFor, startOf } from './brakeAt';

test('a sign leaves room for a late foot, a heavy foot and slicker ice, on every curve that comes with the page', () => {
  for (const curve of builtInCurves) {
    const road = approachTo(toRoad(curve));
    const { start } = road.curve;
    for (const [mph, grip] of [[25, 0.12], [40, 0.12], [60, 0.16], [40, 0.07]]) {
      const speed = mphToMps(mph);
      const answer = answerFor(road, speed, grip, 'us');
      const about = `${curve.id} at ${mph} mph, grip ${grip}`;
      expect(answer.kind, about).not.toBe('unsure');
      if (answer.kind !== 'brake') continue;
      const { slowTo, last, sign } = answer;
      const question = { road, speed, grip, slowTo, from: startOf(road, speed, grip) };
      expect(driveFor(question, Infinity).saved, about).toBe(false);
      expect(driveFor(question, last).saved, about).toBe(true);
      expect(sign + REACTION * speed, about).toBeLessThan(last + 1);
      for (const later of [-20, 0, 0.75 * speed, REACTION * speed]) {
        for (const surface of [grip, worseThan(grip)]) {
          for (const slower of [0, mphToMps(2)]) {
            expect(driveFor({ ...question, slowTo: slowTo - slower }, sign + later, surface).saved, `${about}, ${later.toFixed(0)} m later, grip ${surface}, ${slower} slower`).toBe(true);
          }
        }
      }
      expect(wholeDistance(start - sign, 'us'), about).toBeCloseTo(start - sign, 6);
    }
  }
}, 120_000);

test('no distance on a sign is 0', () => {
  for (const units of ['us', 'metric'] satisfies UnitSystem[]) {
    for (const metres of [-3, -0, 0, 0.01, 0.2, 2, 30.4, 88.3]) {
      const whole = wholeDistance(metres, units);
      expect(whole).toBeGreaterThan(1);
      expect(whole).toBeGreaterThan(metres - 0.1);
    }
  }
  expect(stepFor(290, 'us')).toBe(10);
});
