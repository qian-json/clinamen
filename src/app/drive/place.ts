/** Your road in 3D: the land and the neighbours around it, your car on it, the sign beside it and the paint on it. */
import type { Scene } from 'three';
import { createCar, type Car } from '../../core/car';
import type { OwnCar } from '../../core/cars';
import type { LatLon } from '../../core/road';
import { project, type CarState, type Road, type SurfaceId } from '../../core/sim';
import { climateAt, days, makeStage, type Scenery, type Stage } from '../../core/world';
import { breath, inPieces, type Work } from '../../core/world/pieces';
import { someone } from '../ui/parked';
import { metresPerUnit, toUnits } from '../../core/road/geo';
import { plateFor } from '../table/words';
import { createClods, type Clods } from './clods';
import type { Course } from './course';
import { createHills, type Land, type RealLand } from './hills';
import type { Neighbourhood } from './neighbourhood';
import { joltOf, pastRoad } from './jolt';
import { pavedOn, pointOn } from './path';
import { createPost, type Post } from './post';
import { createRoadPaint, type RoadPaint } from './roadPaint';
import { createRuts, type Ruts } from './ruts';
import { createTown, streetsAt, townAt } from './town';

/** The same red car everywhere. */
const PAINT = '#d01512';
/** With more buildings than this around, it's a town. */
const BUILT = 14;
/** Faster than this, m/s, or on a hairpin tighter than this, in metres, a car slides as far as the rail, and it can't hit one. */
const RAILED = { speed: 26, radius: 20 } as const;
/** How far around the curve the land is looked at, in metres. With less than `flat` metres between its lowest and highest spot it's a plain, and with more than `hilly` it's mountains. */
const LOOKS = [600, 2500, 6000, 10_000] as const, CLOSE = [250, 500, 900] as const, RELIEF = { flat: 40, hilly: 400 } as const;
/** How strong the yellow on the lane is. */
const TINT = 0.5;

/** Seconds for one season to turn into another. */
const TURNS = 1.5;


const isWinter = (surface: SurfaceId) => surface === 'snow' || surface === 'ice';

/** One curve's sign and paint in free drive, in metres along the road. */
export interface Mark {
  /** Where the sign stands, from where it's too late, and where the curve begins. */
  start: number;
  late: number;
  to: number;
  speed: number;
  left: boolean;
}

