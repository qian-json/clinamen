/** Everything on the table, put together. It draws only when something changed. */
import { Color, Mesh, MeshStandardMaterial, PerspectiveCamera, Raycaster, Vector2, Vector3, WebGLRenderer } from 'three';
import { createCar } from '../../../core/car';
import { type CarState, type Drive, type Road } from '../../../core/sim';
import { makeResolution, pictureTimer } from '../../../core/world/resolution';
import { INK, PAPER, SPRUCE } from '../palette';
import { makeCabin } from './cabin';
import { makeField } from './field';
import { makeFlag, type Flag } from './flag';
import { aim, apart, blend, type Frame } from './framing';
import { makeGround } from './ground';
import { makeHeights, type Heights } from './heights';
import { makeHint } from './hint';
import { PRESSED } from './land';
import { makeLens } from './lens';
import { makePieces } from './pieces';
import { cutBlock, spotOn, type Block, type Laid, type Shape } from './place';
import { makeSign, type Sign } from './sign';
import { makeSpray } from './spray';
import { makeStakes } from './stakes';
import { makeStudio } from './studio';
import { fitSurface, surfaceUniforms, THICK } from './surface';
import { makeThreads, type Threads } from './threads';
import { makeTray, type Tray } from './tray';
import { makeTrees } from './trees';
import { makeTries, type Tries } from './tries';

/** Most pixels to draw, whatever the screen. */
const MOST_PIXELS = 5_400_000;
/**
 * From across the table a car at true scale is too small to hold, so it's drawn bigger the farther away you
 * are. The physics always uses its real size, and the written part says so.
 */
const BIGGER = 1.6;
const BIGGEST = 2.9;
const [CLOSE, FAR] = [45, 130];
/** Most flags for drives of their own. */
const TRIES = 6;
/** The paper on a warm, dry day. */
const SUNNY = new Color('#f7d774');

export interface Model {
  readonly block: Block;
  readonly tray: Tray;
  /** The futures from where the car is, and the drives somebody made themselves. */
  readonly threads: Threads;
  readonly runs: Threads;
  readonly flag: Flag;
  readonly friend: Flag;
  readonly sign: Sign;
  /** A numbered flag for each drive somebody made. */
  readonly tries: Tries;
  /** The extra road that's on the table. */
  readonly laid: Laid;
  /** Where the car is. */
  readonly car: { x: number; y: number; psi: number };
  /** Resolves once the car is there to see. */
  ready: Promise<unknown>;
  /** `real` roads get a block that fits them. The toy bend always stays on the toy block, so it holds still while you bend it. */
  setRoad(road: Road, shape: Shape, real: boolean, leftHand: boolean, name: string): void;
  /** Slide extra road in or out. With `jump` it's simply there. */
  lay(next: Laid, jump?: boolean): void;
  /** Put the little trees on the extra road away, or back. */
  clearVerge(on: boolean): void;
  setSpeed(mph: number): void;
  setWeather(degrees: number, grip: number): void;
  setLost(from: number, proven: number, to: number): void;
  /** The blue line across the lane, in metres from the start of the curve, or null for none. */
  setMark(at: number | null): void;
  /** Press a drive into the snow. */
  setDrive(drive: Drive | null): void;
  /** Put the car somewhere in that drive, and show its tracks up to `frames`. `dug` is how far its nose is in the snow, 0 to 1. */
  setCar(state: CarState, frames: number, dug?: number): void;
  setHint(on: boolean): void;
  /** Where to look, and how quickly to get there. 0 jumps. */
  setFrame(frame: Frame, pace?: number): void;
  /** Window position of a spot on the model. */
  toPage(x: number, y: number, height: number): { x: number; y: number };
  /** The spot at a certain height that is under a window position, or null when that points at the sky. */
  under(px: number, py: number, height: number): { x: number; y: number } | null;
  heightAt(x: number, y: number): number;
  /** Runs before each picture. Give back true to keep going. */
  onFrame(run: (seconds: number) => boolean): void;
  onDrawn(run: () => void): void;
  wake(): void;
  /** Get the things that come later ready to draw. */
  warm(): void;
  resize(): void;
  /** A still of the model at any size, and where some spots on the model landed in it. */
  photo(frame: Frame, width: number, height: number, spots: { x: number; y: number; height: number }[]): { picture: HTMLCanvasElement; spots: { x: number; y: number }[] };
}

