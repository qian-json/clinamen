import { describe, expect, it } from 'vitest';
import { curveSpeedLimit, mphToMps, type Setup } from '../../../core/sim';
import { builtInCurves } from '../../../core/road';
import { ahead, askAbout, before, driveOf, mixFacts, passed, personBrakes, type Facts } from '../exposure/facts';
import { livelySpeed, madeUp, realPlace, sceneOf } from './place';

const at = (mph: number, grip: number): Setup => ({ speed: mphToMps(mph), grip });

describe('where a photo starts', () => {
  it('leaves room for a person to brake, however icy it gets', () => {
    for (const setup of [at(29, 0.12), at(29, 0.08), at(29, 0.06), at(33, 0.12), at(40, 0.12)]) {
      const { road, from } = madeUp(80, setup);
      expect(road.curve.start - from).toBeGreaterThan(personBrakes({ road, setup }));
    }
  });

  it('does so on every bundled road, at the speed it opens with', () => {
    for (const curve of builtInCurves) {
      const setup = { speed: livelySpeed(curve.radius, 0.12), grip: 0.12 }, { road, from } = realPlace(curve, setup);
      expect(road.curve.start - from, curve.name).toBeGreaterThan(personBrakes({ road, setup }));
    }
  });

  it('has room for a guess on the made-up road, also when a person would need less', () => {
    const { road, from } = madeUp(80, at(24, 0.2), 120);
    expect(road.curve.start - from).toBeGreaterThan(120);
  });

  it('keeps the curve in the same spot in the world whatever the drive', () => {
    const [a, b] = [madeUp(80, at(29, 0.12)), madeUp(140, at(40, 0.2))].map(({ road }) => road.x[road.curve.start]);
    expect(a).toBeCloseTo(b);
  });
});

describe('where a person has to brake', () => {
  const { road, from } = madeUp(80, at(29, 0.12));

  it('moves back as the road gets icier, and is nowhere when the curve holds the speed', () => {
    const far = [0.14, 0.12, 0.1, 0.08].map((grip) => personBrakes({ road, setup: at(29, grip) }));
    expect([...far].sort((a, b) => a - b)).toEqual(far);
    expect(personBrakes({ road, setup: { speed: curveSpeedLimit(80, 0.12) * 0.99, grip: 0.12 } })).toBe(0);
  });

  it('is found again as a moment of the drive', () => {
    const drive = driveOf(sceneOf({ whole: road, road, from }, at(29, 0.12)));
    expect(before({ drive, road }, passed(drive, road.curve.start - 50))).toBeCloseTo(50, 0);
  });
});

describe('facts between two photographs', () => {
  const one: Facts = { road: madeUp(80, at(29, 0.12)).road, setup: at(29, 0.12), crashes: true, person: 60, quick: 50, last: 20, late: 10, hopeless: false, room: 80, tried: 1, settled: true };

  it('run from one to the other', () => {
    const half = mixFacts(one, { ...one, person: 100, last: 40, late: null }, 0.5);
    expect(half.person).toBe(80);
    expect(half.last).toBe(30);
    expect(half.late).toBeNull();
  });
  it('give the distance of the strip itself at once, and keep quiet about the rest until it is known', () => {
    const asked = askAbout(sceneOf(madeUp(80, at(40, 0.12)), at(40, 0.12))), now = ahead(one, asked, false);
    expect(now.person).toBe(personBrakes({ road: asked.road, setup: at(40, 0.12) }));
    expect(now.settled).toBe(false);
    expect(ahead({ ...one, crashes: false }, asked, true)).toMatchObject({ crashes: true, last: null, settled: false });
  });
  it('never mix a crash with no crash', () => {
    expect(mixFacts(one, { ...one, crashes: false, person: 0 }, 0.3)).toBe(one);
  });
});
