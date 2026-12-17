/** Everything on the board, put together. It draws only when something changed. */
import { Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Raycaster, Vector2, Vector3, WebGLRenderer, type Color } from 'three';
import { createCar, type Car } from '../../../core/car';
import { handsOff } from '../../../core/pace';
import { finish, inPieces, type Work } from '../../../core/world/pieces';
import type { OwnCar } from '../../../core/cars';
import type { Road, SurfaceId } from '../../../core/sim';
import type { Climate } from '../../../core/world/climate';
import { makeResolution, pictureTimer } from '../../../core/world/resolution';
import { CAR } from '../paint';
import { tidy, type Around } from './around';
import { makeBoard, type Board, type Scale } from './board';
import { cutOut, spotAt, type Cut, type Turned } from './cut';
import { makeDemo, type Drive } from './demo';
import { makeField } from './field';
import { aim, blend, fit, type Frame, type Free, type Words } from './framing';
import { makeGround } from './ground';
import { groundHeight, HALF } from './land';
import { makeHouses } from './houses';
import { makeLens } from './lens';
import { makePoles } from './poles';
import { GENTLE } from './relief';
import { makeSeason } from './season';
import { makeDryMark, makeSign, makeTurnMark } from './sign';
import { angleFor } from './stand';
import { makeStudio } from './studio';
import type { SideStreet } from './streets';
import { makeSurface } from './surface';
import { makeTrees } from './trees';
import { BLOCKS, viewFor, type Block, type Shape, type View } from './view';

/** Most pixels to draw, and most for every one of the page's own, on a big screen and on a phone. Phones have finer screens and smaller chips. */
const BIG = { pixels: 3_200_000, fine: 2 } as const;
const SMALL = { pixels: 2_000_000, fine: 2.5 } as const;
/** Windows whose short side is under this are phones, in the page's pixels. */
const PHONE = 600;
/** Seconds for the block to rise out of the map, and to sink back. */
const [RISE, SINK] = [1.25, 0.65];
/** Seconds the land takes to follow a new answer, roughly. */
const FOLLOW = 0.16;
/** How your car is parked on the board. A pickup comes out longer than usual and a small car shorter. */
const PARKED = 0.42;
/** The sign is drawn bigger on a phone. */
const SIGN: Record<Shape, number> = { wide: 1.2, tall: 1.4, short: 1.45 };
/** Units from the road to a sign, so its face never lies over the lane, and between the two signs, so neither hides the other. */
const OFF: Record<Shape, number> = { wide: 3.1, tall: 6.2, short: 3.4 };
const APART: Record<Shape, number> = { wide: 12, tall: 21, short: 15 };
/**
 * How long after sinking the big pictures go, and the time between two of them, in ms. Long enough for a drive and the
 * way back: making them again on return costs a picture of a tenth of a second or more on a big, fine screen.
 */
const LET_GO = { after: 45_000, apart: 120 } as const;
/** Seconds the board takes to move over when the words beside it need more room. */
const ASIDE = 0.4;

export interface Answer {
  /** Metres before the curve where the sign goes, or null for no sign. */
  back: number | null;
  /** Metres before the curve from where it's too late, or 0 when it never is. */
  late: number;
  /** Which way the bend goes that the sign is about. */
  left: boolean;
  /** That's a bend on the way, so the curve gets a small sign of its own. */
  before: boolean;
  /** The distance taken apart: how many metres before the curve each part is over. Null while nobody asked. */
  ends: { notice: number; slowing: number; spare: number } | null;
  /** The same on a dry road, or null when that wouldn't say anything. */
  dry: number | null;
  /** What the sign says. */
  speed: string;
  unit: string;
}

