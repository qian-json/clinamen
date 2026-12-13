/**
 * The car. Points along +x with its origin on the ground under the centre of mass, like the
 * simulation's car. Add `object` to a scene and call `setPose` with a state from the simulation.
 */
import { Group, type ColorRepresentation, type Object3D } from 'three';
import { makeBody } from './body';
import { lampGlow } from './glow';
import { loadShapes } from './load';
import { contactShadow } from './shadow';
import { standIn } from './standIn';
import { LAMPS } from './swatches';
import type { Lights, Pose } from './types';
import { makeWheels } from './wheels';

/** 'auto' draws the simple car whenever it is small in the picture. */
export type Detail = 'high' | 'low' | 'auto';
export interface CarOptions {
  paint?: ColorRepresentation;
  detail?: Detail;
  /** A soft patch of shade on the ground. Turn it off if the scene makes its own. */
  contactShadow?: boolean;
  /** Runs when the car changes by itself: its shape arrived, or its detail switched. For scenes that only draw when asked. */
  changed?: () => void;
}

export interface Car {
  object: Group;
  /** Front left, front right, rear left, rear right. Each sits at its wheel's centre. */
  wheels: Object3D[];
  /**
   * Resolves when there is something to show: true for the car, false if its file could not be
   * loaded and a plain stand-in is shown. Nothing shows before that. Never rejects.
   */
  ready: Promise<boolean>;
  setPose(pose: Pose): void;
  setLights(lights: Lights): void;
  setPaint(color: ColorRepresentation): void;
  setDetail(level: Detail): void;
  dispose(): void;
}

/** The body leans and dives around this height. */
const PIVOT = 0.45;
/** Radians of lean and dive per m/s². */
const LEAN = 0.0052, DIVE = 0.0042;

export function createCar(options: CarOptions = {}): Car {
  const object = new Group(), hull = new Group(), shell = new Group(), wheels = makeWheels();
  hull.position.y = PIVOT;
  shell.position.y = -PIVOT;
  hull.add(shell);
  object.add(hull, ...wheels.hubs);
  const glow = lampGlow(), shade = options.contactShadow === false ? null : contactShadow();
  const body = makeBody(object, shell, wheels.spinners, options.paint ?? 0x2f5d7c, options.detail ?? 'auto', options.changed);
  let lights: Lights = {}, gone = false;

  /** Glow and ground shade only make sense once there is a car. */
  function reveal() {
    body.join(shell, glow.mesh);
    if (shade) body.join(object, shade.mesh);
    glow.set(lights);
  }

  async function load() {
    const fine = loadShapes('high').catch(() => null);
    try {
      body.build('low', await loadShapes('low'));
    } catch (problem) {
      const shapes = await fine;
      if (gone) return false;
      if (!shapes) console.warn(problem);
      body.build('low', shapes ?? standIn());
      reveal();
      return shapes !== null;
    }
    if (gone) return false;
    reveal();
    void fine.then((shapes) => { if (shapes && !gone) body.build('high', shapes); });
    return true;
  }

  return {
    object,
    wheels: wheels.hubs,
    ready: load(),
    setPose(p) {
      object.position.set(p.x, p.height ?? 0, -p.y);
      object.rotation.y = p.psi;
      wheels.turn(p);
      const ahead = p.ax ?? (p.gas ?? 0) - 2 * (p.brake ?? 0), left = p.ay ?? (p.u ?? 0) * (p.r ?? 0);
      // Turning left pushes the body over to the right; braking dips the nose.
      hull.rotation.set(p.roll ?? left * LEAN, 0, p.pitch ?? ahead * DIVE);
    },
    setLights(next) {
      lights = { ...next };
      for (const name of LAMPS) body.light(name, lights[name] ?? 0);
      glow.set(lights);
    },
    setPaint: body.setPaint,
    setDetail: body.setDetail,
    dispose() {
      gone = true;
      object.removeFromParent();
      body.dispose();
      glow.dispose();
      shade?.dispose();
    },
  };
}
