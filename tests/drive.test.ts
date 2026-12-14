import { describe, expect, it } from 'vitest';
import { courseOn, speedFor, wholeRoad, type Course } from '../src/app/drive/course';
import { calmFor, felt, rateAt } from '../src/app/drive/pace';
import { startRide, type Ride } from '../src/app/drive/ride';
import { STARTERS } from '../src/core/cars';
import { builtInCurve } from '../src/core/road';
import { gripOn, lastChance, mphToMps, slowDown, SURFACES, type SurfaceId } from '../src/core/sim';

const PICTURE = 1 / 60;

function courseFor(id: string, mph: number, surface: SurfaceId): Course {
  const whole = wholeRoad(builtInCurve(id)!);
  const setup = { speed: mphToMps(mph), grip: gripOn(surface, 'allSeason'), car: STARTERS[2].spec, surface };
  return courseOn(whole, setup, slowDown(whole, setup));
}

/** Plays a drive picture by picture. `hands` fills in what the person asks for. Gives the ride and how long the curve took to come. */
function play(course: Course, hands?: (ride: Ride, pull: { x: number; y: number }, time: number) => void, show = false): { ride: Ride; wait: number } {
  const ride = startRide(course, show), pull = { x: 0, y: 0 };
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
  const fast = ride.state.s > course.slow.start! && ride.state.u > speedFor(course, ride.state.s) + 0.6;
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
    expect(speedFor(course, slow.start!)).toBeCloseTo(setup.speed, 5);
    expect(speedFor(course, (slow.start! + road.curve.start) / 2)).toBeLessThan(setup.speed);
    expect(speedFor(course, road.curve.start)).toBeCloseTo(slow.speed, 5);
  });
});

describe('how fast time runs', () => {
  it('never lets a long way feel long, and leaves a short one alone', () => {
    for (const way of [2, 7.9, 8.1, 12, 20]) expect(felt(way, calmFor(way))).toBeLessThanOrEqual(8.01);
    // 75 mph on bare ice.
    expect(felt(30, calmFor(30))).toBeLessThan(10.5);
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
      const film = ride.record(), answer = lastChance(course.road, film, course.setup);
      expect(answer.t, id).not.toBeNull();
      expect(answer.hopelessFrom!, id).toBeLessThan(film.leftLaneAt!);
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
});