export interface Model {
  readonly board: Board;
  /** The paper behind it, right now. */
  readonly paper: Color;
  readonly rising: boolean;
  /** `known` is how many metres of the road into the curve come from the map. */
  setRoad(road: Road, known: number, shape: Shape, leftHand: boolean, around: Around | null): void;
  /** How hilly it really is there, as a share of the toy's full hills. Comes before what stands on them. */
  setHills(hills: number): void;
  setAround(around: Around): void;
  /** What grows there, and the line down the middle. Comes before the road or what stands around it. */
  setClimate(climate: Climate, middle: 'yellow' | 'white'): void;
  setSurface(id: SurfaceId, jump: boolean): void;
  setAnswer(answer: Answer, jump: boolean): void;
  setScale(scale: Scale): void;
  setSpeed(value: number): void;
  setStop(stop: number): void;
  /** Resolves once the car is there to see. The old one stays until then. */
  setCar(own: OwnCar): Promise<unknown>;
  /** Drive the answer once. Anything that changes stops it. */
  demo(drive: Drive): void;
  /** Where the board may be in the window, and the words it stays clear of. */
  setFree(free: Free, words?: Words, glide?: boolean): void;
  /** Out of the map at a spot in the window, or just up. Resolves when it's there. */
  rise(from?: { x: number; y: number }): Promise<void>;
  sink(): Promise<void>;
  toPage(x: number, y: number, height: number): { x: number; y: number };
  /** The spot at a certain height that is under a spot in the window, or null when that points at the sky. */
  under(px: number, py: number, height: number): { x: number; y: number } | null;
  /** How far up it has come, 0 to 1, before each picture that moves it. */
  onRise(run: (part: number) => void): void;
  onDrawn(run: () => void): void;
  wake(): void;
  /** Draw everything once, out of sight, so nothing stutters later. */
  warm(): Promise<void>;
  resize(): void;
  dispose(): void;
}

/** Whether a spot is on a street or right beside one. Asked for every tree that might be planted, so the points are filed by squares. */
function streetsNear(streets: readonly SideStreet[]): (x: number, y: number) => boolean {
  const points = streets.flatMap(({ line }) => line);
  const size = Math.max(16, ...points.map((p) => p.half + 8)), squares = new Map<number, typeof points>();
  const key = (i: number, j: number) => i * 65_537 + j;
  for (const p of points) {
    const k = key(Math.floor(p.x / size), Math.floor(p.y / size));
    (squares.get(k) ?? squares.set(k, []).get(k)!).push(p);
  }
  return (x, y) => {
    const [i, j] = [Math.floor(x / size), Math.floor(y / size)];
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (const p of squares.get(key(i + di, j + dj)) ?? []) if (Math.hypot(p.x - x, p.y - y) < p.half + 8) return true;
    return false;
  };
}

export const createModel = (canvas: HTMLCanvasElement): Model => finish(modelInSteps(canvas));

