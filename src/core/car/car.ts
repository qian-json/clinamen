/**
 * The car. Points along +x with its origin on the ground under the centre of mass, like the
 * simulation's car. Add `object` to a scene and call `setPose` with a state from the simulation.
 */
import { Group, type ColorRepresentation, type Object3D } from 'three';
import type { BodyShape } from '../cars';
import type { CarSpec } from '../sim/types';
import { makeBody } from './body';
import { asModelled, fitTo, sizeOf, type Fit } from './fit';
import { lampGlow } from './glow';
import { loadShapes } from './load';
import { contactShadow } from './shadow';
import { SIZES } from './sizes';
import { standIn } from './standIn';
import { LAMPS } from './swatches';
import type { Lights, Measures, Pose } from './types';
import { makeWheels } from './wheels';

/** 'auto' draws the simple car whenever it is small in the picture. */
export type Detail = 'high' | 'low' | 'auto';
/** Which car. With a `spec` the shape is stretched to that car's real length, width, height and wheelbase. */
export interface Build { shape?: BodyShape; spec?: CarSpec }
export interface CarOptions extends Build {
  paint?: ColorRepresentation;
  detail?: Detail;
  /** A soft patch of shade on the ground. Turn it off if the scene makes its own. */
  contactShadow?: boolean;
  /** Runs when the car changes by itself: its shape arrived, or its detail switched. For scenes that only draw when asked. */
  changed?: () => void;
}

export interface Car {
  object: Group;
  /** Front left, front right, rear left, rear right. Each sits at its wheel's centre, and moves there when the shape changes. */
  wheels: Object3D[];
  /** Sizes of the car that is showing: its ends, its axles, and where its lamps are. */
  readonly measures: Measures;
  /**
   * Resolves when there is something to show: true for the car, false if its file could not be
   * loaded and a plain stand-in is shown. Nothing shows before that. Never rejects.
   */
  ready: Promise<boolean>;
  /**
   * Changes the car. The old one stays until the new one has loaded, then they trade places between two
   * pictures. True once it shows. False if it could not be loaded or another was asked for meanwhile.
   */
  setBuild(build: Build): Promise<boolean>;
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

const fitOf = ({ shape = 'suv', spec }: Build): Fit => (spec ? fitTo(SIZES[shape], spec) : asModelled(SIZES[shape]));
/** The blocks shown when nothing loads, in the size the real car would have had. */
const blocks = (fit: Fit) => ({ shapes: standIn(), fit: fitTo(SIZES.suv, sizeOf(fit.measures)) });

export function createCar(options: CarOptions = {}): Car {
  const object = new Group(), hull = new Group(), shell = new Group(), wheels = makeWheels();
  hull.position.y = PIVOT;
  shell.position.y = -PIVOT;
  hull.add(shell);
  object.add(hull, ...wheels.hubs);
  const body = makeBody(object, shell, wheels.spinners, options.paint ?? 0x2f5d7c, options.detail ?? 'auto', options.changed);
  let lights: Lights = {}, fit = fitOf(options), glow: ReturnType<typeof lampGlow> | undefined, shade: ReturnType<typeof contactShadow> | undefined;
  /** Counts what was asked for, so that only the latest shows. */
  let asked = 0, showing = false, latest: Promise<boolean>;
  wheels.place(fit.measures);

  /** Everything that goes with the body and depends on its size. */
  function dress(next: Fit) {
    fit = next;
    showing = true;
    wheels.place(fit.measures);
    glow?.dispose();
    glow = lampGlow(fit.measures.halos);
    body.join(shell, glow.mesh);
    glow.set(lights);
    if (options.contactShadow === false) return;
    shade?.dispose();
    shade = contactShadow(fit.measures);
    body.join(object, shade.mesh);
  }

  /** The first car: shows as soon as the simple shape is here, and gets its fine parts when they arrive. */
  async function load({ shape = 'suv' }: Build) {
    const mine = ++asked, first = fit, fine = loadShapes(shape, 'high').catch(() => null);
    try {
      const simple = await loadShapes(shape, 'low');
      if (mine !== asked) return latest;
      body.add('low', simple, first);
    } catch (problem) {
      const shapes = await fine;
      if (mine !== asked) return latest;
      if (shapes) body.add('high', shapes, first);
      else {
        console.warn(problem);
        const plain = blocks(first);
        body.add('low', plain.shapes, plain.fit);
      }
      dress(first);
      return shapes !== null;
    }
    dress(first);
    void fine.then((shapes) => { if (shapes && mine === asked) body.add('high', shapes, first); });
    return true;
  }

  async function change(build: Build) {
    const { shape = 'suv' } = build;
    if (!showing) {
      wheels.place((fit = fitOf(build)).measures);
      return load(build);
    }
    const mine = ++asked, [low, high] = await Promise.all((['low', 'high'] as const).map((level) => loadShapes(shape, level).catch(() => undefined)));
    if (mine !== asked || !(low ?? high)) return false;
    const next = fitOf(build);
    dress(next);
    body.swap({ low, high }, next);
    return true;
  }

  latest = load(options);
  return {
    object,
    wheels: wheels.hubs,
    get measures() { return fit.measures; },
    ready: latest,
    async setBuild(build) {
      const mine = (latest = change(build)), done = await mine;
      return done && mine === latest;
    },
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
      glow?.set(lights);
    },
    setPaint: body.setPaint,
    setDetail: body.setDetail,
    dispose() {
      asked++;
      object.removeFromParent();
      body.dispose();
      glow?.dispose();
      shade?.dispose();
    },
  };
}
