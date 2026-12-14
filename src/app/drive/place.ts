/** Your road in 3D: the land and the neighbours around it, your car on it, the sign beside it and the paint on it. */
import type { Scene } from 'three';
import { createCar, type Car } from '../../core/car';
import type { OwnCar } from '../../core/cars';
import type { LatLon } from '../../core/road';
import type { CarState, SurfaceId } from '../../core/sim';
import { climateAt, createStage, days, type Scenery, type Stage } from '../../core/world';
import { metresPerUnit, toUnits } from '../../core/road/geo';
import { createClods, type Clods } from './clods';
import type { Course } from './course';
import { createHills, type Land } from './hills';
import type { Neighbourhood } from './neighbourhood';
import { joltOf, pastRoad } from './jolt';
import { pavedOn, pointOn } from './path';
import { createPost } from './post';
import { createRoadPaint, type RoadPaint } from './roadPaint';
import { createRuts, type Ruts } from './ruts';
import { createTown, streetsAt } from './town';

/** The same red car everywhere. */
const PAINT = '#d01512';
/** With more buildings than this around, it's a town. */
const BUILT = 14;
/** Faster than this, m/s, a car slides as far as the rail, and it can't hit one. */
const RAILED = 27;
/** How far around the curve the land is looked at, in metres. With less than `flat` metres between its lowest and highest spot it's a plain, and with more than `hilly` it's mountains. */
const LOOKS = [600, 2500, 6000, 10_000] as const, RELIEF = { flat: 40, hilly: 400 } as const;
/** How strong the yellow on the lane is. */
const TINT = 0.5;

/** Seconds for one season to turn into another. */
const TURNS = 1.5;

/** Lets the page draw a picture in between. */
const breath = () => new Promise<void>((done) => setTimeout(done));

const isWinter = (surface: SurfaceId) => surface === 'snow' || surface === 'ice';

export interface Around {
  neighbours: Neighbourhood | null;
  land: Land | null;
  at?: LatLon;
  /** True where people drive on the left. */
  leftHand: boolean;
}

export interface Place {
  readonly stage: Stage;
  readonly car: Car;
  /** Swaps the car, with its own shadow, lamps and tracks. */
  setCar(next: OwnCar): Promise<void>;
  /** Builds the road and what stands around it, a piece at a time. False when a newer one took its place. */
  load(course: Course, surface: SurfaceId, around: Around, seed: number): Promise<boolean>;
  /** Turns everything into another of the five roads, around the car, and puts the sign and the paint where that one needs them. */
  change(course: Course, surface: SurfaceId): Promise<void>;
  /** Shows the car at one moment. A `live` one is new, and leaves its marks on the ground. */
  show(state: CarState, live?: boolean): void;
  /** Before another drive: no marks, no lumps of earth, posts up again. */
  tidy(): void;
  /** How much the ground shakes the camera right now, 0 to 1. */
  readonly shake: number;
  /** The line across the road, painted as far as `part`, 0 to 1. Null takes it away. */
  late(s: number | null, part?: number): void;
  /** How much of the yellow stretch is left, 0 to 1. */
  tint(strength: number): void;
  /** Lets go of everything that belongs to this road alone. */
  clear(): void;
  dispose(): void;
}

/** What the world beside the road is like, going by the map where it knows and by the climate where it doesn't. */
function sceneryOf({ neighbours, land, at, leftHand }: Around, speed: number): Partial<Scenery> {
  const houses = neighbours?.buildings.length ?? 0, built = houses > BUILT;
  const home = at && toUnits(at), altitude = home && land?.(home.x, home.y);
  const climate = at ? climateAt(at.lat, at.lon, altitude ?? undefined) : null;
  const unit = at ? metresPerUnit(at.lat) : 1;
  const rises = home && land ? LOOKS.flatMap((far) => Array.from({ length: 12 }, (_, i) => land(home.x + (Math.cos(i / 1.91) * far) / unit, home.y + (Math.sin(i / 1.91) * far) / unit))) : null;
  const relief = rises ? Math.max(...rises) - Math.min(...rises) : 120, hills = Math.max(0, Math.min(1, (relief - RELIEF.flat) / (RELIEF.hilly - RELIEF.flat)));
  return {
    leftHand, hills, pines: climate?.pines, dry: climate?.dry,
    // With a map, the map says where they stand, and the climate how many there can be.
    trees: (neighbours ? 1 : 0.5) * (climate?.trees ?? 1), woods: neighbours?.woodsAt,
    // Two yellow lines are an American thing.
    middle: !leftHand && (!at || at.lon < -30) ? 'yellow' : 'white',
    mouths: neighbours ? streetsAt(neighbours) : undefined,
    poles: false, house: !houses, rail: !built && speed < RAILED,
  };
}

