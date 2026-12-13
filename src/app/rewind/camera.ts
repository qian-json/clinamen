/** Every place the camera goes. There is one camera and it never cuts, so these are all stops on one long move. */
import { MathUtils, Spherical, Vector3 } from 'three';
import type { Framing, Shot, Stage, Subject } from '../../core/world';
import type { Night } from './night';

/** Tall pictures put the words in the sky and the car in the middle. Wide ones put the words beside the car. */
export interface Frame {
  tall: boolean;
  /** A phone on its side, or a small wide window: words on the left, buttons on the right, and the car between them. */
  low: boolean;
  /** How far the pointer pulls the camera, -1 to 1 each way. A frozen world needs a little of this to feel deep. */
  lean: { x: number; y: number };
}

/** Steps the camera aside with the pointer while it keeps looking at the same thing. */
function leaning(out: Framing, { lean }: Frame, reach: number): void {
  const dx = out.look.x - out.eye.x, dz = out.look.z - out.eye.z, l = Math.hypot(dx, dz) || 1;
  out.eye.x += (-dz / l) * lean.x * reach;
  out.eye.z += (dx / l) * lean.x * reach;
  out.eye.y += -lean.y * reach * 0.35;
}

/** Whoever moves the camera from one shot to the next. */
export interface Grip {
  glide(shot: Shot, seconds: number): void;
  cut(shot: Shot): void;
}

/**
 * Both ends of a glide keep following the car. The stage's own glide starts from a fixed spot in the world,
 * and here time often runs backwards while the camera moves, so the car would come back through the lens.
 */
export function makeGrip(view: Stage['view']): Grip {
  let current: Shot | null = null, running = 0;
  const follow = (shot: Shot): Shot => {
    current = shot;
    running = 0;
    return (out, car, seconds) => {
      running = seconds;
      shot(out, car, seconds);
    };
  };
  return {
    cut: (shot) => view.cut(follow(shot)),
    glide(shot, seconds) {
      view.go(follow(current && seconds > 0 ? between(current, running, shot, seconds) : shot), { seconds: 0 });
    },
  };
}

/**
 * Swings around what the two shots look at, so the camera arcs over things and not through them. Coming closer
 * it finds the car first, and going away it pulls back first, so the car never slips out of the picture.
 */
function between(from: Shot, already: number, to: Shot, length: number): Shot {
  const was: Framing = { eye: new Vector3(), look: new Vector3(), fov: 40 };
  const a = new Spherical(), b = new Spherical(), arm = new Vector3();
  let start: Shot | null = from;
  return (out, car, seconds) => {
    to(out, car, seconds);
    if (!start) return;
    if (seconds >= length) {
      start = null;
      return;
    }
    start(was, car, already + seconds);
    const t = MathUtils.smootherstep(seconds, 0, length);
    a.setFromVector3(arm.subVectors(was.eye, was.look));
    b.setFromVector3(arm.subVectors(out.eye, out.look));
    out.look.lerpVectors(was.look, out.look, b.radius < a.radius ? 1 - (1 - t) ** 2 : t * t);
    const turn = Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));
    b.set(a.radius * (b.radius / a.radius) ** t, MathUtils.lerp(a.phi, b.phi, t), a.theta + turn * t);
    out.eye.setFromSpherical(b).add(out.look);
    out.fov = MathUtils.lerp(was.fov, out.fov, t);
  };
}

interface Stop {
  /** Seconds on the clock where the camera gets here. */
  t: number;
  /** Degrees from straight behind the car, towards the inside of the curve. */
  turn: number;
  back: number;
  up: number;
  /** Metres the car sits away from the middle of the picture, towards the outside of the curve. */
  aside: number;
  /** How far above the ground it looks. */
  aim: number;
  fov: number;
}

