/** Four wheels that steer and roll. */
import { Group } from 'three';
import type { Measures, Pose } from './types';

/** Wheels on the right are turned half way round, so every wheel shows its good side. */
export const isRight = (wheel: number) => wheel % 2 === 1;
export const isFront = (wheel: number) => wheel < 2;

export function makeWheels() {
  const hubs: Group[] = [], spinners: Group[] = [];
  for (let i = 0; i < 4; i++) {
    const hub = new Group(), spinner = new Group();
    hub.add(spinner);
    hubs.push(hub);
    spinners.push(spinner);
  }
  let angle = 0, last: number | undefined, radius = 1;
  return {
    hubs,
    spinners,
    /** Put them where this car has them. */
    place({ axles: [front, rear], track, tyre }: Measures) {
      radius = tyre;
      hubs.forEach((hub, i) => hub.position.set(isFront(i) ? front : rear, tyre, isRight(i) ? track : -track));
    },
    turn(p: Pose) {
      if (p.spin !== undefined) angle = p.spin;
      else if (p.t !== undefined && last !== undefined && !p.locked) angle += ((p.u ?? 0) * (p.t - last)) / radius;
      last = p.t;
      spinners.forEach((s, i) => {
        s.rotation.z = -angle;
        if (isFront(i)) hubs[i].rotation.y = p.steer ?? 0;
      });
    },
  };
}
