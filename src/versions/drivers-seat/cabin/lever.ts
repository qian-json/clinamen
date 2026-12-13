import { CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three';
import { inCar, type Layout } from './layout';
import { outline } from './shapes';
import type { Stuff } from './stuff';

/** The time lever on the steering column. Pull it down and time runs back. It springs up when you let go. */
export interface Lever {
  object: Group;
  /** -1 is pushed up, 0 at rest, 1 pulled all the way down. */
  pull(amount: number): void;
  /** Makes the knob glow a little, when it's waiting for a hand. */
  glow(strength: number): void;
}

export function makeLever(layout: Layout, stuff: Stuff): Lever {
  const { lever, focal } = layout;
  const object = new Group();
  const foot = new Vector3(...inCar(layout, lever.x - lever.size * lever.stem, lever.y + lever.pull * (layout.kind === 'wide' ? 0.66 : 0.56), lever.depth + 0.14));
  const tip = new Vector3(...inCar(layout, lever.x, lever.y, lever.depth)).sub(foot);
  const r = (lever.size / focal) * lever.depth, long = tip.length();
  object.position.copy(foot);

  const arm = new Group();
  arm.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), tip.clone().normalize());
  const stalk = new Mesh(new CylinderGeometry(r * 0.3, r * 0.42, long, 16).translate(0, long / 2, 0), stuff.trim);
  const knobStuff = new MeshStandardMaterial({ color: '#e4dcc6', roughness: 0.3, emissive: '#ffb27a', emissiveIntensity: 0 });
  const knob = new Mesh(new SphereGeometry(r, 32, 24).scale(1, 1.25, 1).translate(0, long + r * 0.6, 0), knobStuff);
  const collar = new Mesh(new LatheGeometry(outline([[r * 0.3, long - r * 1.3], [r * 0.62, long - r * 1.1], [r * 0.7, long - r * 0.6], [r * 0.5, long - r * 0.3]]), 24), stuff.plastic);
  arm.add(stalk, collar, knob);
  // A rubber boot where it comes out of the column.
  object.add(arm, new Mesh(new SphereGeometry(r * 1.25, 32, 16).scale(1, 1, 0.7), stuff.plastic));

  const down = Math.asin(Math.min(0.95, ((lever.pull / focal) * lever.depth) / Math.hypot(tip.x, tip.y)));
  return {
    object,
    pull: (amount) => { object.rotation.z = -amount * down; },
    glow: (strength) => { knobStuff.emissiveIntensity = strength; },
  };
}
