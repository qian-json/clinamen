import type { Object3D, PerspectiveCamera, Vector3 } from 'three';
import type { Road } from '../../../core/sim';
import { project } from '../../../core/sim';
import type { Shot } from '../../../core/world';
import type { Layout } from './layout';

/** The moment being looked at, with how hard the car is pushing on you. */
export interface Moment { x: number; y: number; psi: number; u: number; v: number; s: number; n: number; ax: number; ay: number }

/**
 * Your head. The horizon stays level and the view stays still. Weight shows in how the car moves around
 * you, because that is what your eyes forgive.
 */
export interface Seat {
  eye: Vector3;
  shot: Shot;
  /** `calm` leaves out every movement that isn't driving. `lockup` is how hard the brakes are fighting for grip, 0 to 1, and `hands` where they turn the wheel, -1 to 1. */
  update(now: Moment, ground: number, dt: number, clock: number, calm: boolean, driving: boolean, lockup: number, hands: number): void;
  /** 0 to 1: how much of the headlights comes straight back off snow ahead. */
  readonly bounce: number;
}

/** How much of a turn of the head shows as the cabin sliding across the picture. All of it would push the screen off the edge. */
const TURNS = 0.35;
const EYE = { ahead: 0.35, left: 0.38, up: 1.2 };

/** Fits the camera to the layout: the lens looks straight ahead, and the picture is shifted to put the horizon where it belongs. */
export function fitLens(camera: PerspectiveCamera, layout: Layout): number {
  const { width, height, focal, horizon } = layout;
  camera.view = { enabled: true, fullWidth: width, fullHeight: height, offsetX: 0, offsetY: height / 2 - horizon, width, height };
  camera.updateProjectionMatrix();
  // The stage widens tall pictures by itself, so that is taken off here.
  const widened = Math.max(1, 0.74 / (width / height));
  return (2 * Math.atan(height / 2 / focal / widened) * 180) / Math.PI;
}

export function makeSeat(road: () => Road, eye: Vector3, cabin: () => Object3D, fov: () => number): Seat {
  let gaze = 0, still = 1, ahead = 0, aside = 0, heading = 0, bounce = 0;
  return {
    eye,
    get bounce() { return bounce; },
    shot(out) {
      out.eye.copy(eye);
      out.look.set(eye.x + Math.cos(heading + gaze) * 20, eye.y, eye.z - Math.sin(heading + gaze) * 20);
      out.fov = fov();
      out.inside = true;
    },
    update(now, ground, dt, clock, calm, driving, lockup, hands) {
      const follow = (rate: number) => 1 - Math.exp(-rate * dt), here = road();
      const c = Math.cos(now.psi), q = Math.sin(now.psi);
      heading = now.psi;
      eye.set(now.x + c * EYE.ahead - q * EYE.left, ground + EYE.up, -(now.y + q * EYE.ahead + c * EYE.left));

      // Eyes drift towards where the road goes next, and come back to the dash when the car stands still.
      const i = Math.min(here.n - 1, Math.max(0, Math.round((now.s + Math.max(8, now.u * 1.3)) / here.ds)));
      const away = Math.atan2(here.y[i] - now.y, here.x[i] - now.x) - now.psi, wanted = driving ? Math.atan2(Math.sin(away), Math.cos(away)) * 0.35 + hands * 0.014 : 0;
      gaze += (Math.max(-0.055, Math.min(0.055, wanted)) - gaze) * follow(3.4);

      ahead += (now.ax - ahead) * follow(5);
      aside += (now.ay - aside) * follow(5);
      const shake = calm ? 0 : Math.min(1, now.u / 16) * (1 + 3 * Math.min(1, Math.max(0, Math.abs(now.n) - 2) / 2));
      const buzz = (a: number, b: number) => (Math.sin(clock * a) + Math.sin(clock * b + 1.7)) * 0.00022 * shake;
      const judder = calm ? 0 : lockup * 0.0007 * Math.sin(clock * 80);
      still += ((driving ? 1 : 0) - still) * follow(3);
      // Frozen, the dash goes back to where your hands expect it.
      const give = calm ? 0 : still, dive = Math.max(-4, Math.min(4, ahead)), lean = Math.max(-4, Math.min(4, aside));
      // Braking tips the nose of the car down and you towards it. Turning left rolls it to the right.
      cabin().position.set(-lean * 0.005 * give + buzz(31, 47), dive * 0.0045 * give + buzz(57, 83) + judder, dive * -0.004 * give);
      cabin().rotation.set(dive * 0.0045 * give + buzz(43, 71) * 0.5, -gaze * TURNS, -lean * 0.011 * give + buzz(37, 61) * 0.6);

      let near = 60;
      for (let d = 4; d <= 34; d += 3) {
        const spot = project(here, now.x + c * d, now.y + q * d, now.s + d * 0.9);
        if (spot.n < -here.lane / 2 - 0.9 || spot.n > here.lane * 1.5 + 0.9) { near = d; break; }
      }
      bounce += (Math.max(0, Math.min(1, (30 - near) / 26)) ** 1.4 - bounce) * follow(5);
    },
  };
}