export interface Around {
  neighbours: Neighbourhood | null;
  land: RealLand | null;
  at?: LatLon;
  /** True where people drive on the left. */
  leftHand: boolean;
  /** The same road, longer, under a car that's driving: the camera, the light, the marks on the ground and the season stay. */
  keepView?: boolean;
  /** The whole road, when only its start is being built: `at` is on it, maybe past the end of the start. */
  whole?: Road;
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
  /**
   * For free drive: a sign and the lane's colours for each curve ahead, on `road`, in place of what was there. `course` is
   * what everything else goes by from now on, also a road the other way on the stage as it is.
   */
  marks(course: Course, list: readonly Mark[]): void;
  /** Shows the car at one moment. A `live` one is new, and leaves its marks on the ground. */
  show(state: CarState, live?: boolean): void;
  /** Before another drive: no marks, no lumps of earth, posts up again. */
  tidy(): void;
  /** Metres from the edge of the road to the car's nearer side, at this moment. Below 0 a wheel is still on it. */
  clearOf(state: CarState): number;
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

const spotOn = (road: Road, s: number) => ({ ...pointOn(road, s), z: road.z[Math.max(0, Math.min(road.n - 1, Math.round(s / road.ds)))] });
/** The middle of the curve, which is the spot that's known on the map. */
const middleOf = (road: Road) => spotOn(road, (road.curve.start + road.curve.end) / 2);

/** The land in the simulation's metres, up and down too. */
function onRoad(land: Land, at: LatLon, road: Road): (x: number, y: number) => number {
  const home = toUnits(at), unit = metresPerUnit(at.lat), middle = middleOf(road), up = middle.z - land(home.x, home.y);
  return (x, y) => land(home.x + (x - middle.x) / unit, home.y - (y - middle.y) / unit) + up;
}

/** What the world beside the road is like, going by the map where it knows and by the climate where it doesn't. */
function sceneryOf({ neighbours, land: real, at, leftHand, whole }: Around, { road, setup: { speed } }: Course): Partial<Scenery> {
  const houses = neighbours?.buildings.length ?? 0, built = houses > BUILT, land = real?.height;
  const home = at && toUnits(at), altitude = home && land?.(home.x, home.y);
  const climate = at ? climateAt(at.lat, at.lon, altitude ?? undefined) : null;
  const unit = at ? metresPerUnit(at.lat) : 1;
  const reliefWithin = (looks: readonly number[]) => {
    if (!home || !land) return null;
    const rises = looks.flatMap((far) => Array.from({ length: 12 }, (_, i) => land(home.x + (Math.cos(i / 1.91) * far) / unit, home.y + (Math.sin(i / 1.91) * far) / unit)));
    return Math.max(...rises) - Math.min(...rises);
  };
  const relief = reliefWithin(LOOKS) ?? 120, hills = Math.max(0, Math.min(1, (relief - RELIEF.flat) / (RELIEF.hilly - RELIEF.flat)));
  return {
    leftHand, hills, town: neighbours ? townAt(neighbours) : 0,
    // On a plain the road's own height says it all.
    land: at && real?.sharp && (reliefWithin(CLOSE) ?? 0) > RELIEF.flat ? onRoad(real.height, at, whole ?? road) : undefined,
    pines: climate?.pines, dry: climate?.dry,
    // With a map, the map says where they stand, and the climate how many there can be.
    trees: (neighbours ? 1 : 0.5) * (climate?.trees ?? 1), woods: neighbours?.woodsAt,
    // Two yellow lines are an American thing.
    middle: !leftHand && (!at || at.lon < -30) ? 'yellow' : 'white',
    mouths: neighbours ? streetsAt(neighbours) : undefined,
    poles: false, house: !houses, rail: !built && speed < RAILED.speed && road.curve.radius > RAILED.radius,
  };
}

/** Made a piece at a time, because it's made while somebody looks at the table. */
export function* makePlace(canvas: HTMLCanvasElement, mine: OwnCar): Work<Place> {
  // Getting ready out of sight, with nobody waiting to drive yet.
  const unseen = () => !someone.driving && !!canvas.closest('[inert]');
  const stage = yield* makeStage(canvas, days.snow, { restAfter: 8, behind: unseen });
  const scene: Scene = stage.scene, low = stage.detail === 'low';
  yield;
  const car = createCar({ ...mine, paint: PAINT, contactShadow: false, changed: () => stage.redraw() });
  stage.addCar(car.object, car.measures);
  yield;
  const [town, hills, post] = [createTown(scene, low), createHills(scene, low), createPost(scene)];
  yield;
  let paint: RoadPaint | null = null;
  /** More signs and paint, for the curves ahead in free drive. The first ones are `post` and `paint`. */
  const posts: Post[] = [], paints: RoadPaint[] = [];
  let marked = 0;
  let clods: Clods | null = null, ruts: Ruts | null = null;
  let course: Course | null = null;
  let leftHand = false, winter = true, shake = 0;
  /** When the first wheel went off the road. */
  let outAt: number | null = null;
  let lateAt: number | null = null;
  let loading = 0;
  /** The road the stage was built along. Free drive's way back is the same road counted from the other end. */
  let built: Road | null = null;
  /** Whether metres along the road being driven are metres along the stage's road too. */
  const counted = () => {
    const road = course?.road;
    return !built || !road || road === built || (road.x[0] === built.x[0] && road.y[0] === built.y[0]);
  };
  // `near` is metres along the road being driven. Where the stage counts another way, it looks over the whole road.
  const heightAt = (x: number, y: number, near?: number) => stage.heightAt(x, y, counted() ? near : undefined);
  /** The car as the stage counts it: metres along and across the road it was built along, not the one being driven. */
  function onStage(state: CarState): { state: CarState; backwards: boolean } {
    const road = course?.road;
    let near = 0;
    if (counted() || !built || !road) return { state, backwards: false };
    // Roughly first, over all of it: from a stale guess the nearest spot can be on the wrong bend.
    let least = Infinity;
    for (let k = 0; k < built.n; k += 6) {
      const gap = (built.x[k] - state.x) ** 2 + (built.y[k] - state.y) ** 2;
      if (gap < least) [least, near] = [gap, k * built.ds];
    }
    const spot = project(built, state.x, state.y, near);
    const i = Math.max(0, Math.min(road.n - 1, Math.round(state.s / road.ds))), j = Math.max(0, Math.min(built.n - 1, Math.round(spot.s / built.ds)));
    return { state: { ...state, s: spot.s, n: spot.n }, backwards: Math.cos(road.psi[i] - built.psi[j]) < 0 };
  }

  // The air only moves with the car's own time: forwards, backwards, or not at all.
  stage.freeze(true);
  stage.onFrame((dt) => [post, ...posts].map((one) => one.step(dt)).some(Boolean));

  const drawn = () => new Promise<void>((done) => {
    const stop = stage.onDrawn(() => (stop(), done()));
    stage.redraw();
  });

  /** The sign and the yellow and red of the lane, where this course wants them. */
  function mark(next: Course): void {
    course = next;
    unmark();
    const { road, slow } = next;
    if (slow.kind === 'slow') {
      // The very sign that stands on the table, which can be about a bend that comes first.
      const { speed, left } = plateFor(slow, road.curve.left);
      paint?.tint(road, slow.start, slow.tooLate, road.curve.start);
      post.stand({ road, s: slow.start, speed, left, leftHand }, heightAt);
    } else post.hide();
    place.tint(1);
  }

  /** Takes away the free drive's signs and paint. */
  function unmark(): void {
    for (let i = 0; i < marked; i++) {
      [post, ...posts][i].hide();
      [paint, ...paints][i]?.fadeTint(0);
    }
    marked = 0;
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
    async load(next, surface, { neighbours, land, at, leftHand: onLeft, keepView = false, whole }, seed) {
      const { road } = next;
      // A new drive is counted along this road from the start. Loading the rest of a road keeps whichever way they're driving.
      if (!keepView) course = next;
      leftHand = onLeft;
      winter = isWinter(surface);
      // First, because the ground beside the road lies lower when there's no snow.
      if (!keepView) stage.setSurface(surface, 0);
      const scenery = sceneryOf({ neighbours, land, at, leftHand, whole }, next);
      if (!(await stage.loadRoad(road, { ...scenery, seed, keepView }))) return false;
      built = road;
      // A little at a time, because somebody may be looking at the table meanwhile.
      const mine = ++loading, wanted = () => mine === loading;
      if (!(await inPieces(town.build(neighbours, road, leftHand, heightAt), wanted, unseen))) return false;
      if (neighbours) stage.keepClear(town.covers);
      await breath();
      if (mine !== loading) return false;
      const spot = (s: number) => spotOn(road, s);
      if (land && at) {
        const along = Array.from({ length: Math.ceil((road.n * road.ds) / 120) }, (_, i) => spot(i * 120));
        if (!(await inPieces(hills.build(land.height, at, scenery.pines ?? 0.5, middleOf(whole ?? road), along, !!scenery.land), wanted, unseen))) return false;
      } else hills.clear();
      await breath();
      if (mine !== loading) return false;
      paint ??= createRoadPaint(scene, low, heightAt);
      clods ??= createClods(scene, low);
      ruts ??= createRuts(scene, low);
      lateAt = null;
      mark(next);
      if (!keepView) place.tidy();
      // Every new shader is made before the first picture that needs it, or that picture waits for each in turn.
      await stage.compileNew();
      if (mine !== loading) return false;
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
    clearOf: (state) => (course ? pastRoad(state, pavedOn(course.road, leftHand, state.s), car.measures.width) - car.measures.width : 0),
    marks(next, list) {
      unmark();
      course = next;
      list.forEach(({ start, late, to, speed, left }, i) => {
        if (i && !posts[i - 1]) posts.push(createPost(scene));
        if (i && !paints[i - 1]) paints.push(createRoadPaint(scene, low, heightAt));
        const [sign, lane] = [[post, ...posts][i], [paint, ...paints][i]];
        lane?.tint(next.road, start, late, to);
        lane?.fadeTint(TINT);
        sign.stand({ road: next.road, s: start, speed, left, leftHand }, heightAt);
      });
      marked = list.length;
      stage.redraw();
    },
    show(state, live = false) {
      const brake = state.brake > 0.02 ? 1 : 0;
      const paved = course && pavedOn(course.road, leftHand, state.s), past = paved ? pastRoad(state, paved, car.measures.width) : 0;
      if (live) outAt = past > 0 ? (outAt ?? state.t) : null;
      const jolt = outAt === null ? null : joltOf(state, past, state.t - outAt, winter);
      shake = jolt?.shake ?? 0;
      car.setPose(jolt ? { ...state, ax: jolt.ax, ay: jolt.ay, height: jolt.height } : state);
      car.setLights({ head: 1, day: 1, tail: 1, brake });
      const seen = onStage(state);
      stage.setCar(seen.state, { head: 1, brake, tail: 0.7 });
      // The way the road goes is the way the car drives it.
      if (seen.backwards) stage.view.subject.road += Math.PI;
      if (live) {
        stage.addMoment(seen.state);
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
      if (marked) for (let i = 0; i < marked; i++) [paint, ...paints][i]?.fadeTint(strength * TINT);
      else paint?.fadeTint(course?.slow.kind === 'slow' ? strength * TINT : 0);
      stage.redraw();
    },
    clear() {
      loading++;
      course = null;
      town.clear();
      hills.clear();
      unmark();
      place.late(null);
      place.tint(0);
      post.hide();
      place.tidy();
    },
    dispose() {
      place.clear();
      paint?.dispose();
      for (const one of [...posts, ...paints]) one.dispose();
      clods?.dispose();
      ruts?.dispose();
      post.dispose();
      car.dispose();
      stage.dispose();
    },
  };
  return place;
}