export function createModel(canvas: HTMLCanvasElement): Model {
  const gl = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
  gl.setPixelRatio(1);
  const studio = makeStudio(gl);
  const field = makeField(gl);
  const own = surfaceUniforms(field);
  const ground = makeGround(own);
  const extra = makePieces(own);
  const cabin = makeCabin(ground.object);
  const trees = makeTrees(ground.object);
  const stakes = makeStakes(ground.object);
  const threads = makeThreads(ground.object, 72, 1);
  const runs = makeThreads(ground.object, 8, 1.5);
  const hint = makeHint();
  const spray = makeSpray();
  const tray = makeTray(gl);
  const lens = makeLens(gl);
  const flag = makeFlag(INK, INK);
  const friend = makeFlag(SPRUCE, INK);
  const sign = makeSign(gl.capabilities.getMaxAnisotropy());
  const car = createCar({ paint: '#d01512', detail: 'high', changed: polish });
  const tries = makeTries(ground.object, TRIES);
  const flags = [flag, friend, ...tries.all];
  ground.object.add(flag.object, friend.object, sign.object, hint.mesh, spray.points);
  studio.scene.add(ground.object, extra.object, tray.object, car.object);

  /** The car has its own share of the softboxes, stronger than the snow's, so it shines like enamel. */
  function polish(): void {
    car.object.traverse((part) => {
      if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial)) return;
      part.material.envMap = studio.scene.environment;
      part.material.envMapIntensity = 0.85;
    });
    model.wake();
  }

  const carAt = { x: 0, y: 0, psi: 0 };
  const camera = new PerspectiveCamera();
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const runners: ((seconds: number) => boolean)[] = [];
  const watchers: (() => void)[] = [];
  let block: Block;
  let heights: Heights;
  let drive: Drive | null = null;
  let laid: Laid = { joined: 0, apart: false };
  let frame: Frame | null = null;
  let wanted: Frame | null = null;
  let pace = 0;
  let [width, height] = [1, 1];
  let stale = true;
  let running = 0;
  let last = 0;
  let lit = false;
  let bare = false;

  const most = () => Math.min(devicePixelRatio || 1, 2, Math.sqrt(MOST_PIXELS / Math.max(1, innerWidth * innerHeight)));
  const sharpness = makeResolution(most(), 1, pictureTimer(gl.getContext() as WebGL2RenderingContext));

  function fitCanvas(): void {
    [width, height] = [canvas.clientWidth, canvas.clientHeight];
    const [w, h] = [Math.round(width * sharpness.scale), Math.round(height * sharpness.scale)];
    gl.setSize(w, h, false);
    lens.resize(w, h);
    for (const part of [threads, runs]) part.resize(w, h, sharpness.scale);
    spray.resize(h);
    stale = true;
  }

  /** The lamp covers the block and whatever extra road is out. */
  function light(): void {
    const { width: w, depth: d, scale, reach, entry, piece } = block;
    const count = laid.joined + (laid.apart ? 1 : 0);
    const corners: [number, number, number][] = [];
    for (const high of [-THICK * scale, 11 * scale]) {
      for (const [x, y] of [[-w, -d], [w, -d], [-w, d], [w, d]]) corners.push([x / 2, y / 2, high]);
      corners.push([-tray.width / 2, -tray.middle - tray.depth / 2, high * 0.5], [tray.width / 2, -tray.middle - tray.depth / 2, high * 0.5]);
      for (let i = 1; i <= count; i++) {
        for (const n of reach) {
          const { x, y } = spotOn(block, laid, entry - i * piece, n);
          corners.push([x, y, Math.min(high, 6)]);
        }
      }
    }
    studio.light(corners);
  }

  /** Glide toward the wanted view. */
  function moveCamera(seconds: number): boolean {
    if (!wanted) return false;
    if (!frame || pace === 0 || still.matches) {
      if (frame === wanted) return false;
      frame = wanted;
      return true;
    }
    // Turns go the short way round.
    const near = frame.turn + Math.atan2(Math.sin(wanted.turn - frame.turn), Math.cos(wanted.turn - frame.turn));
    const next = blend(frame, { ...wanted, turn: near }, 1 - Math.exp(-seconds * pace));
    if (apart(next, { ...wanted, turn: near }) < 0.06) {
      const there = frame === wanted;
      frame = wanted;
      return !there;
    }
    frame = next;
    return true;
  }

  function draw(look: Frame, w: number, h: number): void {
    aim(camera, look, w, h);
    const { away } = look;
    const far = Math.min(1, Math.max(0, (away - CLOSE) / (FAR - CLOSE)));
    // Farther back still, on a long road, it shrinks only half as fast as the rest.
    const bigger = Math.min(BIGGEST, (1 + (BIGGER * block.scale ** 0.7 - 1) * far) * Math.max(1, away / (FAR * 1.25)) ** 0.5);
    car.object.scale.setScalar(bigger);
    own.uCar.value.set(carAt.x, carAt.y, 3.1 * bigger);
    sign.face(look.turn);
    const back = Math.max(1, away / (FAR * 1.25)) ** 0.5;
    sign.grow(Math.min(2.2, (1 + 0.6 * far) * back));
    for (const one of flags) {
      one.face(look.turn);
      one.grow(Math.min(1.8, (1 + 0.25 * far) * back));
    }
    lens.focus = away;
    lens.range = look.sharp;
    lens.blur = 0.75 + 0.25 * Math.min(1, away / 120);
    if (field.update(gl)) gl.shadowMap.needsUpdate = true;
    lens.draw(studio.scene, camera);
  }

  function tick(now: number): void {
    const seconds = Math.min(0.05, (now - last) / 1000);
    if (now - last < 200) sharpness.measure(now - last);
    last = now;
    let busy = false;
    for (const run of runners) busy = run(seconds) || busy;
    if (extra.step(still.matches ? 1 : seconds)) {
      raise();
      busy = stale = gl.shadowMap.needsUpdate = true;
    }
    for (const part of [threads, runs, ...flags]) if (part.step(seconds)) busy = stale = gl.shadowMap.needsUpdate = true;
    if (sign.step(seconds, sign.piece < 0 || extra.landed(sign.piece) > 0)) busy = stale = gl.shadowMap.needsUpdate = true;
    if (hint.step(seconds, !still.matches)) busy = stale = true;
    if (moveCamera(seconds)) busy = stale = true;
    if (sharpness.settle(!busy)) fitCanvas();
    if ((stale || busy) && frame) {
      stale = false;
      draw(frame, width, height);
      sharpness.drawn();
      for (const watch of watchers) watch();
    }
    running = (busy || stale) && !document.hidden ? requestAnimationFrame(tick) : 0;
  }

  /** Stand the trees and the matches on whatever extra road has landed. */
  function raise(): void {
    trees.raise(bare ? () => 0 : extra.landed, extra.shift);
    stakes.raise(extra.landed, extra.shift);
  }

  const ray = new Raycaster();
  const point = new Vector3();
  const spot = new Vector2();

  const model: Model = {
    tray,
    threads,
    runs,
    flag,
    friend,
    sign,
    tries,
    car: carAt,
    get laid() {
      return laid;
    },
    ready: car.ready,
    get block() {
      return block;
    },
    setRoad(road, shape, real, leftHand, name) {
      block = cutBlock(road, shape, real, leftHand);
      heights = makeHeights(block);
      field.setBlock(block);
      fitSurface(own, block, field.long);
      ground.setBlock(block);
      extra.setBlock(block);
      trees.setBlock(block, heights, cabin.setBlock(block, heights));
      stakes.setBlock(block, heights);
      for (const part of [threads, runs]) part.setBlock(block, heights);
      tray.setBlock(block);
      tray.setName(name);
      for (const one of [...flags, sign]) one.size = block.scale ** 0.7;
      studio.fit(tray.width, tray.depth, tray.middle, tray.table);
      model.lay(laid);
    },
    lay(next, jump = false) {
      const joined = Math.min(block.most, Math.max(0, next.joined));
      const apart = next.apart && joined < block.most;
      const changed = joined !== laid.joined || apart !== laid.apart;
      laid = { joined, apart };
      extra.lay(laid, jump);
      if (jump) raise();
      for (const part of [threads, runs]) part.setPieces(joined);
      if (changed || jump || !lit) light();
      lit = true;
      model.wake();
    },
    clearVerge(on) {
      if (bare === on) return;
      bare = on;
      raise();
      model.wake();
    },
    setSpeed(mph) {
      tray.setSpeed(mph);
      model.wake();
    },
    setWeather(degrees, grip) {
      tray.setTemperature(degrees);
      own.uGrip.value = grip;
      // Above freezing the snow goes and the grass comes back.
      own.uMelt.value = Math.min(1, Math.max(0, (grip - 0.3) / 0.35));
      const warm = Math.min(1, Math.max(0, (grip - 0.25) / 0.45));
      trees.setMelt(warm);
      cabin.setMelt(warm);
      const paper = new Color(PAPER).lerp(SUNNY, warm);
      extra.setShade(studio.setPaper(paper));
      document.documentElement.style.setProperty('--paper', `#${paper.getHexString()}`);
      model.wake();
    },
    setLost(from, proven, to) {
      own.uLost.value.set(from, proven, to);
      model.wake();
    },
    setMark(at) {
      own.uMark.value = at ?? 1e4;
      model.wake();
    },
    setDrive(next) {
      drive = next;
      field.setPath(next);
      spray.setDrive(next, heights);
      stakes.setDrive(next);
      model.wake();
    },
    setCar(state, frames, dug = 0) {
      const { road } = block;
      Object.assign(carAt, { x: state.x, y: state.y, psi: state.psi });
      const i = Math.max(0, Math.min(road.n - 1, Math.round(state.s / road.ds)));
      const chi = state.psi - road.psi[i];
      // The car settles on the four spots under its wheels, where the snow is pressed down.
      const under = [[1.2, 0.8], [1.2, -0.8], [-1.5, 0.8], [-1.5, -0.8]].map(([a, b]) => {
        const [c, s] = [Math.cos(state.psi), Math.sin(state.psi)];
        return (1 - PRESSED) * heights.on(state.x + a * c - b * s, state.y + a * s + b * c, state.n + a * Math.sin(chi) + b * Math.cos(chi));
      });
      const [fl, fr, rl, rr] = under;
      const roll = (fr + rr - fl - rl) / 3.2;
      car.setPose({
        ...state,
        height: (fl + fr + rl + rr) / 4 - dug * 0.16,
        pitch: (fl + fr - rl - rr) / 5.4 - state.brake * 0.02 - dug * 0.1,
        roll: roll * (1 + dug * 0.8) + state.u * state.r * 0.006,
      });
      car.setLights({ day: 1, tail: 0.5, brake: state.brake > 0.02 ? 1 : 0 });
      field.showPath(frames);
      if (drive) {
        spray.setTime(frames * drive.dt);
        stakes.setTime(frames * drive.dt);
      }
      gl.shadowMap.needsUpdate = true;
      model.wake();
    },
    setHint(on) {
      hint.show(on ? drive : null, heights);
      model.wake();
    },
    setFrame(next, speed = 5) {
      const same = wanted && apart(next, wanted) < 0.001;
      wanted = same ? wanted : next;
      pace = speed;
      if (!same || speed === 0) model.wake();
    },
    toPage(x, y, h) {
      point.set(x, h, -y).project(camera);
      return { x: (point.x * 0.5 + 0.5) * width, y: (0.5 - point.y * 0.5) * height };
    },
    under(px, py, h) {
      ray.setFromCamera(spot.set((px / width) * 2 - 1, 1 - (py / height) * 2), camera);
      const { origin, direction } = ray.ray;
      if (direction.y > -0.02) return null;
      const t = (h - origin.y) / direction.y;
      return { x: origin.x + direction.x * t, y: -(origin.z + direction.z * t) };
    },
    heightAt: (x, y) => heights.at(x, y),
    onFrame: (run) => void runners.push(run),
    onDrawn: (run) => void watchers.push(run),
    wake() {
      stale = true;
      if (running || document.hidden) return;
      last = performance.now();
      running = requestAnimationFrame(tick);
    },
    warm: () => lens.warm(studio.scene, camera),
    resize() {
      fitCanvas();
      model.wake();
    },
    photo(look, w, h, spots) {
      gl.setSize(w, h, false);
      lens.resize(w, h);
      for (const part of [threads, runs]) part.resize(w, h, 1.6);
      draw(look, w, h);
      const copy = document.createElement('canvas');
      [copy.width, copy.height] = [w, h];
      copy.getContext('2d')!.drawImage(gl.domElement, 0, 0);
      const found = {
        picture: copy,
        spots: spots.map((at) => {
          point.set(at.x, at.height, -at.y).project(camera);
          return { x: (point.x * 0.5 + 0.5) * w, y: (0.5 - point.y * 0.5) * h };
        }),
      };
      fitCanvas();
      model.wake();
      return found;
    },
  };
  document.addEventListener('visibilitychange', () => document.hidden || model.wake());
  fitCanvas();
  return model;
}