/** The same, a piece at a time, for a board that's made while somebody looks at the map. */
export function* modelInSteps(canvas: HTMLCanvasElement): Work<Model> {
  const gl = new WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'high-performance' });
  gl.debug.checkShaderErrors = import.meta.env.DEV;
  gl.setPixelRatio(1);
  yield;
  const studio = makeStudio(gl);
  yield;
  const season = makeSeason();
  const field = makeField(gl);
  const surface = makeSurface({ ...field.uniforms, ...season.uniforms }, studio.paper);
  const ground = makeGround(surface);
  const land = new Group();
  const sharpest = gl.capabilities.getMaxAnisotropy();
  yield;
  const [sign, dryMark, turnMark, board] = [makeSign(sharpest), makeDryMark(sharpest), makeTurnMark(sharpest), makeBoard(sharpest)];
  yield;
  const parts = { trees: makeTrees(land, season), houses: makeHouses(land, season), poles: makePoles(land) };
  // Nothing may wait from here on: the cars tell the model when they're loaded, and what follows starts listening to the page.
  yield;
  const parked: Car = createCar({ paint: CAR, detail: 'high', changed: () => polish(parked) });
  const small: Car = createCar({ paint: CAR, detail: 'low', changed: () => polish(small) });
  const demo = makeDemo(small, land);
  const lens = makeLens(gl);
  land.add(ground.object, sign.object, dryMark.object, turnMark.object);
  board.object.add(parked.object);
  studio.scene.add(land, board.object);

  /** The cars have their own share of the softboxes, stronger than the land's, so they shine like enamel. */
  function polish(car: Car): void {
    car.object.traverse((part) => {
      if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial)) return;
      part.material.envMap = studio.scene.environment;
      part.material.envMapIntensity = 0.85;
    });
    gl.shadowMap.needsUpdate = true;
    model.wake();
  }

  const camera = new PerspectiveCamera();
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const watchers: (() => void)[] = [];
  const risers: ((part: number) => void)[] = [];
  let block: Block = BLOCKS.wide;
  let cut: (Cut & Turned) | null = null;
  let view: View = viewFor(block, { boxes: new Float32Array([0, 50, 0, 50, 0, 50, 0, 50]), left: true }, 0);
  let around: Around | null = null;
  let climate: Climate = { pines: 0.5, dry: 0, trees: 1 };
  let answer: Answer = { back: null, late: 0, left: true, before: false, ends: null, dry: null, speed: '', unit: '' };
  /** Where the sign, the start of the red, the dry mark and the ends of the parts are now, on their way to the answer, and how fast they're going. `apart` is how much the parts show. */
  const at = { back: 0, late: 0, dry: 0, notice: 0, slowing: 0, spare: 0, apart: 0 };
  const going = { ...at };
  /** The hills as they are, as the heights say they should be, and how much of that the town leaves. */
  const hills = { now: 0, real: GENTLE, left: 1 };
  let home: Frame | null = null;
  let frame: Frame | null = null;
  let [free, words]: [Free, Words | undefined] = [[0.02, 0.1, 0.98, 0.98], undefined];
  let risen = 0;
  /** The board on its way to another place in the window. */
  let aside: { from: Frame; part: number } | null = null;
  let trip: { to: 0 | 1; from: Frame; done(): void } | null = null;
  let [width, height] = [1, 1];
  let [stale, moved, asleep, gone] = [true, true, true, false];
  let running = 0;
  let last = 0;

  // It fills the window, and it's made before it has a size of its own.
  const { pixels, fine } = Math.min(innerWidth, innerHeight) < PHONE ? SMALL : BIG;
  const most = Math.min(devicePixelRatio || 1, fine, Math.sqrt(pixels / Math.max(1, innerWidth * innerHeight)));
  // On a plain screen a slow chip may go a little under one pixel per pixel, for a smooth board.
  const sharpness = makeResolution(most, Math.min(1, most * 0.7), pictureTimer(gl.getContext() as WebGL2RenderingContext));

  function fitCanvas(): void {
    [width, height] = [Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight)];
    const [w, h] = [Math.round(width * sharpness.scale), Math.round(height * sharpness.scale)];
    // Giving the canvas its own size again still throws its picture away and makes a new one, which holds up a picture.
    if (canvas.width !== w || canvas.height !== h) gl.setSize(w, h, false);
    // The big pictures only change when their size does, or when they were given back while the board slept.
    lens.resize(w, h);
    stale = true;
  }

  /** The view with the whole board in the free part of the window. With `glide` the board moves over there. */
  function settle(glide = false): void {
    if (!cut) return;
    const [bw, front, back] = [board.width / 2, -board.middle - board.depth / 2, -board.middle + board.depth / 2];
    const spots: [number, number, number][] = [];
    // All along the edges, or one could cut across the words between two corners.
    for (let i = 0; i <= 8; i++) {
      const [x, y] = [bw * (i / 4 - 1), front + ((back - front) * i) / 8];
      spots.push([x, front, board.table], [x, back, board.table], [-bw, y, board.table], [bw, y, board.table]);
    }
    const [w, d] = [block.width / 2, block.depth / 2];
    for (const x of [-w, -w / 2, 0, w / 2, w]) spots.push([x, d - 4, 9]);
    home = fit(angleFor(block.shape, cut.left), spots, free, width / height, words);
    if (!trip && risen === 1) {
      aside = glide && frame && !still.matches ? { from: frame, part: 0 } : null;
      if (!aside) frame = home;
    }
    stale = true;
  }

  /** Put everything where the land has it now. */
  function arrange(): void {
    if (!cut) return;
    view = viewFor(block, cut, at.back, hills.now);
    field.setView(view);
    for (const part of [parts.trees, parts.houses]) part.place(view, season);
    parts.poles.place(block, cut, view, season);
    plant();
  }

  function plant(): void {
    if (!cut) return;
    for (const [one, back] of [[sign, at.back], [dryMark, at.dry], [turnMark, 0]] as const) {
      const spot = spotAt(cut, -back);
      const n = -cut.other * (HALF * view.lane + (one === sign ? OFF[block.shape] : OFF[block.shape] * 0.7));
      const [x, y] = [spot.x * view.zoom + view.x - n * Math.sin(spot.psi), spot.y * view.zoom + view.y + n * Math.cos(spot.psi)];
      one.stand(x, y, groundHeight(view, spot.x, spot.y, 2, season.snowy(x, y) > 0.5) - 0.1, spot.psi, home?.turn ?? 0);
    }
    surface.setLane(at.back, Math.min(at.late, at.back), sign.up * Math.min(1, at.back / 6));
    surface.setParts(at.notice, at.slowing, at.spare, at.apart);
  }

  /** Let the sign walk toward the answer. Quick off the mark and soft at the end. */
  function follow(seconds: number, jump: boolean): boolean {
    let busy = false;
    const ends = answer.ends ?? at;
    const goals = { back: answer.back ?? 0, late: answer.late, dry: answer.dry ?? at.dry, notice: ends.notice, slowing: ends.slowing, spare: ends.spare, apart: answer.ends ? 1 : 0 };
    for (const key of Object.keys(goals) as (keyof typeof goals)[]) {
      const goal = goals[key];
      if (at[key] === goal) continue;
      busy = true;
      if (jump || (Math.abs(at[key] - goal) < 0.02 && Math.abs(going[key]) < 0.5)) [at[key], going[key]] = [goal, 0];
      else {
        const pull = 2 / FOLLOW;
        const fade = Math.exp(-pull * seconds);
        const off = at[key] - goal;
        const push = (going[key] + pull * off) * seconds;
        [at[key], going[key]] = [Math.max(0, goal + (off + push) * fade), (going[key] - pull * push) * fade];
      }
    }
    const wanted = hills.real * hills.left;
    if (hills.now !== wanted) {
      busy = true;
      hills.now = jump || Math.abs(hills.now - wanted) < 0.004 ? wanted : hills.now + (wanted - hills.now) * (1 - Math.exp(-seconds * 7));
    }
    return busy;
  }

  /** Between lying in the map and standing on the board. */
  function pose(part: number): void {
    const ease = (a: number, b: number) => {
      const t = Math.min(1, Math.max(0, (part - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    land.scale.y = Math.max(0.015, ease(0.05, 0.62));
    const out = ease(0.3, 0.85);
    board.object.scale.setScalar(0.7 + 0.3 * out);
    board.object.position.y = -(1 - out) * 10;
    board.object.visible = part > 0.2;
    studio.setShade(ease(0.4, 1));
    if (trip && home) frame = part >= 1 ? home : blend(trip.from, home, ease(0.04, 1));
    for (const tell of risers) tell(part);
  }

  /** From high above, small, with the curve right where the map had it. */
  function above(from?: { x: number; y: number }): Frame {
    const base = home!;
    if (!from || still.matches) return { ...base, away: base.away * 1.35, tilt: Math.min(1.2, base.tilt + 0.25) };
    return { ...base, x: view.x, y: view.y, tilt: 1.45, turn: base.turn * 0.5, away: base.away * 5, sharp: 400, left: from.x / width, top: from.y / height };
  }

  function step(seconds: number): boolean {
    let busy = false;
    if (trip) {
      risen = trip.to ? Math.min(1, risen + seconds / (still.matches ? 0.3 : RISE)) : Math.max(0, risen - seconds / (still.matches ? 0.2 : SINK));
      pose(risen);
      busy = moved = true;
      if (risen === trip.to) {
        const { done } = trip;
        trip = null;
        done();
      }
    }
    if (aside && home) {
      aside.part = Math.min(1, aside.part + seconds / ASIDE);
      frame = aside.part === 1 ? home : blend(aside.from, home, 1 - (1 - aside.part) ** 3);
      if (aside.part === 1) aside = null;
      busy = true;
    }
    const jump = still.matches;
    if (season.step(jump ? 9 : seconds)) {
      studio.light(season);
      busy = moved = true;
    }
    if (follow(seconds, jump)) busy = moved = true;
    if (moved) arrange();
    for (const part of [parts.houses, parts.trees]) {
      if (!part.step(jump ? 9 : seconds)) continue;
      busy = moved = true;
      part.place(view, season);
    }
    const ready = risen > 0.8 && trip?.to !== 0;
    sign.show(answer.back !== null && ready);
    dryMark.show(answer.back !== null && answer.dry !== null && ready && (at.back - at.dry) * view.zoom > APART[block.shape] && at.dry > 3 && !(answer.before && at.dry * view.zoom < APART[block.shape]));
    turnMark.show(answer.before && ready && at.back * view.zoom > APART[block.shape]);
    for (const one of [sign, dryMark, turnMark]) {
      if (!one.step(jump ? 1 : seconds)) continue;
      busy = moved = true;
      plant();
    }
    if (board.step(seconds, jump)) busy = moved = true;
    if (cut && demo.step(seconds, block, cut, view)) busy = moved = true;
    return busy || demo.running;
  }

  function draw(look: Frame): void {
    aim(camera, look, width, height);
    lens.focus = look.away;
    lens.range = look.sharp;
    field.update(gl);
    if (moved) gl.shadowMap.needsUpdate = true;
    moved = false;
    lens.draw(studio.scene, camera);
  }

  function tick(now: number): void {
    const seconds = Math.min(0.05, (now - last) / 1000);
    if (now - last < 200) sharpness.measure(now - last);
    last = now;
    const busy = step(seconds);
    if (sharpness.settle(!busy)) fitCanvas();
    if ((stale || busy) && frame) {
      stale = false;
      draw(frame);
      sharpness.drawn();
      for (const watch of watchers) watch();
    }
    running = (busy || stale) && !asleep && !document.hidden ? requestAnimationFrame(tick) : 0;
  }

  /**
   * Nothing is kept for a board nobody sees: the big pictures leave the graphics chip. Letting go of them all at once
   * holds up whatever is moving now, so they go one at a time, once the flight back to the map is over. The canvas keeps
   * its size: changing that costs two pictures of its own and gives little back.
   */
  let letting = 0;
  function sleep(): void {
    asleep = true;
    cancelAnimationFrame(running);
    running = 0;
    const parts = lens.shrink();
    const next = () => {
      parts.shift()?.();
      letting = parts.length ? window.setTimeout(next, LET_GO.apart) : 0;
    };
    letting = window.setTimeout(next, LET_GO.after);
  }
  function waken(): void {
    if (!asleep) return;
    asleep = false;
    clearTimeout(letting);
    fitCanvas();
  }

  function travel(to: 0 | 1, from: Frame): Promise<void> {
    aside = null;
    trip?.done();
    demo.stop();
    return new Promise((done) => {
      trip = { to, from, done };
      model.wake();
    });
  }
  let origin: { x: number; y: number } | undefined;

  /** The houses and trees being worked out, a few at a time, so a new curve never holds up a picture. */
  let planting: Promise<unknown> = Promise.resolve();
  let sowing = 0;
  function settleAround(fresh = false): void {
    if (!cut) return;
    // A new curve shows bare land until its own trees are in, never the last one's.
    if (fresh) for (const part of [parts.houses, parts.trees]) part.clear();
    const [mine, on, shape] = [++sowing, cut, block];
    function* plant(): Work {
      const { streets, buildings, woods, town } = tidy(on, around);
      yield;
      yield* parts.houses.build(shape, on, buildings, streets);
      const onStreet = streetsNear(streets);
      yield* parts.trees.plant(shape, on, woods, climate, (x, y) => parts.houses.covers(x, y) || onStreet(x, y));
      // People build where it's flat, and level what isn't.
      hills.left = 1 - 0.7 * town;
      field.setStreets(streets);
      moved = true;
      model.wake();
    }
    planting = inPieces(plant(), () => mine === sowing && !gone);
  }

  const ray = new Raycaster();
  const point = new Vector3();
  const pointer = new Vector2();

  const model: Model = {
    board,
    paper: studio.paper,
    get rising() {
      return !!trip;
    },
    setRoad(road, known, shape, leftHand, next) {
      block = BLOCKS[shape];
      cut = cutOut(road, shape, leftHand, known);
      around = next;
      hills.real = GENTLE;
      ground.setBlock(block);
      board.setBlock(block);
      field.setBlock(block, cut);
      sign.size = dryMark.size = turnMark.size = SIGN[shape];
      turnMark.say(road.curve.left);
      season.fit(block, cut.left);
      studio.fit(board.width, board.depth, board.middle, board.table, 16);
      demo.stop();
      settleAround(true);
      settle();
      park();
      model.wake();
    },
    setAround(next) {
      around = next;
      settleAround();
      model.wake();
    },
    setClimate(next, middle) {
      climate = next;
      surface.setMiddle(middle);
      surface.setDry(next.dry);
      model.wake();
    },
    setHills(share) {
      hills.real = share;
      model.wake();
    },
    setSurface(id, jump) {
      season.set(id, jump);
      studio.light(season);
      moved = true;
      demo.stop();
      model.wake();
    },
    setAnswer(next, jump) {
      answer = next;
      if (cut && next.back !== null) sign.say(next.speed, next.unit, next.left);
      if (jump) follow(0, true);
      // It wasn't standing anywhere, so it doesn't have to walk from there.
      if (!dryMark.up && next.dry !== null) at.dry = next.dry;
      if (!at.apart && next.ends) Object.assign(at, next.ends);
      moved = true;
      demo.stop();
      model.wake();
    },
    setScale(scale) {
      board.setScale(scale);
      model.wake();
    },
    setSpeed(value) {
      board.setSpeed(value);
      moved = true;
      model.wake();
    },
    setStop(stop) {
      board.setStop(stop);
      model.wake();
    },
    async setCar({ shape, spec }) {
      await Promise.all([parked, small].map((car) => car.setBuild({ shape, spec })));
      if (gone) return;
      polish(parked);
      polish(small);
    },
    demo(drive) {
      if (still.matches || trip || risen < 1) return;
      demo.run(drive);
      model.wake();
    },
    setFree(next, clear, glide) {
      [free, words] = [next, clear];
      settle(glide);
      model.wake();
    },
    rise(from) {
      origin = from;
      waken();
      settle();
      return travel(1, above(from));
    },
    async sink() {
      if (!home) return;
      await travel(0, above(origin));
      if (risen === 0) sleep();
    },
    toPage(x, y, h) {
      point.set(x, h, -y).project(camera);
      return { x: (point.x * 0.5 + 0.5) * width, y: (0.5 - point.y * 0.5) * height };
    },
    under(px, py, h) {
      ray.setFromCamera(pointer.set((px / width) * 2 - 1, 1 - (py / height) * 2), camera);
      const { origin: eye, direction } = ray.ray;
      if (direction.y > -0.02) return null;
      const t = (h - eye.y) / direction.y;
      return { x: eye.x + direction.x * t, y: -(eye.z + direction.z * t) };
    },
    onRise: (run) => void risers.push(run),
    onDrawn: (run) => void watchers.push(run),
    wake() {
      stale = true;
      if (running || asleep || gone || document.hidden) return;
      last = performance.now();
      running = requestAnimationFrame(tick);
    },
    async warm() {
      await planting;
      if (!cut || !home) return;
      const hidden = [sign.object, dryMark.object, turnMark.object, small.object, board.object].filter((one) => !one.visible);
      for (const one of hidden) one.visible = true;
      const wasAsleep = asleep;
      waken();
      settle();
      arrange();
      aim(camera, home, width, height);
      await field.warm(gl);
      await lens.warm(studio.scene, camera);
      // That picture is a big one for the chip, so not under a finger that's moving the map.
      await handsOff();
      if (gone) return;
      // One real picture sends every shape and picture to the chip. The canvas isn't showing yet.
      if (wasAsleep && risen === 0) {
        moved = true;
        draw(home);
        gl.clear();
        // Nobody sees it yet, so it draws nothing more until it rises.
        if (!trip) asleep = true;
      }
      for (const one of hidden) one.visible = false;
    },
    resize() {
      if (asleep) return;
      fitCanvas();
      settle();
      model.wake();
    },
    dispose() {
      gone = true;
      clearTimeout(letting);
      cancelAnimationFrame(running);
      document.removeEventListener('visibilitychange', seen);
      for (const part of [...Object.values(parts), field, ground, sign, dryMark, turnMark, board, lens, studio, small, parked]) part.dispose();
      gl.dispose();
      gl.forceContextLoss();
    },
  };

  function park(): void {
    const { car: spot } = board;
    parked.object.scale.setScalar(board.sizes.car / 4.6);
    parked.setPose({ x: spot.x, y: -spot.z, psi: PARKED, height: spot.y });
    parked.setLights({ day: 1, tail: 0.4 });
    moved = true;
  }
  const seen = () => void (document.hidden || model.wake());
  document.addEventListener('visibilitychange', seen);
  studio.light(season);
  pose(0);
  return model;
}
