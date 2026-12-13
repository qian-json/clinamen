import { CylinderGeometry, Group, LatheGeometry, Mesh, TorusGeometry } from 'three';
import { inCar, type Layout } from './layout';
import { outline } from './shapes';
import type { Stuff } from './stuff';

/** The steering wheel. `turn` is the angle of the wheel in your hands, in radians, left positive. */
export interface Wheel {
  object: Group;
  turn(angle: number): void;
}

export function makeWheel(layout: Layout, stuff: Stuff): Wheel {
  const { wheel, focal } = layout, r = (wheel.size / focal) * wheel.depth;
  const object = new Group(), spin = new Group();
  object.position.set(...inCar(layout, wheel.x, wheel.y, wheel.depth));
  object.rotation.x = -0.32;
  object.add(spin);

  const tube = r * 0.047;
  spin.add(new Mesh(new TorusGeometry(r, tube, 20, 140), stuff.leather));
  // A light band at the top, so you can see how far it has turned.
  const band = new Mesh(new TorusGeometry(r, tube * 1.04, 20, 8, 0.1), stuff.ivory);
  band.rotation.z = Math.PI / 2 - 0.05;
  spin.add(band);

  // Pairs of thin steel rods, so the speedometer never hides behind a spoke.
  const hub = r * 0.2;
  for (const a of [-0.2, Math.PI + 0.2, -Math.PI / 2]) {
    for (const side of [-1, 1]) {
      const long = r - hub * 0.8, rod = new Mesh(new CylinderGeometry(r * 0.0085, r * 0.0115, long, 12), stuff.trim);
      const arm = new Group();
      rod.rotation.z = -Math.PI / 2;
      rod.position.x = hub * 0.8 + long / 2;
      arm.rotation.z = a + side * 0.045;
      arm.position.z = -0.012;
      arm.add(rod);
      spin.add(arm);
    }
    // Where the rods go into the rim.
    const cuff = new Mesh(new TorusGeometry(r, tube * 1.05, 16, 8, 0.15), stuff.plastic);
    cuff.rotation.z = a - 0.075;
    spin.add(cuff);
  }
  const boss = new Mesh(new LatheGeometry(outline([[hub * 1.02, -0.05], [hub * 1.04, -0.02], [hub, -0.004], [hub * 0.86, 0.006], [hub * 0.55, 0.0115], [0, 0.013]]), 64), stuff.leather);
  boss.rotation.x = Math.PI / 2;
  const ring = new Mesh(new TorusGeometry(hub * 1.02, 0.0016, 8, 72), stuff.trim);
  spin.add(boss, ring);

  return { object, turn: (angle) => { spin.rotation.z = angle; } };
}
