import { describe, expect, it } from 'vitest';
import { courseOn, cutFrom, questionOf, settleRoad, unseen, type Course } from '../src/app/drive/course';
import { calmFor, felt, rateAt } from '../src/app/drive/pace';
import type { Pull } from '../src/app/drive/control';
import { lineFor } from '../src/app/drive/endings';
import { startRide, type Ride } from '../src/app/drive/ride';
import { townAt } from '../src/app/drive/town';
import { STARTERS } from '../src/core/cars';
import { builtInCurve } from '../src/core/road';
import { hopeless, mphToMps, slowDown, SURFACES, type SurfaceId } from '../src/core/sim';

const PICTURE = 1 / 60;

function courseFor(id: string, mph: number, surface: SurfaceId): Course {
  const { road: whole, setup } = questionOf(builtInCurve(id)!, { speed: mphToMps(mph), car: STARTERS[2], tyres: 'allSeason' }, surface);
  const slow = slowDown(whole, setup), cut = unseen(whole, [{ setup, slow }]);
  return courseOn(cutFrom(whole, cut), setup, slow, cut);
}

/** Plays a drive picture by picture. `hands` fills in what the person asks for. Gives the ride and how long the curve took to come. */
function play(course: Course, hands?: (ride: Ride, pull: Pull, time: number) => void, show = false): { ride: Ride; wait: number } {
  const ride = startRide(course, show), pull: Pull = { x: 0, y: 0 };
  let wait = 0;
  for (let time = 0; time < 90 && ride.outcome === 'driving'; time += PICTURE) {
    hands?.(ride, pull, time);
    ride.move(pull, PICTURE);
    if (ride.entry === null) wait = time;
  }
  return { ride, wait };
}

/** Somebody who brakes with a key whenever the plate says they're too fast. */
const watching = (course: Course) => (ride: Ride, pull: { x: number; y: number }) => {
  const fast = ride.state.s > course.slow.start! && ride.state.u > course.most(ride.state.s) + 0.6;
  if (fast) ride.take();
  pull.y += ((fast ? 0.95 : 0) - pull.y) * (1 - Math.exp(-PICTURE * 12));
};

describe('the piece of road', () => {
  it('starts a few seconds before the sign and keeps every spot where it was', () => {
    const { road, slow, from, setup } = courseFor('skyline-parkway', 45, 'ice');
    expect(slow.kind).toBe('slow');
    expect((slow.start! - from) / setup.speed).toBeCloseTo(3, 1);
    expect(from).toBeGreaterThan(40);
    expect(road.curve.start - slow.start!).toBeGreaterThan(300);
    expect(road.x).toHaveLength(road.n);
  });

  it('asks for less and less speed between the sign and the curve', () => {
    const course = courseFor('loveland-pass', 45, 'snow'), { slow, road, setup } = course;
    expect(course.most(slow.start!)).toBeCloseTo(setup.speed, 5);
    expect(course.most((slow.start! + road.curve.start) / 2)).toBeLessThan(setup.speed);
    expect(course.most(road.curve.start)).toBeCloseTo(slow.speed, 5);
  });
});

describe('how fast time runs', () => {
  it('never lets a long way feel long, and leaves a short one alone', () => {
    for (const way of [2, 5.9, 6.1, 12]) expect(felt(way, calmFor(way))).toBeLessThanOrEqual(6.2);
    // 75 mph on bare ice.
    expect(felt(30, calmFor(30))).toBeLessThan(9);
    expect(rateAt(5, calmFor(5), 20)).toBe(1);
    expect(rateAt(0, calmFor(30), 20)).toBe(1);
  });
});

