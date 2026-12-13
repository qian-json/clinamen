import { BufferGeometry, CylinderGeometry, Group, Mesh, type IUniform } from 'three';
import { sheet } from '../cabin/shapes';
import { roadsidePaint } from './boards';

/** Little flags on wires, one for every spot where you started braking. Green ones stand, red ones got knocked over. */
export interface Flags {
  object: Group;
  plant(x: number, y: number, height: number, heading: number, made: boolean): void;
  clear(): void;
}

const MOST = 8, TALL = 0.95;

export function makeFlags(world: Record<string, IUniform>): Flags {
  const object = new Group(), shown = { value: 1 };
  const cloth = sheet(8, 4, (u, v) => [u * 0.34, TALL - v * 0.24, 0.025 * Math.sin(u * 5) * u]);
  const wire: BufferGeometry = new CylinderGeometry(0.008, 0.008, TALL + 0.4, 6).translate(0, TALL / 2 - 0.2, 0);
  const steel = roadsidePaint(world, shown, [0.3, 0.32, 0.34]), green = roadsidePaint(world, shown, [0.12, 0.62, 0.3]), red = roadsidePaint(world, shown, [0.8, 0.09, 0.05]);
  const flags = Array.from({ length: MOST }, () => {
    const flag = new Group(), paint = new Mesh(cloth, green);
    flag.add(new Mesh(wire, steel), paint);
    flag.visible = false;
    flag.traverse((o) => { o.renderOrder = 5; });
    object.add(flag);
    return { flag, paint };
  });
  let next = 0;
  return {
    object,
    plant(x, y, height, heading, made) {
      const { flag, paint } = flags[next++ % MOST];
      flag.position.set(x, height, -y);
      flag.rotation.set(0, Math.atan2(-Math.cos(heading), Math.sin(heading)), made ? 0.04 : -0.95);
      paint.material = made ? green : red;
      flag.visible = true;
    },
    clear() {
      next = 0;
      for (const { flag } of flags) flag.visible = false;
    },
  };
}
