import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { smoothstep } from './random';

/** What a shot looks at: usually the car. Positions are in three.js space. */
export interface Subject {
  at: Vector3;
  /** Where the car points, where it is actually moving, and where the road goes. Radians, simulation sense. */
  heading: number;
  travel: number;
  road: number;
  /** How steeply the ground rises the way it's moving, metres a metre. Roads hardly do, a hillside beside one can. */
  grade: number;
}

export interface Framing {
  eye: Vector3;
  look: Vector3;
  fov: number;
  /** Set it when the camera sits inside something: dragging then turns the head, and the eye stays where it is. */
  inside?: boolean;
}

/** A shot fills in the framing for a subject. `seconds` counts from when the shot began. */
export type Shot = (out: Framing, subject: Subject, seconds: number) => void;

export interface MoveOptions { seconds?: number }

export interface View {
  camera: PerspectiveCamera;
  subject: Subject;
  /** Glide to another shot from wherever the camera is now. */
  go(shot: Shot, options?: MoveOptions): void;
  /** Jump there at once. */
  cut(shot: Shot): void;
  /** Forget all smoothing, for when the subject itself jumps. */
  settle(): void;
  /** Let people drag to look around and pinch or scroll to move closer. Returns a function that stops it. */
  handOver(element: HTMLElement, options?: { closest?: number; farthest?: number }): () => void;
  /** Advance. True while anything is still moving. */
  update(dt: number): boolean;
  /** True when the next picture doesn't follow on from the last one. */
  readonly cutting: boolean;
}

/** What the camera has to stay out of. */
export interface Obstacles {
  ground(x: number, z: number): number;
  /** Pushes a point out of any tree. */
  clear(p: Vector3): void;
}