describe('a drive', () => {
  const roads = ['loveland-pass', 'skyline-parkway', 'teton-pass', 'tail-of-the-dragon', 'stevens-pass', 'big-bend'];

  it('is made by anyone who goes by the plate, on every road and surface', () => {
    for (const id of roads) for (const { id: surface } of SURFACES) {
      const course = courseFor(id, 45, surface);
      expect(play(course, watching(course)).ride.outcome, `${id} ${surface}`).toBe('made');
    }
  });

  /** Somebody with a brake key and nothing else: down soon after the sign, and up again when the plate says what the sign says. */
  const pressing = (course: Course) => {
    let down = false, done = false;
    return (ride: Ride, pull: Pull) => {
      const { s, u } = ride.state, lowest = Math.min(course.slow.speed, (course.slow.kind === 'slow' && course.slow.bend?.speed) || Infinity);
      if (!done && s > course.slow.start! + 0.8 * u) down = true;
      if (down && u <= lowest + 0.2) [down, done] = [false, true];
      if (down) ride.take();
      pull.held = down;
      pull.y += ((down ? 0.95 : 0) - pull.y) * (1 - Math.exp(-PICTURE * 12));
    };
  };

  it('brings someone with a brake key to the curve at about the speed on the sign, without a long crawl', () => {
    for (const id of roads) for (const { id: surface } of SURFACES) {
      const course = courseFor(id, 55, surface), { ride, wait } = play(course, pressing(course)), name = `${id} ${surface}`;
      if (course.slow.kind !== 'slow') continue;
      expect(ride.outcome, name).toBe('made');
      expect(Math.abs(ride.entry! - course.slow.speed), name).toBeLessThan(mphToMps(3));
      expect(wait, name).toBeLessThan(surface === 'ice' ? 26 : 16);
    }
  }, 60_000);

  it('stops for someone who holds the brake from the start', () => {
    for (const { id: surface } of SURFACES) {
      const course = courseFor('loveland-pass', 55, surface);
      const { ride } = play(course, (now, pull) => {
        now.take();
        pull.held = true;
        pull.y = 0.95;
      });
      expect(ride.outcome, surface).toBe('stopped');
      expect(ride.entry, surface).toBeNull();
    }
  });

  it('is made by the one who shows how', () => {
    for (const id of roads) for (const { id: surface } of SURFACES) {
      const course = courseFor(id, 45, surface), { ride } = play(course, undefined, true);
      expect(ride.outcome, `${id} ${surface}`).toBe('made');
      expect(ride.entry!).toBeLessThan(course.slow.speed + 0.7);
    }
  });

  it('ends off the road when nobody does anything, within seconds, and it became too late before that', () => {
    for (const id of roads) {
      const course = courseFor(id, 45, 'ice'), { ride, wait } = play(course);
      expect(ride.outcome, id).toBe('lost');
      expect(wait, id).toBeLessThan(13);
      const film = ride.record(), proven = hopeless(course.road, film, course.setup);
      expect(proven.t, id).not.toBeNull();
      expect(proven.t!, id).toBeLessThan(film.leftLaneAt!);
    }
  }, 30_000);

  it('keeps a person in their lane who steers round with a key held down', () => {
    for (const { id: surface } of SURFACES) {
      const course = courseFor('loveland-pass', 45, surface), brake = watching(course), side = course.road.curve.left ? -0.95 : 0.95;
      const { ride } = play(course, (now, pull) => {
        brake(now, pull);
        const turning = now.state.s > course.road.curve.start;
        if (turning) now.take();
        pull.x += ((turning ? side : 0) - pull.x) * (1 - Math.exp(-PICTURE * 7));
      });
      expect(ride.outcome, surface).toBe('made');
    }
  });

  it('lets go of the road for someone who throws the wheel around', () => {
    const { ride } = play(courseFor('loveland-pass', 45, 'snow'), (now, pull, time) => {
      now.take();
      pull.x = Math.sin(time * 5) * 1.3;
    });
    expect(ride.outcome).toBe('lost');
  });

  it('knows a car that stopped short of the curve', () => {
    const course = courseFor('loveland-pass', 45, 'dry');
    const { ride } = play(course, (now, pull) => {
      now.take();
      pull.y = 0.95;
    });
    expect(ride.outcome).toBe('stopped');
    expect(ride.state.s).toBeLessThan(course.road.curve.start);
  });

  it('tells steering off the road from coming in too fast', () => {
    const steered = play(courseFor('loveland-pass', 45, 'snow'), (now, pull, time) => {
      if (time > 1) now.take();
      pull.x = time > 1 ? -1.35 : 0;
    });
    expect(steered.ride.outcome).toBe('lost');
    expect(steered.ride.steeredOff).toBe(true);
    expect(play(courseFor('tail-of-the-dragon', 45, 'snow')).ride.steeredOff).toBe(false);
  });

  it('knows a hill of ice from a foot on the brake', () => {
    // One in ten all the way up.
    const flat = builtInCurve('loveland-pass')!;
    let height = 0;
    const heights = flat.points.map((p, i) => (height += i ? Math.hypot(p.x - flat.points[i - 1].x, p.y - flat.points[i - 1].y) / 10 : 0));
    const curve = { ...flat, heights };
    const { road: whole, setup } = questionOf(curve, { speed: mphToMps(35), car: STARTERS[2], tyres: 'allSeason' }, 'ice');
    const slow = slowDown(whole, setup), cut = unseen(whole, [{ setup, slow }]), { ride } = play(courseOn(cutFrom(whole, cut), setup, slow, cut), undefined, true);
    expect(ride.outcome).toBe('stopped');
    expect(ride.stuck).toBe(true);
  });

  it('can skip the way to the curve, and then the curve', () => {
    const course = courseFor('skyline-parkway', 60, 'ice'), ride = startRide(course, true);
    for (let time = 0; time < 2; time += PICTURE) ride.move({ x: 0, y: 0 }, PICTURE);
    ride.skip(() => {});
    expect(course.road.curve.start - ride.state.s).toBeLessThan(20);
    expect(ride.outcome).toBe('driving');
    ride.skip(() => {});
    expect(ride.outcome).toBe('made');
  });
});

