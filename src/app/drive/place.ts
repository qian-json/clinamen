/** Your road in 3D: the land and the neighbours around it, your car on it, the sign beside it and the paint on it. */
import type { Scene } from 'three';
import { createCar, type Car } from '../../core/car';
import type { OwnCar } from '../../core/cars';
import type { LatLon } from '../../core/road';
import type { CarState, SurfaceId } from '../../core/sim';
import { createStage, days, type Stage } from '../../core/world';
import type { Course } from './course';
import { createHills, type Land } from './hills';
import type { Neighbourhood } from './neighbourhood';
import { pointOn } from './path';
import { createPost } from './post';
import { createRoadPaint, type RoadPaint } from './roadPaint';
import { createTown } from './town';

/** The same red car everywhere. */
const PAINT = '#d01512';
/** With more buildings than this around, it's a town. */
const BUILT = 14;
/** Faster than this, m/s, a car slides as far as the rail, and it can't hit one. */
const RAILED = 27;
/** How strong the yellow on the lane is. */
const TINT = 0.5;

export interface Around {
  neighbours: Neighbourhood | null;
  land: Land | null;
  at?: LatLon;
}

export interface Place {
  readonly stage: Stage;
  readonly car: Car;
  /** Swaps the car, with its own shadow, lamps and tracks. */
  setCar(next: OwnCar): Promise<void>;
  /** Builds the road and what stands around it, a piece at a time. False when a newer one took its place. */
  load(course: Course, surface: SurfaceId, around: Around, seed: number): Promise<boolean>;
  /** Shows the car at one moment. */
  show(state: CarState): void;
  /** The line across the road, painted as far as `part`, 0 to 1. Null takes it away. */
  late(s: number | null, part?: number): void;
  /** How much of the yellow stretch is left, 0 to 1. */
  tint(strength: number): void;
  /** Lets go of everything that belongs to this road alone. */
  clear(): void;
  dispose(): void;
}

export function createPlace(canvas: HTMLCanvasElement, mine: OwnCar): Place {
  const stage = createStage(canvas, days.snow, { restAfter: 8 });
  const scene: Scene = stage.scene, low = stage.detail === 'low';
  const car = createCar({ ...mine, paint: PAINT, contactShadow: false, changed: () => stage.redraw() });
  stage.addCar(car.object, car.measures);
  const [town, hills, post] = [createTown(scene, low), createHills(scene, low), createPost(scene)];
  let paint: RoadPaint | null = null;
  let course: Course | null = null;
  let lateAt: number | null = null;
  const heightAt = (x: number, y: number, near?: number) => stage.heightAt(x, y, near);

  // The air only moves with the car's own time: forwards, backwards, or not at all.
  stage.freeze(true);
  stage.onFrame((dt) => post.step(dt));

  const place: Place = {
    stage, car,
    async setCar(next) {
      await car.setBuild(next);
      stage.measureCar(car.measures);
    },
    async load(next, surface, { neighbours, land, at }, seed) {
      const { road, slow } = next;
      // First, because the ground beside the road lies lower when there's no snow.
      stage.setSurface(surface, 0);
      const houses = neighbours?.buildings.length ?? 0, built = houses > BUILT;
      const trees = neighbours ? (0.15 + neighbours.woods * 0.6) * (built ? 0.7 : 1) : 0.5;
      if (!(await stage.loadRoad(road, { trees, poles: false, house: !houses, rail: !built && next.setup.speed < RAILED, seed }))) return false;
      course = next;
      town.build(neighbours, road, heightAt);
      if (neighbours) stage.keepClear(town.covers);
      const { start, end } = road.curve;
      if (land && at) hills.build(land, at, pointOn(road, (start + end) / 2), pointOn(road, 0));
      else hills.clear();
      paint ??= createRoadPaint(scene, low, heightAt);
      lateAt = null;
      if (slow.kind === 'slow') {
        paint.tint(road, slow.start, start);
        post.stand(road, slow.start, slow.speed, heightAt);
      } else post.hide();
      place.tint(1);
      stage.setDrive(null);
      stage.redraw();
      return true;
    },
    show(state) {
      const brake = state.brake > 0.02 ? 1 : 0;
      car.setPose(state);
      car.setLights({ head: 1, day: 1, tail: 1, brake });
      stage.setCar(state, { head: 1, brake, tail: 0.7 });
      stage.setTime(state.t);
    },
    late(s, part = 0) {
      if (s !== null && s !== lateAt && course) paint?.late(course.road, s);
      lateAt = s;
      paint?.draw(s === null ? 0 : part);
      stage.redraw();
    },
    tint(strength) {
      paint?.fadeTint(course?.slow.kind === 'slow' ? strength * TINT : 0);
      stage.redraw();
    },
    clear() {
      course = null;
      town.clear();
      hills.clear();
      place.late(null);
      place.tint(0);
      post.hide();
      stage.setDrive(null);
    },
    dispose() {
      place.clear();
      paint?.dispose();
      post.dispose();
      car.dispose();
      stage.dispose();
    },
  };
  return place;
}