/** A smooth path through four numbers, from the second to the third. */
function through(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

const KEYS = ['turn', 'back', 'up', 'aside', 'aim', 'fov'] as const;

/**
 * The rewind: from the snowbank, along the side of the car, to a calm place behind it on the straight.
 * It stands on the inside of the curve unless told: `side` is 1 for the left of the car, -1 for the right.
 */
export function film(night: Night, clock: { t: number }, frame: Frame, side = night.road.curve.left ? 1 : -1): Shot {
  const { end, curveAt } = night, off = night.leaves ?? end;
  const stops: Stop[] = [
    { t: end, turn: 17, back: 9, up: 1.5, aside: 2.5, aim: 1.15, fov: 38 },
    { t: off, turn: 27, back: 11.6, up: 2.1, aside: 2.7, aim: 0.75, fov: 38 },
    { t: curveAt - 0.1, turn: 24, back: 10.6, up: 1.75, aside: 2.2, aim: 0.95, fov: 38 },
    { t: curveAt * 0.45, turn: 9, back: 9.6, up: 2, aside: 2, aim: 1.2, fov: 38 },
    { t: 0, turn: 4, back: 9.4, up: 2.1, aside: 2.7, aim: 1.4, fov: 40 },
  ];
  const now = { ...stops[0] };
  return (out, car) => {
    let i = 0;
    while (i < stops.length - 2 && clock.t < stops[i + 1].t) i++;
    const b = stops[i], c = stops[i + 1], a = stops[i - 1] ?? b, d = stops[i + 2] ?? c;
    const f = Math.max(0, Math.min(1, (b.t - clock.t) / Math.max(0.01, b.t - c.t)));
    for (const k of KEYS) now[k] = through(a[k], b[k], c[k], d[k], f);
    const aside = frame.tall ? 0 : now.aside, back = frame.tall ? now.back * 1.04 : now.back;
    around(out, car, car.heading, now.turn * side, back, now.up, aside * side, frame.tall ? now.aim + 0.9 : now.aim);
    out.fov = now.fov;
    leaning(out, frame, 0.55);
  };
}

/** Waiting while the speed is being set: the car clear of the words and the sliders. */
export function waiting(night: Night, clock: { t: number }, frame: Frame): Shot {
  const shot = film(night, clock, frame, 1);
  return (out, car, seconds) => {
    shot(out, car, seconds);
    // The sliders fill the bottom of a tall picture, so the car goes to the middle of it.
    if (frame.tall) out.look.y -= 1.9;
    else if (frame.low) out.look.y -= 1.1;
  };
}

/** Looks at the car from a direction, with the car moved off the middle of the picture. */
function around(out: Framing, car: Subject, heading: number, turn: number, back: number, up: number, aside: number, aim: number) {
  // Behind and to the left is a positive turn.
  const a = heading + Math.PI - (turn * Math.PI) / 180, dx = Math.cos(a), dz = -Math.sin(a);
  out.eye.set(car.at.x + dx * back, car.at.y + up, car.at.z + dz * back);
  // Looking a little to the left of the car leaves it on the right.
  out.look.set(car.at.x + dz * -aside, car.at.y + aim, car.at.z + dx * aside);
}

/** The part of a road that matters: where the car starts, which way it goes and how far it gets. */
export interface Stretch { x: number; y: number; h: number; heading: number; length: number }

/**
 * High up, with the whole stretch in view from the calm start to the snowbank. It doesn't follow the car.
 * The road runs up the right of a wide picture, which leaves the left for the words. `stretch` is read for
 * every picture, so while a slider makes it longer the camera backs away with it. `raised` keeps it clear of
 * the sliders that fill the bottom of a tall picture.
 */
export function overview(stretch: Stretch, frame: Frame, raised = false): Shot {
  const now = { ...stretch };
  let last = 0;
  return (out, _car, seconds) => {
    const k = 1 - Math.exp(-(seconds - last) * 4);
    last = seconds;
    for (const part of ['x', 'y', 'h', 'heading', 'length'] as const) now[part] += (stretch[part] - now[part]) * k;
    const clear = raised && frame.tall, length = now.length * (clear ? 1.12 : 1), c = Math.cos(now.heading), s = Math.sin(now.heading);
    // These put the start of the stretch low in the picture and its end high.
    const back = length * (frame.tall ? 0.6 : 0.48), up = length * (frame.tall ? 0.8 : 0.36), aside = frame.tall ? 0 : length * 0.15;
    const drop = Math.tan(clear ? 0.73 : frame.tall ? 0.6 : 0.43), far = back + length * 0.5;
    out.eye.set(now.x - c * back - s * aside, now.h + up, -now.y + s * back - c * aside);
    out.look.set(out.eye.x + c * far, out.eye.y - drop * far, out.eye.z - s * far);
    out.fov = 42;
    leaning(out, frame, 3);
  };
}

/** Behind and above the car, looking down the road at everything that could still happen. */
export function ahead(frame: Frame): Shot {
  return (out, car) => over(out, car, frame, frame.tall ? { back: 13, up: 6.6, far: 12, aside: 0.9 } : frame.low ? { back: 16, up: 7, far: 15, aside: 1.6 } : { back: 14.5, up: 7, far: 15, aside: 5.2 });
}

/** Higher and farther back, so the fan opens out and you can see where each line ends. */
export function crest(frame: Frame): Shot {
  return (out, car) => over(out, car, frame, frame.tall ? { back: 17, up: 13, far: 17, aside: 1.2 } : { back: 19, up: 10.5, far: 17, aside: 6.2 });
}

function over(out: Framing, car: Subject, frame: Frame, { back, up, far, aside }: { back: number; up: number; far: number; aside: number }): void {
  const c = Math.cos(car.road), s = Math.sin(car.road);
  out.eye.set(car.at.x - c * back - s * aside, car.at.y + up, car.at.z + s * back - c * aside);
  out.look.set(car.at.x + c * far - s * aside, car.at.y - (frame.tall ? 0.2 : frame.low ? 2.4 : 1), car.at.z - s * far - c * aside);
  out.fov = 42;
  leaning(out, frame, 0.8);
}

/** After a drive has gone wrong: from behind the spot where it left the lane, with the car wherever it ended up beyond it. */
export function aftermath(spot: { x: number; y: number; h: number; heading: number }, frame: Frame): Shot {
  return (out, car) => {
    const dx = car.at.x - spot.x, dz = car.at.z + spot.y, far = Math.hypot(dx, dz);
    const along = far > 4 ? Math.atan2(-dz, dx) : spot.heading, c = Math.cos(along), s = Math.sin(along);
    const back = frame.tall ? 11 : 9, off = frame.tall ? 0 : 3.4, reach = far * 0.75 + 2;
    out.eye.set(spot.x - c * back - s * off, spot.h + (frame.tall ? 6.4 : 5), -spot.y + s * back - c * off);
    out.look.set(spot.x + c * reach - s * off, spot.h + (frame.low ? -0.8 : 0.3), -spot.y - s * reach - c * off);
    out.fov = 44;
    leaning(out, frame, 0.5);
  };
}

/**
 * Close behind, for driving. It follows where the car is really going, so a slide shows as the car turning
 * in the picture. `aside` leaves the car that many metres to the right, when there are words to read.
 */
export function behind(frame: Frame, aside = 0): Shot {
  const off = frame.tall ? 0 : aside;
  return (out, car) => {
    const back = frame.tall ? 10 : 8.8, up = frame.tall ? 4 : 3.3;
    const c = Math.cos(car.travel), s = Math.sin(car.travel);
    out.eye.set(car.at.x - c * back - s * off, car.at.y + up, car.at.z + s * back - c * off);
    out.look.set(car.at.x + c * 8 - s * off, car.at.y + (frame.tall ? 0.2 : 0.3), car.at.z - s * 8 - c * off);
    out.fov = 46;
  };
}
