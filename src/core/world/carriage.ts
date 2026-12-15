import { Group, Matrix4, Vector3 } from 'three';
import type { CarSize } from './carSize';
import type { Moving } from './effects/trace';
import type { Ground } from './ground/heights';
import { besideCar, pastEdge, roadHeight } from './ground/path';
import { mix, smoothstep } from './random';

/**
 * Carries the car model over uneven ground. The model only ever has to place itself on a flat
 * plane; this lifts and tilts that plane under the four wheels, and lets the car sink into deep snow.
 */
export interface Carriage {
  object: Group;
  /** Ground height under the car after the last `sit`. */
  height: number;
  sit(state: Pick<Moving, 'x' | 'y' | 'psi' | 's' | 'n'>, ground: Ground): void;
}

/** Metres past the edge of the road where the bank beside it gives way to the field. */
const BANK = [3, 6] as const;

export function makeCarriage(size: CarSize): Carriage {
  const object = new Group();
  object.matrixAutoUpdate = false;
  const lift = new Matrix4(), back = new Matrix4(), shift = new Matrix4(), ahead = new Vector3(), left = new Vector3(), up = new Vector3();
  const spot = { s: 0, n: 0 };

  const firm = (ground: Ground, s: number, n: number, x: number, y: number) => {
    const past = pastEdge(ground.path, s, n);
    const top = ground.on(s, n, x, y);
    // Wheels press half-way into the loose snow beside the road. Farther out, in a field, they stand on it.
    return past > 0 ? mix(top, roadHeight(ground.path, s), 0.5 * smoothstep(0, 1, past) * (1 - smoothstep(BANK[0], BANK[1], past))) : top;
  };

  const carriage: Carriage = {
    object,
    height: 0,
    sit(car, ground) {
      const { x, y, psi } = car;
      const c = Math.cos(psi), q = Math.sin(psi);
      const at = (a: number, b: number) => {
        besideCar(ground.path, car, a, b, spot);
        return firm(ground, spot.s, spot.n, x + c * a - q * b, y + q * a + c * b);
      };
      const [fl, fr, rl, rr] = size.wheels.map(([a, b]) => at(a, b)), [[front, track], , [rear]] = size.wheels;
      const pitch = (fl + fr - rl - rr) / (2 * (front - rear)), roll = (fl + rl - fr - rr) / (4 * track);
      // Under the centre of mass, which isn't halfway between the axles.
      const h = (fl + fr) / 2 - pitch * front;
      ahead.set(c, pitch, -q).normalize();
      left.set(-q, roll, -c);
      up.crossVectors(ahead, left).normalize();
      left.crossVectors(up, ahead);
      // Turn flat ground at the car's heading into this ground.
      lift.makeBasis(ahead, up, left.negate()).setPosition(x, h, -y);
      back.makeRotationY(-psi).multiply(shift.makeTranslation(-x, 0, y));
      object.matrix.multiplyMatrices(lift, back);
      object.matrixWorldNeedsUpdate = true;
      carriage.height = h;
    },
  };
  return carriage;
}
