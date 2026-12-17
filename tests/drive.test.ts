import { describe, expect, it } from 'vitest';
import { courseOn, cutFrom, questionOf, settleRoad, unseen, type Course } from '../src/app/drive/course';
import { pointOn } from '../src/app/drive/path';
import type { Pull } from '../src/app/drive/control';
import { lineFor } from '../src/app/drive/endings';
import { startFreeRide, type FreeRide } from '../src/app/drive/freeRide';
import { startRide, type Ride } from '../src/app/drive/ride';
import { flare, rounded, townAt } from '../src/app/drive/town';
import { STARTERS } from '../src/core/cars';
import { builtInCurve } from '../src/core/road';
import { CAR, hopeless, mphToMps, slowDown, startState, SURFACES, type Road, type Setup, type SurfaceId } from '../src/core/sim';
import { bendAhead, wheelRange } from '../src/app/drive/wheel';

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

/**
 * A person at the wheel, without help: they look ahead along their lane and steer for it, as a finger on the screen would.
 * The steering is worked out the way ride.ts turns a pull into an angle.
 */
function steer(course: Course, ride: Ride, pull: Pull): void {
  const { road, setup } = course, { s, n, psi, u } = ride.state, far = Math.max(7, 0.9 * u);
  const ahead = pointOn(road, s + far), here = pointOn(road, s, n);
  const x = ahead.x - here.x, y = ahead.y - here.y, aside = -Math.sin(psi) * x + Math.cos(psi) * y;
  const angle = Math.atan((2 * CAR.wheelbase * aside) / (x * x + y * y));
  const most = wheelRange(u, setup.grip, bendAhead(road, s, u));
  pull.x = Math.max(-1, Math.min(1, -angle / most));
}

/**
 * Somebody who holds the gas until the plate says they're too fast, then brakes while it does, gives it a little gas when
 * they're well under what it asks, and steers all the way.
 */
const byThePlate = (course: Course) => {
  let warned = false;
  return (ride: Ride, pull: Pull) => {
    const fast = ride.state.s > course.slow.start! && ride.state.u > course.most(ride.state.s) + 0.6;
    warned ||= fast;
    ride.take();
    steer(course, ride, pull);
    const slow = warned && ride.state.u < course.most(ride.state.s) - 1.5;
    pull.y += ((fast ? 0.95 : warned && !slow ? 0 : -0.95) - pull.y) * (1 - Math.exp(-PICTURE * 12));
  };
};

/** Somebody who never sees the sign: gas all the way, and steering. */
const unwarned = (course: Course) => (ride: Ride, pull: Pull) => {
  ride.take();
  steer(course, ride, pull);
  pull.y = -0.95;
};

describe('the piece of road', () => {
  it('starts a few seconds before the sign and keeps every spot where it was', () => {
    const { road, slow, from, setup, begins } = courseFor('loveland-pass', 45, 'dry');
    expect(slow.kind).toBe('slow');
    expect((slow.start! - from) / setup.speed).toBeCloseTo(3, 1);
    expect(begins).toBe(setup.speed);
    expect(road.x).toHaveLength(road.n);
  });

  it('starts past the sign where the way from it is long, at the speed it asks for there', () => {
    const course = courseFor('skyline-parkway', 45, 'ice'), { road, slow, from, begins } = course;
    expect(from).toBeGreaterThan(slow.start!);
    expect(begins).toBeCloseTo(course.most(from), 5);
    let seconds = 0;
    for (let s = from; s < road.curve.start; s += road.ds) seconds += road.ds / course.most(s);
    expect(seconds).toBeLessThan(16.5);
  });

  it('asks for less and less speed between the sign and the curve', () => {
    const course = courseFor('loveland-pass', 45, 'snow'), { slow, road, setup } = course;
    expect(course.most(slow.start!)).toBeCloseTo(setup.speed, 5);
    expect(course.most((slow.start! + road.curve.start) / 2)).toBeLessThan(setup.speed);
    expect(course.most(road.curve.start)).toBeCloseTo(slow.speed, 5);
  });
});