const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
/** Metres the camera may climb over ground in the way before it comes closer instead. */
const CLIMB = 1.2;
const turn = (from: number, to: number, t: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;

export function makeView(fov: number, obstacles: () => Obstacles | null, wake: () => void): View {
  const camera = new PerspectiveCamera(fov, 1, 0.15, 6000);
  const framing = (): Framing => ({ eye: new Vector3(0, 2, 8), look: new Vector3(), fov });
  const now = framing(), from = framing(), goal = framing();
  const subject: Subject = { at: new Vector3(), heading: 0, travel: 0, road: 0, grade: 0 };
  const smooth: Subject = { at: new Vector3(), heading: 0, travel: 0, road: 0, grade: 0 };
  let shot: Shot = shots.chase();
  let clock = 0, travelled = 1, duration = 1, fresh = true;
  // What the person has added by dragging.
  const hand = { yaw: 0, tilt: 0, zoom: 1, yawNow: 0, tiltNow: 0, zoomNow: 1 };
  // How far up and down they can go from the shot's own tilt.
  const limit = { low: 0, high: 0 };
  const a = new Vector3(), b = new Vector3(), last = new Vector3(), lastLook = new Vector3(), push = new Vector3();

  /** Blend two framings by swinging around what they look at, so the camera arcs instead of cutting through things. */
  function swing(out: Framing, p: Framing, q: Framing, t: number) {
    a.subVectors(p.eye, p.look);
    b.subVectors(q.eye, q.look);
    const ra = a.length(), rb = b.length();
    const ya = Math.atan2(a.z, a.x), yb = Math.atan2(b.z, b.x);
    const ta = Math.asin(MathUtils.clamp(a.y / ra, -1, 1)), tb = Math.asin(MathUtils.clamp(b.y / rb, -1, 1));
    const r = Math.exp(MathUtils.lerp(Math.log(ra), Math.log(rb), t)), y = turn(ya, yb, t), h = MathUtils.lerp(ta, tb, t);
    out.look.lerpVectors(p.look, q.look, t);
    out.eye.set(Math.cos(y) * Math.cos(h), Math.sin(h), Math.sin(y) * Math.cos(h)).multiplyScalar(r).add(out.look);
    out.fov = MathUtils.lerp(p.fov, q.fov, t);
  }

  function byHand(f: Framing) {
    // From inside, the head turns around the eye. From outside, the eye swings around what it looks at.
    const [turns, around, way] = f.inside ? [f.look, f.eye, -1] : [f.eye, f.look, 1];
    a.subVectors(turns, around);
    const r = a.length(), tilt = Math.asin(a.y / r);
    limit.low = (f.inside ? -0.4 : -0.05) - tilt;
    limit.high = (f.inside ? 0.5 : 1.45) - tilt;
    if (!hand.yawNow && !hand.tiltNow && hand.zoomNow === 1) return;
    const y = Math.atan2(a.z, a.x) + hand.yawNow * way, h = tilt + MathUtils.clamp(hand.tiltNow, limit.low, limit.high);
    if (f.inside) f.fov = MathUtils.clamp(f.fov * hand.zoomNow, 20, 80);
    turns.set(Math.cos(y) * Math.cos(h), Math.sin(h), Math.sin(y) * Math.cos(h)).multiplyScalar(f.inside ? r : r * hand.zoomNow).add(around);
  }

  /** How far the eye has to go up to be above the ground under it and over any hump between it and the subject. */
  function rise(f: Framing, o: { ground(x: number, z: number): number }): number {
    let lift = Math.max(0, o.ground(f.eye.x, f.eye.z) + 0.45 - f.eye.y);
    for (let i = 1; i < 5; i++) {
      const t = i / 6;
      const y = MathUtils.lerp(f.eye.y, f.look.y, t);
      const over = o.ground(MathUtils.lerp(f.eye.x, f.look.x, t), MathUtils.lerp(f.eye.z, f.look.z, t)) + 0.15 - y;
      lift = Math.max(lift, over / (1 - t));
    }
    return lift;
  }

  function stayClear(f: Framing, dt: number) {
    const o = obstacles();
    if (!o) return;
    a.copy(f.eye);
    o.clear(a);
    a.sub(f.eye);
    push.lerp(a, fresh ? 1 : follow(6, dt));
    f.eye.add(push);
    if (f.inside) {
      f.eye.y = Math.max(f.eye.y, o.ground(f.eye.x, f.eye.z) + 0.45);
      return;
    }
    // A hill behind: the camera comes in closer before it climbs, so it never ends up looking straight down.
    let lift = rise(f, o);
    for (let k = 0; lift > CLIMB && k < 6; k++) {
      f.eye.lerp(f.look, 0.12);
      lift = rise(f, o);
    }
    f.eye.y += lift;
  }

  const view: View = {
    camera,
    subject,
    get cutting() {
      return fresh;
    },
    go(next, { seconds = 1.6 } = {}) {
      from.eye.copy(now.eye);
      from.look.copy(now.look);
      from.fov = now.fov;
      shot = next;
      clock = 0;
      travelled = 0;
      duration = Math.max(0.001, seconds);
      hand.yaw = hand.tilt = hand.yawNow = hand.tiltNow = 0;
      hand.zoom = hand.zoomNow = 1;
      wake();
    },
    cut(next) {
      view.go(next, { seconds: 0 });
      fresh = true;
    },
    settle() {
      fresh = true;
      wake();
    },
    handOver(element, { closest = 0.45, farthest = 2.5 } = {}) {
      const down = new Map<number, { x: number; y: number }>();
      const press = (e: PointerEvent) => {
        down.set(e.pointerId, { x: e.clientX, y: e.clientY });
        element.setPointerCapture(e.pointerId);
      };
      const move = (e: PointerEvent) => {
        const p = down.get(e.pointerId);
        if (!p) return;
        const others = [...down.values()].filter((q) => q !== p);
        const before = others.length ? Math.hypot(p.x - others[0].x, p.y - others[0].y) : 0;
        if (!others.length) {
          hand.yaw += (e.clientX - p.x) * 0.0055;
          hand.tilt = MathUtils.clamp(hand.tilt + (e.clientY - p.y) * 0.004, limit.low, limit.high);
        }
        p.x = e.clientX;
        p.y = e.clientY;
        if (before) zoom(before / Math.max(1, Math.hypot(p.x - others[0].x, p.y - others[0].y)));
        wake();
      };
      const lift = (e: PointerEvent) => down.delete(e.pointerId);
      const wheel = (e: WheelEvent) => {
        e.preventDefault();
        zoom(Math.exp(e.deltaY * 0.0012));
        wake();
      };
      const zoom = (by: number) => { hand.zoom = MathUtils.clamp(hand.zoom * by, closest, farthest); };
      element.addEventListener('pointerdown', press);
      element.addEventListener('pointermove', move);
      element.addEventListener('pointerup', lift);
      element.addEventListener('pointercancel', lift);
      element.addEventListener('wheel', wheel, { passive: false });
      return () => {
        element.removeEventListener('pointerdown', press);
        element.removeEventListener('pointermove', move);
        element.removeEventListener('pointerup', lift);
        element.removeEventListener('pointercancel', lift);
        element.removeEventListener('wheel', wheel);
      };
    },
    update(dt) {
      const k = fresh ? 1 : follow(9, dt), slow = fresh ? 1 : follow(3.2, dt);
      smooth.at.lerp(subject.at, k);
      smooth.heading = turn(smooth.heading, subject.heading, k);
      smooth.travel = turn(smooth.travel, subject.travel, slow);
      smooth.road = turn(smooth.road, subject.road, slow);
      smooth.grade += (subject.grade - smooth.grade) * slow;

      clock += dt;
      goal.fov = fov;
      goal.inside = false;
      shot(goal, smooth, clock);
      const reach = fresh ? 1 : follow(12, dt);
      hand.yawNow += (hand.yaw - hand.yawNow) * reach;
      hand.tiltNow += (hand.tilt - hand.tiltNow) * reach;
      hand.zoomNow += (hand.zoom - hand.zoomNow) * reach;
      byHand(goal);
      travelled = fresh ? 1 : Math.min(1, travelled + dt / duration);
      if (travelled < 1) swing(now, from, goal, ease(travelled));
      else {
        now.eye.copy(goal.eye);
        now.look.copy(goal.look);
        now.fov = goal.fov;
      }
      now.inside = goal.inside && travelled === 1;
      stayClear(now, dt);
      fresh = false;

      camera.position.copy(now.eye);
      camera.up.set(0, 1, 0);
      camera.lookAt(now.look);
      // Tall, narrow screens see a wider angle, so the road still fits from side to side.
      const narrow = Math.max(1, 0.74 / camera.aspect);
      const seen = narrow === 1 ? now.fov : MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(now.fov / 2)) * narrow));
      if (camera.fov !== seen) {
        camera.fov = seen;
        camera.updateProjectionMatrix();
      }
      const moved = last.distanceToSquared(now.eye) + lastLook.distanceToSquared(now.look) > 1e-8;
      last.copy(now.eye);
      lastLook.copy(now.look);
      return moved || travelled < 1;
    },
  };
  return view;
}

