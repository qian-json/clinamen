/** The road in 3D: the land around it, the cars, the paint and the sign on it, and where the camera stands. */
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, SRGBColorSpace, Vector3, type ShaderMaterial } from 'three';
import { createCar, type Car } from '../../../core/car';
import type { LatLon } from '../../../core/road';
import { F, startState, type CarState, type Drive, type Road } from '../../../core/sim';
import { createStage, type PlacedSign, type Shot, type Stage } from '../../../core/world';
import type { Room } from '../map/winterMap';
import { fitStand, standShot, type Place, type Stand } from './framing';
import { createGhost } from './ghost';
import { createHorizon, type Land } from './horizon';
import type { Neighbourhood } from './neighbourhood';
import { morning } from './looks';
import { createPaint } from './paint';
import { momentOf, pointOn } from './path';
import { createTrail } from './trail';
import { createTown } from './town';
import { createTrees } from './trees';
import { createRoadWords } from './words';

/** The three roads the same choice is tried on, slickest first, because that car ends up in front. */
export const SURFACES = [
  { id: 'ice', name: 'Ice', paint: '#0f4596', trail: '#1d5fb8' },
  { id: 'snow', name: 'Packed snow', paint: '#e9edf1', trail: '#ffffff' },
  { id: 'dry', name: 'Dry road', paint: '#12663f', trail: '#1f8a55' },
] as const;

/** How wide the cars' lines are in metres, up close and from above. They run side by side, so none hides another. */
const LINE = { near: 0.26, far: 0.8 };
const ASIDE = [0, 1, -1];
/** With more buildings than this around, it's a town. */
const BUILT = 14;
/** Half a lane, less the painted edge. */
const EDGE = 1.72;

/** The answer painted on the road, in metres along it. */
export interface Answered {
  sign: number;
  /** The last spot where an ordinary driver can start to brake. */
  last: number;
  /** The last way out found, and from where even an ideal car can't stay in. Null when there's no such spot. */
  lastWay: number | null;
  hopeless: number | null;
}

/** One of the cars as it was last shown. */
export interface Shown extends Place {
  height: number;
  /** The way it points. */
  psi: number;
  s: number;
  /** 0 while it's still part of the car in front, 1 when it stands on its own. */
  apart: number;
}

export interface RoadScene {
  readonly stage: Stage;
  readonly road: Road | null;
  /** Builds a road and what stands around it, a piece at a time. `woods` from 0 to 1 is how many trees there are at least, as far as anyone knows. */
  load(road: Road, woods: number | null, seed: number, neighbours: Promise<Neighbourhood | null>): Promise<boolean>;
  /** Puts the real land behind the road, or takes it away. */
  setLand(land: Land | null, at?: LatLon): void;
  /** Where the camera has to stand to see a stretch of road in the free part of the page. */
  overview(from: number, to: number, room: Room): Stand;
  /** The same for the answer: more from the side, so what's painted on the road can be read. */
  answerView(from: number, to: number, room: Room): Stand;
  /** Goes there. Trees and buildings between that spot and the road are taken out first. */
  stand(stand: Stand, seconds: number): void;
  cut(shot: Shot): void;
  /** Lets something else say where the camera stands, picture by picture, until it's there. */
  follow(where: () => { stand: Stand; there: boolean }): void;
  /** Where a spot on the road is on the page. `n` is metres left of the middle of your lane. */
  toPage(s: number, n: number, height: number, out: { x: number; y: number; w: number }): void;
  /** How far along the road the pointer is. */
  along(clientX: number, clientY: number): number | null;
  /** The orange line under the flag. */
  setGuess(s: number | null): void;
  setAnswer(answer: Answered | null, grow?: boolean): void;
  /** For someone at the wheel the paint goes, apart from one line where the last chance is. */
  driving(on: boolean): void;
  setSign(face: HTMLCanvasElement | null, s: number): void;
  /** From above, the sign on the page stands in for the one in the snow. */
  showSign(shown: boolean): void;
  /** The three drives the cars and their lines follow, ice first. `tracks` also marks the snow, for watching up close. */
  setDrives(drives: readonly Drive[], tracks: boolean): void;
  /** Shows those drives at one moment. Lines start `from` this far along the road. */
  showCars(seconds: number, from: number): void;
  /** Shows one car that isn't being replayed. */
  showOne(state: CarState): void;
  hideCars(): void;
  readonly cars: readonly Shown[];
}