describe('what it says and where it is', () => {
  it('gives every speed its unit, and only promises comfort where that is all there is', () => {
    expect(lineFor('made', mphToMps(17), false, null)).toMatch(/^Made it\. 17\smph at the curve\.$|km\/h at the curve\.$/);
    expect(lineFor('comfort', 20, false, null)).toBe('Made it. Here the sign is for comfort.');
    expect(lineFor('gotAway', 20, false, 'snow')).toBe('Made it. On snow you’d have crashed.');
  });

  it('is a town between houses and not beside a lone farm', () => {
    const house = (x: number, y: number) => ({ corners: [{ x, y }], area: 130 });
    const street = Array.from({ length: 12 }, (_, i) => [house(i * 25, 20), house(i * 25, -20)]).flat();
    const town = townAt({ streets: [], woods: 0, woodsAt: () => 0, buildings: [...street, house(900, 20), house(915, 40)] });
    expect(town(140, 0)).toBe(1);
    // One empty lot changes nothing.
    expect(townAt({ streets: [], woods: 0, woodsAt: () => 0, buildings: street.filter((_, i) => i !== 10) })(125, 0)).toBeGreaterThan(0.9);
    expect(town(900, 0)).toBeLessThan(0.1);
    expect(town(2000, 0)).toBe(0);
  });
});

describe('the question about a curve', () => {
  it('keeps the real way in, and asks for speeds a sign could show', () => {
    const curve = builtInCurve('loveland-pass')!, { road, setup } = questionOf(curve, { speed: mphToMps(45), car: STARTERS[2], tyres: 'allSeason' }, 'snow');
    // The built-in run-up bends before the curve, and it still does.
    const before = road.kappa.slice(Math.round(road.curve.start) - 300, Math.round(road.curve.start) - 60);
    expect(Math.max(...before.map(Math.abs))).toBeGreaterThan(1 / 400);
    const slow = slowDown(road, setup);
    expect(slow.speed / mphToMps(5)).toBeCloseTo(Math.round(slow.speed / mphToMps(5)), 5);
    expect(questionOf(curve, { speed: 10, car: STARTERS[0], tyres: 'worn' }, 'ice').road).toBe(road);
  });

  it('never changes a road once it is settled', async () => {
    const curve = { ...builtInCurve('teton-pass')!, at: undefined }, road = await settleRoad(curve);
    expect(await settleRoad(curve)).toBe(road);
    expect(questionOf(curve, { speed: 20, car: STARTERS[2], tyres: 'allSeason' }, 'dry').road).toBe(road);
  });
});