describe('a drive', () => {
  const roads = ['loveland-pass', 'skyline-parkway', 'teton-pass', 'tail-of-the-dragon', 'stevens-pass', 'big-bend'];

  it('waits for the first touch, and then runs in real time', () => {
    const course = courseFor('loveland-pass', 45, 'dry'), ride = startRide(course, false), from = ride.state.s;
    for (let time = 0; time < 2; time += PICTURE) ride.move({ x: 0, y: 0 }, PICTURE);
    expect(ride.started).toBe(false);
    expect(ride.state.s).toBe(from);
    ride.take();
    for (let time = 0; time < 1; time += PICTURE) ride.move({ x: 0, y: -0.95 }, PICTURE);
    expect(ride.state.t).toBeCloseTo(1, 1);
    expect(ride.state.s - from).toBeCloseTo(course.setup.speed, -0.5);
  });

  it('holds the chosen speed while the gas is held, and never goes past it', () => {
    for (const { id: surface } of SURFACES) {
      const course = courseFor('big-bend', 45, surface), { setup, begins } = course, ride = startRide(course, false), pull: Pull = { x: 0, y: -0.95 };
      ride.take();
      let fastest = 0;
      for (let time = 0; time < 3; time += PICTURE) {
        steer(course, ride, pull);
        ride.move(pull, PICTURE);
        fastest = Math.max(fastest, ride.state.u);
      }
      expect(fastest, surface).toBeLessThan(setup.speed + 0.2);
      // Where it starts slower, past the sign, it gets faster.
      expect(ride.state.u, surface).toBeGreaterThan(Math.min(setup.speed - 0.5, begins + 1));
    }
  });

  it('is made by anyone who goes by the plate, on every road and surface', () => {
    for (const id of roads) for (const { id: surface } of SURFACES) {
      const course = courseFor(id, 45, surface);
      expect(play(course, byThePlate(course)).ride.outcome, `${id} ${surface}`).toBe('made');
    }
  }, 60_000);

  it('stops for someone who holds the brake from the start', () => {
    for (const { id: surface } of SURFACES) {
      const course = courseFor('loveland-pass', 55, surface);
      const { ride } = play(course, (now, pull) => {
        now.take();
        steer(course, now, pull);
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
      expect(ride.entry!).toBeLessThan(course.slow.speed + 1);
    }
  });

  it('ends off the road for somebody who never sees the sign, within seconds, and it became too late before that', () => {
    for (const id of roads) {
      const course = courseFor(id, 45, 'ice'), { ride, wait } = play(course, unwarned(course));
      expect(ride.outcome, id).toBe('lost');
      // Real time, on ice: the sign is far back.
      expect(wait, id).toBeLessThan(30);
      const film = ride.record(), proven = hopeless(course.road, film, course.setup);
      expect(proven.t, id).not.toBeNull();
      expect(proven.t!, id).toBeLessThan(film.leftLaneAt! + 0.01);
    }
  }, 30_000);

  it('lets go of the road for someone who throws the wheel around', () => {
    const { ride } = play(courseFor('loveland-pass', 45, 'snow'), (now, pull, time) => {
      now.take();
      pull.x = Math.sin(time * 5) * 1.3;
    });
    expect(ride.outcome).toBe('lost');
  });

  it('tells steering off the road from coming in too fast', () => {
    const course = courseFor('loveland-pass', 45, 'snow'), steered = play(course, (now, pull, time) => {
      now.take();
      steer(course, now, pull);
      pull.y = -0.95;
      if (time > 1) pull.x = -1.35;
    });
    expect(steered.ride.outcome).toBe('lost');
    expect(steered.ride.steeredOff).toBe(true);
    const fast = courseFor('tail-of-the-dragon', 45, 'snow');
    expect(play(fast, unwarned(fast)).ride.steeredOff).toBe(false);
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

describe('free drive', () => {
  const freeOn = (id: string, surface: SurfaceId) => {
    const { road, setup } = questionOf(builtInCurve(id)!, { speed: mphToMps(45), car: STARTERS[2], tyres: 'allSeason' }, surface);
    const { start, end } = road.curve, curves = [{ start, end }];
    return { road, setup, ride: startFreeRide(road, setup, startState(road, { ...setup, speed: 0 }, start - 400), () => curves, false) };
  };
  /** Steering along the road, as in the drive to one curve, with gas to a speed and the brake above it. */
  const drive = (ride: FreeRide, road: Road, setup: Setup, speed: number, seconds: number) => {
    const course = { road, setup, slow: { kind: 'fine', speed, start: null, tooLate: null }, from: 0, begins: 0, most: () => Infinity } as Course;
    const pull: Pull = { x: 0, y: 0 };
    ride.take();
    for (let time = 0; time < seconds && ride.outcome === 'driving'; time += PICTURE) {
      steer(course, ride, pull);
      pull.y = ride.state.u > speed + 0.5 ? 0.95 : ride.state.u < speed - 0.5 ? -0.95 : 0;
      ride.move(pull, PICTURE);
    }
  };

  it('stands until the first touch, and then goes as fast as the gas takes it', () => {
    const { road, setup, ride } = freeOn('loveland-pass', 'dry'), from = ride.state.s;
    for (let time = 0; time < 1; time += PICTURE) ride.move({ x: 0, y: -0.95 }, PICTURE);
    expect(ride.state.s).toBe(from);
    drive(ride, road, setup, mphToMps(30), 8);
    expect(ride.state.u).toBeGreaterThan(mphToMps(25));
    expect(ride.outcome).toBe('driving');
  });

  it('counts a curve driven round, and a crash when somebody comes far too fast', () => {
    const slow = freeOn('loveland-pass', 'dry');
    drive(slow.ride, slow.road, slow.setup, mphToMps(25), 70);
    expect(slow.ride.made).toBe(1);
    // Loveland's run-up is too steep to climb on ice, so this is the Dragon, dry.
    const fast = freeOn('tail-of-the-dragon', 'dry');
    drive(fast.ride, fast.road, fast.setup, mphToMps(75), 40);
    expect(fast.ride.outcome).toBe('lost');
  });

  it('turns around for somebody who stands still with the wheel turned all the way', () => {
    const { ride } = freeOn('loveland-pass', 'dry');
    ride.take();
    for (let time = 0; time < 1.2; time += PICTURE) ride.move({ x: 0.95, y: 0 }, PICTURE);
    expect(ride.turning).toBeGreaterThanOrEqual(1);
  });
});

describe('what it says and where it is', () => {
  it('gives every speed its unit, and only promises comfort where that is all there is', () => {
    expect(lineFor('made', mphToMps(17), false, null)).toMatch(/^Made it\. 17\smph at the curve\.$|km\/h at the curve\.$/);
    expect(lineFor('comfort', 20, false, null)).toBe('Made it. This sign is just for comfort.');
    expect(lineFor('gotAway', 20, false, 'snow')).toBe('Made it. On snow you’d have crashed.');
  });

  it('says where they started braking against the sign, when that was theirs', () => {
    expect(lineFor('made', 20, false, null, 30)).toMatch(/^Made it\. You braked 100\sft before the sign\.$|^Made it\. You braked 30\sm before the sign\.$/);
    expect(lineFor('made', 20, false, null, -12)).toMatch(/^Made it\. You braked (40\sft|10\sm) past the sign\.$/);
    expect(lineFor('made', 20, false, null, 2)).toBe('Made it. You braked at the sign.');
    // Without braking, or when it was the one showing how, the speed is what's worth knowing.
    expect(lineFor('made', 20, false, null, -Infinity)).toBe(lineFor('made', 20, false, null));
    expect(lineFor('off', 20, false, null, -Infinity)).toBe('You slid off. You never braked.');
    expect(lineFor('off', 20, false, null, null)).toBe('You slid off.');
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

describe('a side street', () => {
  it('turns a corner along a curve, never with a kink, and keeps its ends', () => {
    const line = [{ x: 0, y: 0 }, ...Array.from({ length: 10 }, (_, i) => ({ x: (i + 1) * 6, y: 0 })), ...Array.from({ length: 10 }, (_, i) => ({ x: 60, y: (i + 1) * 6 }))];
    const smooth = rounded(line);
    expect(smooth[0]).toEqual(line[0]);
    expect(smooth.at(-1)).toEqual(line.at(-1));
    const way = (i: number) => Math.atan2(smooth[i + 1].y - smooth[i].y, smooth[i + 1].x - smooth[i].x);
    for (let i = 1; i < smooth.length - 1; i++) {
      expect(Math.abs(way(i) - way(i - 1))).toBeLessThan(0.2);
      expect(Math.hypot(smooth[i].x - smooth[i - 1].x, smooth[i].y - smooth[i - 1].y)).toBeLessThan(1.01);
    }
    // It stays close to where the map has it.
    expect(Math.min(...smooth.map((p) => Math.hypot(p.x - 60, p.y)))).toBeLessThan(2.5);
  });

  it('widens to meet the main road in a quarter circle', () => {
    expect(flare(0)).toBeCloseTo(4.5);
    expect(flare(4.5)).toBe(0);
    expect(flare(9)).toBe(0);
    for (let past = 0; past < 4.5; past += 0.25) expect(flare(past + 0.25)).toBeLessThanOrEqual(flare(past));
    // Under the road it ends, so nothing shows through on the far side.
    expect(flare(-2)).toBe(0);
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