export function createScene(canvas: HTMLCanvasElement): RoadScene {
  const stage = createStage(canvas, morning, { restAfter: 8 });
  const cars: Car[] = SURFACES.map(({ paint }, i) => createCar({ paint, contactShadow: i > 0, changed: () => stage.redraw() }));
  const ghosts = cars.map((car, i) => (i ? createGhost(car.object) : null));
  const shown: Shown[] = cars.map(() => ({ x: 0, y: 0, height: 0, psi: 0, s: 0, apart: 0 }));
  cars.forEach((car, i) => {
    if (i === 0) stage.addCar(car.object);
    else stage.scene.add(car.object);
    car.object.visible = false;
  });

  const lane = { left: EDGE, right: -EDGE };
  const guess = createPaint({ colour: '#ff6b12', ...lane });
  const late = createPaint({ colour: '#ffc400', ...lane });
  const unsure = createPaint({ colour: '#ffc400', stripe: { colour: '#14181d', width: 2.2 }, ...lane });
  const gone = createPaint({ colour: '#14181d', ...lane });
  const lastLine = createPaint({ colour: '#ffc400', ...lane });
  const answerPaint = [late, unsure, gone];
  const [reactWords, lateWords, goneWords] = [createRoadWords('#f4f7fb'), createRoadWords('#14181d'), createRoadWords('#ffc400')];
  const painted = new Group().add(...answerPaint.map((p) => p.mesh), reactWords.mesh, lateWords.mesh, goneWords.mesh);
  /** The other two cars bring their own road with them. */
  const patches = [createPaint({ colour: '#f3f7fc', soft: 5, ...lane }), createPaint({ colour: '#565c63', soft: 5, ...lane })];
  for (const patch of patches) patch.mesh.renderOrder = 10.5;
  const trails = SURFACES.map(({ trail }) => createTrail(trail));
  const horizon = createHorizon();
  const [town, trees] = [createTown(stage.scene, stage.detail === 'low'), createTrees(stage.scene)];
  stage.scene.add(horizon.mesh, guess.mesh, lastLine.mesh, painted, ...patches.map((p) => p.mesh), ...trails.map((t) => t.mesh));

  let road: Road | null = null;
  let drives: readonly Drive[] = [];
  let sign: PlacedSign | null = null;
  let unpaint: (() => void) | null = null;
  let signShown = false;
  let growth = 1;
  let lastAt: number | null = null;
  /** The stretch of road the last view was for. */
  let seen: readonly [from: number, to: number] = [0, 0];

  const heightAt = (x: number, y: number, near?: number) => stage.heightAt(x, y, near);
  /** The stage glides even for people who asked for less motion, so for them every move is a cut. */
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  /** The paint runs up the road like a blind being drawn, and the words arrive with it. */
  function grow(part: number): void {
    const eased = 1 - (1 - part) ** 3;
    for (const paint of answerPaint) paint.grow(eased);
  }
  stage.onFrame((dt) => {
    if (growth >= 1) return false;
    growth = Math.min(1, growth + dt / 0.9);
    grow(growth);
    return true;
  });

  const isTall = () => canvas.clientWidth < canvas.clientHeight * 0.85;
  /** Fits a stretch of road, seen from `turn` degrees off the way it runs into the curve. */
  function lookAlong(from: number, to: number, room: Room, turn: number, tilt: number): Stand {
    const compass = 90 - (pointOn(road!, road!.curve.start - 20).psi * 180) / Math.PI;
    const places: Place[] = [];
    seen = [from, to];
    for (let s = from; s <= to; s += 6) places.push(pointOn(road!, s, -2), pointOn(road!, s, 5.5));
    return fitStand(places, { width: canvas.clientWidth, height: canvas.clientHeight }, room, tilt, compass + turn, isTall() ? 54 : 42);
  }

  const scene: RoadScene = {
    stage, cars: shown,
    get road() {
      return road;
    },
    async load(next, woods, seed, neighbours) {
      const before = road;
      road = next;
      const around = await neighbours;
      if (road !== next) return false;
      // Where people live there are fewer trees, and no need for a made-up house.
      const built = (around?.buildings.length ?? 0) > BUILT;
      const thick = around ? Math.max(woods ?? 0, 0.1 + around.woods * 0.6) * (built ? 0.7 : 1) : woods ?? 0.5;
      const done = await stage.loadRoad(next, { trees: thick, poles: false, house: !around?.buildings.length && thick > 0.3, rail: !built, seed });
      if (done) {
        town.build(around, next, heightAt);
        trees.clear(town.covers);
      } else if (road === next) road = before;
      return done;
    },
    setLand(land, at) {
      horizon.hide();
      if (land && at && road) {
        const { start, end } = road.curve;
        const sun = pointOn(road, start - 30).psi + (morning.keyAt * Math.PI) / 180;
        const high = (morning.keyHeight * Math.PI) / 180;
        horizon.build(land, at, pointOn(road, (start + end) / 2), pointOn(road, 0), new Vector3(Math.cos(sun) * Math.cos(high), Math.sin(high), -Math.sin(sun) * Math.cos(high)));
      }
      stage.redraw();
    },
    // On a wide page the road always runs up to the right, clear of the words, with the mountains behind it.
    overview: (from, to, room) => lookAlong(from, to, room, isTall() ? (road!.curve.left ? -9 : 9) : -27, isTall() ? 76 : 77),
    answerView(from, to, room) {
      if (isTall()) return lookAlong(from, to, room, road!.curve.left ? -9 : 9, 68);
      // A long stretch is seen from far back, where the hills are, so it's seen from a little higher up.
      const long = Math.max(0, Math.min(1, (to - from - 280) / 350));
      return lookAlong(from, to, room, -36 + 10 * long, 75 - 9 * long);
    },
    stand(stand, seconds) {
      if (road) {
        const spots: Place[] = [];
        for (let s = Math.max(0, seen[0]); s <= seen[1]; s += 6) spots.push(pointOn(road, s), pointOn(road, s, -2.5));
        trees.open(stand, spots);
        town.open({ stand, spots });
      }
      stage.view.go(standShot(stand, { width: canvas.clientWidth, height: canvas.clientHeight }), { seconds: still.matches ? 0 : seconds });
    },
    cut(shot) {
      town.open(null);
      stage.view.cut(shot);
      stage.view.settle();
    },
    follow(where) {
      const page = { width: canvas.clientWidth, height: canvas.clientHeight };
      const put = ({ stand }: { stand: Stand }) => stage.view.cut(standShot(stand, page));
      put(where());
      const stop = stage.onFrame(() => {
        const now = where();
        put(now);
        if (now.there) stop();
        return !now.there;
      });
    },
    toPage(s, n, height, out) {
      const p = pointOn(road!, s, n);
      stage.toPage(p.x, p.y, heightAt(p.x, p.y, s) + height, out);
    },
    along: (x, y) => stage.roadAt(x, y)?.s ?? null,
    setGuess(s) {
      if (s === null || !road) guess.mesh.visible = false;
      else guess.lay(road, s - 0.9, s + 0.9, heightAt);
      stage.redraw();
    },
    setAnswer(answer, growing = false) {
      for (const paint of answerPaint) paint.mesh.visible = false;
      for (const words of [reactWords, lateWords, goneWords]) words.hide();
      lastAt = answer?.last ?? null;
      if (answer && road) {
        const end = road.curve.start;
        // Until the search is done, the whole stretch is simply too late for you.
        const lastWay = Math.min(end, Math.max(answer.last, answer.lastWay ?? (answer.hopeless === null ? end : answer.last)));
        const hopeless = Math.min(end, Math.max(lastWay, answer.hopeless ?? end));
        late.lay(road, answer.last, lastWay, heightAt);
        unsure.lay(road, lastWay, hopeless, heightAt);
        gone.lay(road, hopeless, end, heightAt);
        reactWords.write(['TIME TO REACT', 'REACT'], road, answer.sign, answer.last, heightAt);
        lateWords.write(['TOO LATE FOR YOU', 'TOO LATE'], road, answer.last, lastWay, heightAt);
        goneWords.write(['TOO LATE FOR ANYONE', 'TOO LATE'], road, hopeless, end, heightAt);
        growth = growing && !still.matches ? 0 : 1;
        if (growth === 0) grow(0);
      }
      stage.redraw();
    },
    driving(on) {
      painted.visible = !on;
      lastLine.mesh.visible = on && lastAt !== null;
      if (on && road && lastAt !== null) lastLine.lay(road, lastAt - 0.25, lastAt + 0.25, heightAt);
      stage.redraw();
    },
    setSign(face, s) {
      unpaint?.();
      sign?.dispose();
      sign = unpaint = null;
      if (!face || !road) return;
      sign = stage.addSign({ s, side: road.curve.left ? 'right' : 'left', out: 1.6, face: { arrow: 'left', plate: ' ' } });
      unpaint = repaint(sign, face);
      scene.showSign(signShown);
    },
    showSign(next) {
      signShown = next;
      if (sign) sign.object.visible = next;
      stage.redraw();
    },
    setDrives(next, tracks) {
      drives = next;
      stage.setDrive(tracks ? next[0] : null);
      const wide = tracks ? LINE.near : LINE.far;
      next.forEach((drive, i) => trails[i].lay(drive, ASIDE[i] * wide * 1.5, wide, heightAt));
      if (tracks && road) for (const patch of patches) patch.lay(road, next[0].data[F.s] - 12, road.curve.end + 34, heightAt);
    },
    showCars(seconds, from) {
      const states = drives.map((drive) => momentOf(drive, seconds));
      for (let i = states.length; i < cars.length; i++) {
        cars[i].object.visible = trails[i].mesh.visible = false;
        shown[i].apart = 0;
      }
      states.forEach((state, i) => {
        const car = cars[i];
        const lead = states[i - 1];
        // A car behind the first fades in as it falls back, as if one car came apart into three.
        const apart = lead ? Math.max(0, Math.min(1, (Math.hypot(lead.x - state.x, lead.y - state.y) - 0.5) / 4.5)) : 1;
        car.setLights({ head: apart === 1 ? 0.4 : 0, day: apart === 1 ? 1 : 0, tail: 0.5 * apart, brake: state.brake > 0.02 ? apart : 0 });
        const height = heightAt(state.x, state.y, state.s);
        if (i === 0) {
          car.object.visible = true;
          car.setPose({ ...state, height: 0 });
          stage.setCar(state, { head: 0, tail: 0.3, brake: state.brake > 0.02 ? 0.6 : 0 });
        } else {
          car.setPose({ ...state, height });
          ghosts[i]!.fade(apart);
          const patch = patches[i - 1];
          patch.window(state.s - 9, state.s + 9);
          patch.strength(apart * 0.94);
        }
        trails[i].show(seconds, from, apart);
        Object.assign(shown[i], { x: state.x, y: state.y, psi: state.psi, s: state.s, apart, height: height + 1.9 });
      });
      stage.setTime(seconds);
    },
    showOne(state) {
      cars[0].object.visible = true;
      cars[1].object.visible = cars[2].object.visible = false;
      cars[0].setPose({ ...state, height: 0 });
      cars[0].setLights({ head: 0.4, day: 1, tail: 0.5, brake: state.brake > 0.02 ? 1 : 0 });
      stage.setCar(state, { head: 0, tail: 0.3, brake: state.brake > 0.02 ? 0.6 : 0 });
      Object.assign(shown[0], { x: state.x, y: state.y, psi: state.psi, s: state.s, apart: 1, height: heightAt(state.x, state.y, state.s) + 1.9 });
    },
    hideCars() {
      for (const car of cars) car.object.visible = false;
      for (const part of [...patches.map((p) => p.mesh), ...trails.map((t) => t.mesh)]) part.visible = false;
      // The stage keeps shading the ground under its car, so leave that far back, out of the picture.
      if (road) stage.setCar(startState(road, { speed: 1, grip: 0.12 }, 0), { head: 0, tail: 0, brake: 0 });
      stage.setDrive(null);
      stage.redraw();
    },
  };
  return scene;
}

/**
 * Puts our own picture on a stage sign, the diamond's square above the plate. Road signs throw light straight back, so
 * this one is as bright in the shade as in the sun. Returns a function that cleans up after it.
 */
function repaint(sign: PlacedSign, face: HTMLCanvasElement): () => void {
  const texture = new CanvasTexture(face);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
  const own: [Mesh, Mesh['material']][] = [];
  sign.object.traverse((part) => {
    if (!(part instanceof Mesh) || !(part.material as ShaderMaterial).uniforms?.uFace) return;
    own.push([part, part.material]);
    part.material = material;
  });
  return () => {
    for (const [part, before] of own) part.material = before;
    texture.dispose();
    material.dispose();
  };
}
