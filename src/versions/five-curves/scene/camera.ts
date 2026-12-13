import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

/** Where to stand and which way to face. The horizon never tilts and never moves: see `Lens`. */
export interface Framing {
  eye: Vector3;
  /** Direction the camera faces, in radians, simulation sense. */
  yaw: number;
  /** Longer lens above 1. */
  zoom: number;
  /** Moves the picture sideways, as a share of its width. */
  shift: number;
}
export const framing = (): Framing => ({ eye: new Vector3(), yaw: 0, zoom: 1, shift: 0 });

/** Share of the picture above the horizon. */
export const horizonAt = (width: number, height: number): number => (width < height ? 0.47 : 0.46);

/** Pixels per unit of slope: something 1 m wide at distance d is this many pixels / d wide. */
export const focalOf = (width: number, height: number): number => Math.min(height * 1.5, width * 1.75);

/**
 * A camera with a shifting lens, the way architecture is photographed: it always looks level, and the
 * picture is slid up or down instead. Upright things stay upright and the horizon sits at one height, so
 * every moment is composed like a printed poster.
 */
export function makeLens() {
  const camera = new PerspectiveCamera();
  camera.matrixAutoUpdate = false;
  const near = 0.5, far = 5000;
  let focal = 1, horizon = 1;
  return {
    camera,
    get focal() { return focal; },
    get horizon() { return horizon; },
    set(f: Framing, width: number, height: number) {
      horizon = height * horizonAt(width, height);
      focal = focalOf(width, height) * f.zoom;
      const k = near / focal, slide = f.shift * width;
      camera.projectionMatrix.makePerspective((-width / 2 - slide) * k, (width / 2 - slide) * k, horizon * k, (horizon - height) * k, near, far);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      camera.position.copy(f.eye);
      camera.rotation.set(0, f.yaw - Math.PI / 2, 0);
      camera.updateMatrix();
      camera.updateMatrixWorld();
    },
  };
}
export type Lens = ReturnType<typeof makeLens>;

const turn = (from: number, to: number, t: number): number => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;
const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Glides between ways of framing the picture. A shot fills in a framing every picture. */
export type Shot = (out: Framing) => void;

export function makeOperator() {
  const now = framing(), from = framing(), goal = framing();
  let shot: Shot = () => {}, travelled = 1, seconds = 1;
  return {
    now,
    cut(next: Shot) {
      shot = next;
      travelled = 1;
    },
    go(next: Shot, time: number) {
      copy(from, now);
      shot = next;
      travelled = 0;
      seconds = time;
    },
    /** True while the camera is still on its way. */
    update(dt: number): boolean {
      shot(goal);
      if (travelled >= 1) {
        copy(now, goal);
        return false;
      }
      travelled = Math.min(1, travelled + dt / seconds);
      const t = ease(travelled);
      now.eye.lerpVectors(from.eye, goal.eye, t);
      now.yaw = turn(from.yaw, goal.yaw, t);
      now.zoom = MathUtils.lerp(from.zoom, goal.zoom, t);
      now.shift = MathUtils.lerp(from.shift, goal.shift, t);
      return true;
    },
  };
}

function copy(a: Framing, b: Framing) {
  a.eye.copy(b.eye);
  a.yaw = b.yaw;
  a.zoom = b.zoom;
  a.shift = b.shift;
}
