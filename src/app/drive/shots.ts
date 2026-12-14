/** Every place the camera goes. It never cuts while you're in here, so these are all stops on one long move. */
import { MathUtils, Spherical, Vector3 } from 'three';
import type { Framing, Shot, Stage, Subject } from '../../core/world';

/** Tall pictures have the buttons under the car, wide ones beside it. */
export interface Frame { tall: boolean }

export interface Glider {
  /** With `along`, what the camera sees now is carried along with the car first, for a shot that was tied to a spot the car is leaving. */
  glide(shot: Shot, seconds: number, along?: boolean): void;
  cut(shot: Shot): void;
}

/**
 * Both ends of a glide keep following the car. The stage's own glide starts from a fixed spot in the world,
 * and here time runs backwards while the camera moves, so the car would come back through the lens.
 */
export function makeGlider(view: Stage['view']): Glider {
  let current: Shot | null = null, running = 0;
  const follow = (shot: Shot, exact = false): Shot => {
    current = shot;
    running = 0;
    return (out, car, seconds) => {
      running = seconds;
      // The stage lets the camera trail behind the car a little. With time racing backwards that would lose the car.
      shot(out, exact ? view.subject : car, seconds);
    };
  };
  return {
    cut: (shot) => view.cut(follow(shot)),
    glide(shot, seconds, along = false) {
      const from = current && along ? carried(current, running) : current;
      view.go(follow(from && seconds > 0 ? between(from, running, shot, seconds) : shot, along), { seconds: 0 });
    },
  };
}

/** A shot as it is at this moment, fixed to the car and turning with the road under it. */
function carried(shot: Shot, already: number): Shot {
  const still: Framing = { eye: new Vector3(), look: new Vector3(), fov: 40 }, up = new Vector3(0, 1, 0);
  let way: number | null = null;
  return (out, car) => {
    if (way === null) {
      shot(still, car, already);
      way = car.road;
      still.eye.sub(car.at);
      still.look.sub(car.at);
    }
    out.eye.copy(still.eye).applyAxisAngle(up, car.road - way).add(car.at);
    out.look.copy(still.look).applyAxisAngle(up, car.road - way).add(car.at);
    out.fov = still.fov;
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

/** Puts the eye behind and above the car, looking `far` metres ahead of it along `way`. */
function trail(out: Framing, { at }: Subject, way: number, back: number, up: number, far: number, aim: number): void {
  const c = Math.cos(way), s = Math.sin(way);
  out.eye.set(at.x - c * back, at.y + up, at.z + s * back);
  out.look.set(at.x + c * far, at.y + aim, at.z - s * far);
}

/**
 * Close behind, for driving. It follows where the car is really going, so a slide shows as the car turning in the
 * picture, and then it swings out a little and opens up.
 */
export function behind(frame: Frame): Shot {
  let swing = 0, before = 0;
  return (out, car, seconds) => {
    const slide = Math.max(-0.4, Math.min(0.4, Math.atan2(Math.sin(car.heading - car.travel), Math.cos(car.heading - car.travel))));
    swing += (slide - swing) * (1 - Math.exp(-3 * Math.max(0, seconds - before)));
    before = seconds;
    trail(out, car, car.travel, frame.tall ? 10 : 8.8, frame.tall ? 4 : 3.3, 8, frame.tall ? 0.2 : 0.3);
    out.eye.x += Math.sin(car.travel) * swing * 5;
    out.eye.z += Math.cos(car.travel) * swing * 5;
    out.fov = 46 + Math.abs(swing) * 16;
  };
}

/** The way in: from where the table looked at it, down to the car. */
export const arriving = (frame: Frame): Shot => (out, car) => {
  trail(out, car, car.road, frame.tall ? 24 : 21, frame.tall ? 17 : 12, 26, 0);
  out.fov = 44;
};

/** Round the curve and gone: a little higher, with the road ahead. */
export const lifted = (frame: Frame): Shot => (out, car) => {
  trail(out, car, car.road, frame.tall ? 15 : 13.5, frame.tall ? 9 : 6.8, 12, -0.6);
  out.fov = 44;
};

/** Over the car and the words painted on the road after it. `nose` is how far the paint starts ahead of the car's middle. */
export const overPaint = (frame: Frame, nose: number): Shot => (out, car, seconds) => {
  // A last slow push, and then it's still.
  const push = 1.2 * (1 - Math.exp(-seconds * 0.9));
  trail(out, car, car.road, (frame.tall ? 14.5 : 14) - push, frame.tall ? 14 : 8.8, nose + (frame.tall ? 5 : 8.5), 0);
  const c = Math.cos(car.road), s = Math.sin(car.road), aside = frame.tall ? 1.8 : 1.5;
  // The words are as wide as the road, and the middle of that is to the left of the car.
  for (const point of [out.eye, out.look]) {
    point.x -= s * aside;
    point.z -= c * aside;
  }
  out.fov = 46;
};

/** After it has gone wrong: from behind the spot where it left the lane, with the car wherever it ended up beyond it. */
export function aftermath(spot: { x: number; y: number; h: number; heading: number }, frame: Frame): Shot {
  return (out, car) => {
    const dx = car.at.x - spot.x, dz = car.at.z + spot.y, far = Math.hypot(dx, dz);
    const along = far > 4 ? Math.atan2(-dz, dx) : spot.heading, c = Math.cos(along), s = Math.sin(along);
    // A fast one goes a long way, so the camera comes after it.
    const chase = Math.max(0, far - 14) * 0.8, back = (frame.tall ? 11 : 9) - chase, reach = far * 0.75 + 2 + chase * 0.2;
    out.eye.set(spot.x - c * back, spot.h + (frame.tall ? 6.4 : 4.6), -spot.y + s * back);
    out.look.set(spot.x + c * reach, spot.h + 0.3, -spot.y - s * reach);
    out.fov = 44;
  };
}
