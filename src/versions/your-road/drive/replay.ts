/** Watching the three cars: the pace of it, the camera behind them, and the plate over each with its road and speed. */
import { F, STRIDE, type Drive, type Road } from '../../../core/sim';
import type { Shot } from '../../../core/world';
import { el } from '../ui/dom';
import * as say from '../units';
import { pointOn } from './path';
import { SURFACES, type RoadScene } from './scene';

/** Seconds kept on screen once the ice car has come to rest or is clear of the curve. */
const REST = 0.9;
/** The longest anyone watches it plough through the snow, in seconds after it left its lane. */
const LONGEST = 4.2;
/** The quiet stretch between braking and the curve never takes longer than this many seconds. */
const QUIET = 2.4;
/** And neither does the middle of a long bend. */
const BEND = 2.6;
/** How far round the bend a car has to be before anyone believes it made it, in metres, and how long to wait for the last one. */
const [ROUND, WAIT] = [40, 1.6];
/** How slowly time runs while the ice car crosses the edge of its lane. */
const SLOW = 0.28;

export interface Timing {
  /** When there's nothing more to see, on the drives' own clock. */
  over: number;
  /** How fast the clock runs at each moment: 1 is real time. */
  pace(clock: number): number;
}

const ramp = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** When a drive first gets to a spot along the road. */
function reaches(drive: Drive, s: number): number {
  let i = 0;
  while (i < drive.frames - 1 && drive.data[i * STRIDE + F.s] < s) i++;
  return i * drive.dt;
}

/** When a car has stopped for good, or its drive is over. */
function stops({ data, frames, dt }: Drive): number {
  let i = frames - 1;
  while (i > 0 && Math.hypot(data[i * STRIDE + F.u], data[i * STRIDE + F.v]) < 0.5) i--;
  return i * dt;
}

/** Hurries through the quiet part, and slows right down for the moment that matters. */
export function timing(drives: readonly Drive[], flag: number, { start: curve, end }: Road['curve']): Timing {
  const ice = drives[0];
  const out = ice.leftLaneAt;
  // On the worst ice a car can be out of its lane before it even gets to the curve.
  const [braking, turning] = [reaches(ice, flag) + 1.6, Math.min(reaches(ice, curve), out ?? Infinity) - 1.1];
  const hurry = Math.max(1, (turning - braking) / QUIET);
  const round = reaches(ice, Math.min(end, curve + ROUND));
  const all = Math.max(round, Math.min(round + WAIT, Math.max(...drives.map((drive) => reaches(drive, curve + ROUND / 3)))));
  const over = out === null ? Math.min(stops(ice), all) + REST / 2 : Math.min(stops(ice), out + LONGEST) + REST;
  // A long bend gets the same treatment: the way in at its own pace, then on to where it's decided.
  const [inside, decided] = [turning + 2.6, out === null ? over : out - 1];
  const rush = Math.max(out === null ? 1.6 : 1, (decided - inside) / BEND);
  return {
    over,
    pace(clock) {
      const fast = 1 + (hurry - 1) * ramp(braking - 0.5, braking + 0.5, clock) * (1 - ramp(turning - 0.5, turning + 0.5, clock));
      const faster = 1 + (rush - 1) * ramp(inside - 0.5, inside + 0.5, clock) * (1 - ramp(decided - 0.5, decided + 0.5, clock));
      const slow = out === null ? 0 : ramp(out - 0.45, out - 0.1, clock) * (1 - ramp(out + 0.3, out + 0.75, clock));
      return fast * faster * (1 - (1 - SLOW) * slow);
    },
  };
}

/**
 * Close behind your car with the curve always ahead. As the cars come apart it rises and hangs back. When the ice car is
 * going to slide off it waits where the curve begins, so you watch who goes round and who doesn't. When all of them
 * `stay` it goes round with them, high enough to see the whole bend.
 */
