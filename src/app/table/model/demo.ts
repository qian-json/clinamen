/** A little car that drives the answer once: along the road, brake lights on at the sign, and slowly round the curve. */
import type { Group } from 'three';
import type { Car } from '../../../core/car';
import { spotAt, type Cut } from './cut';
import type { Block, View } from './view';

/** Seconds the whole drive takes, whatever the real one would. */
const LONG = 5.2;
/** Seconds to shrink away when somebody turns something. */
const AWAY = 0.25;

export interface Drive {
  /** Metres before the curve where it starts to slow, and the speeds before and after, m/s. */
  back: number;
  speed: number;
  slow: number;
}

export interface Demo {
  readonly running: boolean;
  run(drive: Drive): void;
  stop(): void;
  /** True while it's on the road. */
  step(seconds: number, block: Block, cut: Cut, view: View): boolean;
}

export function makeDemo(car: Car, parent: Group): Demo {
  parent.add(car.object);
  car.object.visible = false;
  let drive: Drive | null = null;
  let [s, time, size, leaving, pace] = [0, 0, 0, false, 0];

  const speedAt = ({ back, speed, slow }: Drive, at: number): number =>
    at < -back ? speed : at >= 0 || !back ? slow : Math.sqrt(speed ** 2 - (speed ** 2 - slow ** 2) * (1 + at / back));

  return {
    get running() {
      return !!drive;
    },
    run(next) {
      drive = next;
      [time, size, leaving, pace] = [0, 0, false, 0];
    },
    stop: () => void (leaving = true),
    step(seconds, block, cut, view) {
      if (!drive) return false;
      const room = ({ x, y }: { x: number; y: number }) =>
        Math.min(block.width / 2 - Math.abs(x * view.zoom + view.x), block.depth / 2 - Math.abs(y * view.zoom + view.y));
      if (!pace) {
        // From where the road comes onto the block to where it leaves.
        let from = -drive.back;
        while (room(spotAt(cut, from)) > 1 && from > -cut.road.curve.start) from -= 2;
        let [to, real] = [0, 0];
        for (let at = from; at < 1500; at += 2) {
          if (at > 0 && room(spotAt(cut, at)) < 1) break;
          real += 2 / speedAt(drive, at);
          to = at;
        }
        s = from;
        pace = Math.max(1, real) / LONG;
        if (to <= from) drive = null;
        return false;
      }
      const speed = speedAt(drive, s);
      const steps = seconds * pace;
      s += speed * steps;
      time += steps;
      const spot = spotAt(cut, s);
      const edge = room(spot);
      size = leaving ? size - seconds / AWAY : Math.min(1, Math.max(0, (edge - 1) / 3));
      if ((s > 0 && edge < 0.6) || size < 0 || s > 1500) {
        drive = null;
        car.object.visible = false;
        return true;
      }
      const braking = s > -drive.back && s < 0 && drive.slow < drive.speed;
      car.object.visible = size > 0.01;
      car.object.scale.setScalar(Math.max(0.01, size) * Math.max(1, 1.35 * view.lane));
      const bend = cut.road.kappa[Math.min(cut.road.n - 1, Math.round((cut.road.curve.start + s) / cut.road.ds))];
      car.setPose({
        x: spot.x * view.zoom + view.x, y: spot.y * view.zoom + view.y, psi: spot.psi, height: 0.02, t: time, u: speed,
        steer: Math.max(-0.4, Math.min(0.4, bend * 3)), pitch: braking ? -0.03 : 0, roll: Math.max(-0.05, Math.min(0.05, bend * speed * 0.2)),
      });
      car.setLights({ head: 1, day: 1, tail: 0.6, brake: braking ? 1 : 0 });
      return true;
    },
  };
}