export function createPlace(canvas: HTMLCanvasElement, mine: OwnCar): Place {
  const stage = createStage(canvas, days.snow, { restAfter: 8 });
  const scene: Scene = stage.scene, low = stage.detail === 'low';
  const car = createCar({ ...mine, paint: PAINT, contactShadow: false, changed: () => stage.redraw() });
  stage.addCar(car.object, car.measures);
  const [town, hills, post] = [createTown(scene, low), createHills(scene, low), createPost(scene)];
  let paint: RoadPaint | null = null;
  let clods: Clods | null = null, ruts: Ruts | null = null;
  let course: Course | null = null;
  let leftHand = false, winter = true, shake = 0;
  /** When the first wheel went off the road. */
  let outAt: number | null = null;
  let lateAt: number | null = null;
  let loading = 0;
  const heightAt = (x: number, y: number, near?: number) => stage.heightAt(x, y, near);

  // The air only moves with the car's own time: forwards, backwards, or not at all.
  stage.freeze(true);
  stage.onFrame((dt) => post.step(dt));

  const drawn = () => new Promise<void>((done) => {
    const stop = stage.onDrawn(() => (stop(), done()));
    stage.redraw();
  });

  /** The sign and the yellow and red of the lane, where this course wants them. */
  function mark(next: Course): void {
    course = next;
    const { road, slow } = next;
    if (slow.kind === 'slow') {
      // On a winding road the sign can be about a bend that comes first. The same on the table.
      const { bend } = slow;
      paint?.tint(road, slow.start, slow.tooLate, road.curve.start);
      post.stand({ road, s: slow.start, speed: Math.min(slow.speed, bend?.speed ?? Infinity), left: bend?.left ?? road.curve.left, leftHand }, heightAt);
    } else post.hide();
    place.tint(1);
  }

  const place: Place = {
    get shake() {
      return shake;
    },
    stage, car,
    async setCar(next) {
      await car.setBuild(next);
      stage.measureCar(car.measures);
    },
    async load(next, surface, { neighbours, land, at, leftHand: onLeft }, seed) {
      const { road } = next;
      leftHand = onLeft;
      winter = isWinter(surface);
      // First, because the ground beside the road lies lower when there's no snow.
      stage.setSurface(surface, 0);
      const scenery = sceneryOf({ neighbours, land, at, leftHand }, next.setup.speed);
      if (!(await stage.loadRoad(road, { ...scenery, seed }))) return false;
      // A little at a time, because somebody may be looking at the table meanwhile.
      const mine = ++loading;
      await breath();
      if (mine !== loading) return false;
      town.build(neighbours, road, leftHand, heightAt);
      await breath();
      if (mine !== loading) return false;
      if (neighbours) stage.keepClear(town.covers);
      await breath();
      if (mine !== loading) return false;
      const { start, end } = road.curve;
      const spot = (s: number) => ({ ...pointOn(road, s), z: road.z[Math.round(s / road.ds)] });
      if (land && at) hills.build(land, at, scenery.pines ?? 0.5, spot((start + end) / 2), Array.from({ length: Math.ceil((road.n * road.ds) / 120) }, (_, i) => spot(i * 120)));
      else hills.clear();
      await breath();
      if (mine !== loading) return false;
      paint ??= createRoadPaint(scene, low, heightAt);
      clods ??= createClods(scene, low);
      ruts ??= createRuts(scene, low);
      lateAt = null;
      mark(next);
      place.tidy();
      stage.redraw();
      return true;
    },
    async change(next, surface) {
      winter = isWinter(surface);
      stage.setSurface(surface, TURNS);
      // Each of these takes a while, so each gets a picture of its own.
      await drawn();
      mark(next);
      await drawn();
    },
    show(state, live = false) {
      const brake = state.brake > 0.02 ? 1 : 0;
      const paved = course && pavedOn(course.road, leftHand), past = paved ? pastRoad(state, paved, car.measures.width) : 0;
      if (live) outAt = past > 0 ? (outAt ?? state.t) : null;
      const jolt = outAt === null ? null : joltOf(state, past, state.t - outAt, winter);
      shake = jolt?.shake ?? 0;
      car.setPose(jolt ? { ...state, ax: jolt.ax, ay: jolt.ay, height: jolt.height } : state);
      car.setLights({ head: 1, day: 1, tail: 1, brake });
      stage.setCar(state, { head: 1, brake, tail: 0.7 });
      if (live) {
        stage.addMoment(state);
        if (paved && past > 0) {
          const [front, rear] = car.measures.axles, side = car.measures.track;
          clods?.add(state, [[front, side], [front, -side], [rear, side], [rear, -side]], paved, heightAt);
          ruts?.add(state, rear, side, paved, heightAt);
        }
      } else stage.setTime(state.t);
    },
    tidy() {
      outAt = null;
      shake = 0;
      clods?.clear();
      ruts?.clear();
      stage.setDrive(null);
      stage.cutAfter(-1);
    },
    late(s, part = 0) {
      if (s !== null && s !== lateAt && course) paint?.late(course.road, s, leftHand);
      lateAt = s;
      paint?.draw(s === null ? 0 : part);
      stage.redraw();
    },
    tint(strength) {
      paint?.fadeTint(course?.slow.kind === 'slow' ? strength * TINT : 0);
      stage.redraw();
    },
    clear() {
      loading++;
      course = null;
      town.clear();
      hills.clear();
      place.late(null);
      place.tint(0);
      post.hide();
      place.tidy();
    },
    dispose() {
      place.clear();
      paint?.dispose();
      clods?.dispose();
      ruts?.dispose();
      post.dispose();
      car.dispose();
      stage.dispose();
    },
  };
  return place;
}