export function pursuit(scene: RoadScene, tall: boolean, stay: boolean): Shot {
  const road = scene.road!;
  const { start, left } = road.curve;
  const inside = left ? 1 : -1;
  const now = { back: 7.5, up: 2.5, aside: 0, others: 0, s: -1 };
  let before = 0;
  return (out, _car, seconds) => {
    const dt = Math.max(0, seconds - before);
    before = seconds;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    const [ice, ...rest] = scene.cars;
    const behind = rest.filter((car) => car.apart > 0.05);
    const rear = behind.length ? Math.min(...behind.map((car) => car.s)) : ice.s;
    const spread = Math.min(30, ice.s - rear);
    const near = ramp(start - 55, start + 5, ice.s);
    const round = stay ? ramp(start - 25, start + 40, ice.s) : 0;
    now.back += ((tall ? 9 : 7.5) + spread + Math.min(spread, 5) * 0.8 + near * 3 + round * 13 - now.back) * ease(2.4);
    now.up += (2.5 + spread * 0.22 + near * (tall ? 5 : 4) + round * 9 - now.up) * ease(1.8);
    now.aside += (inside * (spread * 0.1 + near * 2.4) - now.aside) * ease(1.5);
    now.others += ((behind.length ? 0.34 : 0) - now.others) * ease(1.4);
    const s = Math.min(stay ? Infinity : start + 3, ice.s - now.back);
    // A cut to the start of a drive isn't a movement.
    now.s = now.s < 0 || Math.abs(s - now.s) > 25 ? s : now.s + (s - now.s) * ease(9);
    const eye = pointOn(road, now.s, now.aside);
    const ahead = pointOn(road, Math.min(stay ? Infinity : start + 24, now.s + now.back + 11), 0);
    const [x, y] = behind.length ? [behind.reduce((sum, car) => sum + car.x, 0) / behind.length, behind.reduce((sum, car) => sum + car.y, 0) / behind.length] : [ice.x, ice.y];
    // Look up the road at first, and at the cars themselves once they're in the curve.
    const [cx, cy] = [ice.x + (x - ice.x) * now.others, ice.y + (y - ice.y) * now.others];
    out.look.set(ahead.x + (cx - ahead.x) * near * 0.85, 1, -(ahead.y + (cy - ahead.y) * near * 0.85));
    out.eye.set(eye.x, now.up, -eye.y);
    out.fov = 42;
  };
}

export interface Plates {
  /** Puts the plates over the cars as they were just drawn. `ice` is the name for how slick it is. */
  place(drives: readonly Drive[], clock: number, ice: string): void;
  hide(): void;
}

export function createPlates(scene: RoadScene, host: HTMLElement): Plates {
  const plates = SURFACES.map(({ id, name }) => {
    const [title, speed] = [el('b', '', name), el('span')];
    const plate = el('div', `car-plate ${id}`, title, speed);
    host.append(plate);
    return { plate, title, speed };
  });
  const spot = { x: 0, y: 0, w: 0 };
  /** Closer together than this, in pixels, two plates would touch. */
  const [WIDE, HIGH] = [116, 60];

  return {
    hide: () => plates.forEach(({ plate }) => plate.classList.remove('on')),
    place(drives, clock, ice) {
      const taken: { x: number; y: number }[] = [];
      let first = 0;
      scene.cars.forEach((car, i) => {
        const { plate, speed } = plates[i];
        // The ice car's plate stands over its roof. The other two hang beside their cars, so no plate hides one.
        const side = i ? 1.05 : 0;
        scene.stage.toPage(car.x - Math.sin(car.psi) * side, car.y + Math.cos(car.psi) * side, car.height - side, spot);
        const on = car.apart > (i ? 0.5 : 0) && spot.w > 2;
        plate.classList.toggle('on', on);
        if (!on) return;
        let { x, y } = spot;
        if (i) [x, y] = [Math.min(x - WIDE * 0.8, first - WIDE * 1.1), y + 10];
        for (const other of taken) if (Math.abs(x - other.x) < WIDE && Math.abs(y - other.y) < HIGH) y = other.y + HIGH;
        x = Math.max(62, Math.min(innerWidth - 62, x));
        y = Math.max(96, y);
        if (!i) first = x;
        taken.push({ x, y });
        plate.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        const [dx, dy] = [spot.x - x, spot.y - y + 26];
        plate.style.setProperty('--post', `${Math.hypot(dx, dy).toFixed(1)}px`);
        plate.style.setProperty('--lean', `${(-Math.atan2(dx, dy)).toFixed(3)}rad`);
        const { data, dt, frames } = drives[i];
        const frame = Math.min(frames - 1, Math.round(clock / dt)) * STRIDE;
        const now = Math.hypot(data[frame + F.u], data[frame + F.v]);
        const text = now < 0.4 ? 'stopped' : say.speed(now);
        if (speed.textContent !== text) speed.textContent = text;
      });
      // Until they split, it's simply your car.
      const out = drives[0].leftLaneAt;
      const title = scene.cars[1].apart <= 0.1 ? 'You' : out !== null && clock > out ? `${ice}: out of its lane` : ice;
      if (plates[0].title.textContent !== title) plates[0].title.textContent = title;
    },
  };
}