/** Puts the eye `back` metres behind, `side` to the left and `up` above a point, along a direction. */
function place(out: Framing, at: Vector3, direction: number, back: number, side: number, up: number) {
  const c = Math.cos(direction), s = Math.sin(direction);
  out.eye.set(at.x - c * back - s * side, at.y + up, at.z + s * back - c * side);
}

/**
 * Ready-made shots. Each returns a Shot, so `view.go(shots.side())` is all it takes. Write your own
 * by filling in `out.eye`, `out.look` and `out.fov`, and `out.inside` if it sits in the car.
 */
export const shots = {
  /** Behind and above, like a film car following. Follows the direction of travel, so a slide shows. */
  chase({ distance = 8.5, height = 2.7, side = 0, ahead = 5, fov = 42, along = 'travel' as 'travel' | 'road' | 'heading' } = {}): Shot {
    return (out, car) => {
      place(out, car.at, car[along], distance, side, height);
      out.look.set(car.at.x + Math.cos(car[along]) * ahead, car.at.y + 0.9, car.at.z - Math.sin(car[along]) * ahead);
      out.fov = fov;
    };
  },
  /** Circles the car. `angle` is in degrees from straight behind, to the left. `turning` is degrees per second. */
  orbit({ distance = 8, angle = 35, tilt = 12, turning = 0, fov = 34, height = 0.7 } = {}): Shot {
    return (out, car, seconds) => {
      const h = MathUtils.degToRad(tilt);
      place(out, car.at, car.road - MathUtils.degToRad(angle + turning * seconds), distance * Math.cos(h), 0, height + distance * Math.sin(h));
      out.look.copy(car.at).y += height;
      out.fov = fov;
    };
  },
  /** Rises and pulls back from the car to see the whole curve. */
  crane({ from = 3, to = 34, back = 46, seconds: time = 5, ahead = 22, fov = 42 } = {}): Shot {
    return (out, car, seconds) => {
      const t = smoothstep(0, time, seconds);
      place(out, car.at, car.road, MathUtils.lerp(10, back, t), 0, MathUtils.lerp(from, to, t));
      out.look.set(car.at.x + Math.cos(car.road) * ahead * t, car.at.y + 0.5, car.at.z - Math.sin(car.road) * ahead * t);
      out.fov = fov;
    };
  },
  /** Straight down, with the road running up the screen. */
  above({ height = 60, ahead = 18, fov = 38 } = {}): Shot {
    return (out, car) => {
      place(out, car.at, car.road, 0.01 * height - ahead, 0, height);
      out.look.set(car.at.x + Math.cos(car.road) * ahead, car.at.y, car.at.z - Math.sin(car.road) * ahead);
      out.fov = fov;
    };
  },
  /** Through the windscreen. */
  driver({ fov = 58 } = {}): Shot {
    return (out, car) => {
      place(out, car.at, car.heading, -0.35, 0.38, 1.16);
      out.look.set(out.eye.x + Math.cos(car.heading) * 20, out.eye.y - 0.7, out.eye.z - Math.sin(car.heading) * 20);
      out.fov = fov;
      out.inside = true;
    };
  },
  /** A fixed camera somewhere in the world, looking at the car or at a point. */
  fixed(eye: Vector3, look?: Vector3, fov = 36): Shot {
    return (out, car) => {
      out.eye.copy(eye);
      if (look) out.look.copy(look);
      else out.look.copy(car.at).y += 0.7;
      out.fov = fov;
    };
  },
};
