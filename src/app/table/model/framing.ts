/** Where the camera stands, as a few numbers that can be blended, and two ways of working them out. */
import { PerspectiveCamera, Vector3 } from 'three';

export interface Frame {
  /** The spot to look at, in the model's own metres. */
  x: number;
  y: number;
  height: number;
  /** Which way the camera looks: 0 is away from you, and how steeply down. Radians. */
  turn: number;
  tilt: number;
  /** Metres from the camera to that spot, and the angle of view in degrees. */
  away: number;
  view: number;
  /** Metres nearer and farther than that spot that stay nearly sharp. */
  sharp: number;
  /** Where in the window that spot lands, as shares of its width and height. */
  left: number;
  top: number;
}

/** The free part of the window, as shares of it: left, top, right, bottom. */
export type Free = [number, number, number, number];
export type Angle = Pick<Frame, 'x' | 'y' | 'height' | 'turn' | 'tilt' | 'view' | 'sharp'>;

const KEYS = ['x', 'y', 'height', 'turn', 'tilt', 'away', 'view', 'sharp', 'left', 'top'] as const;

export function blend(from: Frame, to: Frame, t: number): Frame {
  const out = { ...from };
  for (const key of KEYS) out[key] = from[key] + (to[key] - from[key]) * t;
  return out;
}

/** Words in a bottom corner of the window that the board stays clear of: how far in they reach, and how far up. */
export interface Words {
  side: 'left' | 'right';
  inner: number;
  top: number;
}

/** As close as it can be with every one of these spots inside the free part, and none of them behind the words. */
export function fit(angle: Angle, spots: readonly [number, number, number][], [l, t, r, b]: Free, aspect: number, words?: Words): Frame {
  const half = Math.tan((angle.view * Math.PI) / 360);
  const [ct, st, cp, sp] = [Math.cos(angle.turn), Math.sin(angle.turn), Math.cos(angle.tilt), Math.sin(angle.tilt)];
  // Every spot as the camera sees it: to the right, up, and farther away than the middle.
  const seen = spots.map(([x, y, h]) => {
    const [dx, dy, dh] = [x - angle.x, y - angle.y, h - angle.height];
    const ahead = dx * st + dy * ct;
    return [dx * ct - dy * st, dh * cp + ahead * sp, ahead * cp - dh * sp];
  });
  const place = (away: number) => {
    const at = seen.map(([side, up, far]) => [side / (2 * half * (away + far) * aspect), -up / (2 * half * (away + far))]);
    const [xs, ys] = [at.map(([x]) => x), at.map(([, y]) => y)];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // In the middle, or as far from the words as it can get.
    const [left, top] = words ? [words.side === 'left' ? r - x1 : l - x0, t - y0] : [(l + r) / 2 - (x0 + x1) / 2, (t + b) / 2 - (y0 + y1) / 2];
    const clear = (x: number, y: number) => !words || y < words.top || (words.side === 'left' ? x > words.inner : x < words.inner);
    const fits = x1 - x0 <= r - l && y1 - y0 <= b - t && at.every(([x, y]) => clear(x + left, y + top));
    return { left, top, fits };
  };
  let [near, far] = [Math.max(...seen.map(([, , z]) => -z)) + 1, 4000];
  for (let i = 0; i < 40; i++) {
    const middle = (near + far) / 2;
    if (place(middle).fits) far = middle;
    else near = middle;
  }
  const { left, top } = place(far);
  return { ...angle, away: far, left, top };
}

const look = new Vector3();

export function aim(camera: PerspectiveCamera, frame: Frame, width: number, height: number): void {
  const { away } = frame;
  look.set(frame.x, frame.height, -frame.y);
  const flat = Math.cos(frame.tilt) * away;
  camera.position.set(look.x - Math.sin(frame.turn) * flat, look.y + Math.sin(frame.tilt) * away, look.z + Math.cos(frame.turn) * flat);
  camera.lookAt(look);
  camera.fov = frame.view;
  camera.aspect = width / height;
  camera.near = Math.max(0.3, away * 0.15);
  camera.far = away + 600;
  // Shift the picture so the spot lands where the frame wants it.
  camera.setViewOffset(width, height, (0.5 - frame.left) * width, (0.5 - frame.top) * height, width, height);
  camera.updateMatrixWorld();
}
