/** The whole picture: the night, the lines of light, the car, and the film they end up on. */
import {
  Color, DirectionalLight, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, PerspectiveCamera, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
  type DataTexture,
} from 'three';
import { createCar } from '../../../core/car';
import type { CarState, Drive, Road } from '../../../core/sim';
import { guessDetail } from '../../../core/world/detail';
import { MIRROR_LAYER } from '../../../core/world/mirror';
import { makeResolution, pictureTimer } from '../../../core/world/resolution';
import { ordinaryOf, type Exposure, type Grid } from '../exposure/types';
import { aim, type View } from './eye';
import { makeFilm } from './film';
import { makeGlints, type Glints } from './glints';
import { DRIVE_POINTS, driveTexture, exposureTexture, gridRows, lineTexture, makeLines, makeLineUniforms, writeYours, yourTexture } from './lines';
import { makeNight } from './night';
import { print, type Piece } from './press';
import { makeStrokes, type Strokes } from './strokes';

/** Everything that can be turned up or down. Change it, then ask for a picture. */
export interface Dials {
  lift: number;
  climb: number;
  shutter: number;
  ceiling: number;
  slice: number;
  sliced: number;
  fan: number;
  focus: number;
  /** Light of the lines that stay, the ones that don't, the car's own drive, and yours. */
  stay: number;
  lost: number;
  drive: number;
  yours: number;
  /** Extra light for the last line that stays. */
  thread: number;
  /** How strongly the lines of perfect hands take another colour. */
  band: number;
  /** The woods, the sky and the snow. */
  world: number;
  /** How much of the lines' light lands on the ground. */
  spill: number;
  flash: number;
  exposure: number;
}

/** An exposure with its textures, ready to be shown. */
export interface Slide {
  exposure: Exposure;
  lines: DataTexture;
  drive: DataTexture;
}

/** Where a spot in the world is on the page. `w` is 0 or less behind the camera. */
export type ToPage = (x: number, y: number, high: number, out: { x: number; y: number; w: number }) => void;

export interface Studio {
  readonly dials: Dials;
  readonly view: View;
  readonly canvas: HTMLCanvasElement;
  readonly low: boolean;
  readonly grid: Grid;
  width: number;
  height: number;
  /** Builds the land around a road. `house` puts a lit house by it. */
  place(road: Road, house: boolean): Promise<boolean>;
  /** Lays a plain strip of road that shows while the land is dimmed, or takes it away. */
  bend(road: Road | null): void;
  slide(exposure: Exposure): Slide;
  drop(slide: Slide): void;
  /** Freezes a mix of two photographs as one, so it can melt into a third. */
  blend(from: Slide, to: Slide, mix: number): Slide;
  /** Shows two photographs at once, `mix` of the way from the first to the second. */
  show(from: Slide, to: Slide, mix: number): void;
  /** Your own drive, which took over at a moment. Null takes it out of the picture. */
  showYours(drive: Drive | null, began?: number): void;
  readonly glints: Glints;
  readonly strokes: Strokes;
  setGrip(grip: number): void;
  /** Puts the car somewhere, `climbed` seconds up the sculpture. `beam` is the light its headlights throw ahead. */
  park(state: CarState, climbed: number, lamps: { brake: number; head: number; beam: number }): void;
  redraw(): void;
  /** Draws what's on show at any size, piece by piece. Gives back where spots in the world ended up on the paper. */
  print(width: number, height: number, piece: Piece): Promise<ToPage>;
  /** Runs before each picture. Return true to keep them coming. */
  onFrame(run: (dt: number) => boolean | void): void;
  /** Runs after each picture, for labels. */
  onDrawn(run: () => void): void;
  toPage: ToPage;
}

/** Pixels drawn at most, however big and sharp the screen. */
const MOST_PIXELS = 4.2e6;
/** How far past the two ends of a drive its lines light the ground, in metres, and how finely. */
const SPILL_PAST = 95, SPILL_POINTS = 512;

function finder(camera: PerspectiveCamera, size: { width: number; height: number }): ToPage {
  const spot = new Vector3();
  return (x, y, high, out) => {
    spot.set(x, high, -y).applyMatrix4(camera.matrixWorldInverse);
    out.w = -spot.z;
    spot.applyMatrix4(camera.projectionMatrix);
    out.x = (spot.x * 0.5 + 0.5) * size.width;
    out.y = (0.5 - spot.y * 0.5) * size.height;
  };
}

export function openStudio(canvas: HTMLCanvasElement, grid: Grid): Studio {
  const renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  renderer.setClearColor(new Color(0), 1);
  const low = guessDetail(renderer) === 'low';
  const gl = renderer.getContext() as WebGL2RenderingContext;
  // Type is drawn by the browser and lines of light are soft, so past this many pixels nobody sees the difference.
  const sharpest = Math.sqrt(MOST_PIXELS / Math.max(1, innerWidth * innerHeight));
  const resolution = makeResolution(Math.min(devicePixelRatio || 1, low ? 1.5 : 2, sharpest), 0.8, pictureTimer(gl));
  const night = makeNight(renderer, low), film = makeFilm(renderer), camera = new PerspectiveCamera(40, 1, 0.3, 3000);
  camera.layers.enable(MIRROR_LAYER);

  const picture = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: resolution.scale > 1.4 ? 2 : 4, minFilter: LinearFilter, magFilter: LinearFilter });
  const spill = new WebGLRenderTarget(SPILL_POINTS, SPILL_POINTS, { type: HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const shared = makeLineUniforms();
  shared.uPeople.value = ordinaryOf(grid.tries);
  const tries = makeLines(shared, { points: grid.points, rows: gridRows(grid), tries: grid.tries, spillEvery: 3 });
  const lamps = makeLines(shared, { points: DRIVE_POINTS, rows: 4 }), yours = makeLines(shared, { points: DRIVE_POINTS, rows: 2, yours: true });
  const glints = makeGlints(), strokes = makeStrokes();
  const overhead = new Scene();
  for (const { mesh, spill: under } of [tries, lamps, yours]) {
    overhead.add(under);
    night.scene.add(mesh);
    mesh.layers.enable(MIRROR_LAYER);
  }
  night.scene.add(glints.object, strokes.object);
  strokes.object.layers.enable(MIRROR_LAYER);

  const flash = new DirectionalLight(0xdcebff, 0);
  night.scene.add(flash, flash.target);
  const car = createCar({ paint: '#b9c3cc', contactShadow: false, changed: () => studio.redraw() });
  night.carriage.object.add(car.object);

  const dials: Dials = {
    lift: 0, climb: 7, shutter: 0, ceiling: 10, slice: 0, sliced: 0, fan: 0, focus: 0, stay: 1, lost: 1, drive: 1, yours: 0, thread: 0, band: 0, world: 1, spill: 0.02, flash: 0, exposure: 1,
  };
  const view: View = { at: new Vector3(), turn: 0, tilt: 0.3, far: 60, wide: 40, aside: 0, above: 0 };
  const size = new Vector2(), spot = new Vector3(), carAt = new Vector3(), road = new Vector3();
  const runs: ((dt: number) => boolean | void)[] = [], watchers: (() => void)[] = [];
  const born = performance.now();
  const own = yourTexture();
  let drove = false, rehearsed = false;
  yours.show(own, own);
  let frame = 0, last = 0, going = false, printing = false, building: Generator | null = null, ready = false;

  function resize(): void {
    studio.width = canvas.clientWidth;
    studio.height = canvas.clientHeight;
    if (!studio.width || !studio.height) return;
    renderer.setPixelRatio(resolution.scale);
    renderer.setSize(studio.width, studio.height, false);
    renderer.getDrawingBufferSize(size);
    picture.setSize(size.x, size.y);
    night.measure();
  }

  /**
   * Draws everything there is once, too faint to see. A graphics chip only finishes preparing for a thing when it's
   * first drawn, and that shouldn't happen in the middle of a drive.
   */
  function rehearse(): void {
    rehearsed = true;
    const before = { ...dials }, dot = { x: 0, y: 0, high: 0 };
    Object.assign(dials, { stay: 0.002, lost: 0.002, drive: 0.002, yours: 0.002, world: 0, flash: 0.001 });
    drove = true;
    strokes.add(dot, { ...dot, x: 1 }, [1, 1, 1], 0.002);
    glints.set(0, 0, 0, 0, [1, 1, 1], 0.002, 1);
    draw();
    drove = false;
    strokes.clear();
    glints.set(0, 0, 0, 0, [1, 1, 1], 0, 0);
    Object.assign(dials, before);
  }

  /** Hands the dials to the shaders, for a picture of some size with this many pixels per CSS pixel. */
  function settle(pixels: Vector2, ratio: number): void {
    const u = shared;
    u.uLift.value = dials.lift;
    u.uClimb.value = dials.climb;
    u.uShutter.value = dials.shutter;
    u.uCeiling.value = dials.ceiling;
    u.uSlice.value = dials.slice;
    u.uSliced.value = dials.sliced;
    u.uFan.value = dials.fan;
    u.uFocus.value = dials.focus;
    u.uLight.value = [dials.stay, dials.lost, dials.drive, dials.yours];
    u.uThread.value = dials.thread;
    u.uThrow.value = dials.spill;
    u.uBand.value = dials.band;
    tries.mesh.visible = dials.stay + dials.lost > 0.001;
    yours.mesh.visible = yours.spill.visible = dials.yours > 0.001 && drove;
    u.uScreen.value.copy(pixels);
    u.uRatio.value = ratio;
    glints.measure(ratio);
    strokes.measure(pixels, ratio);
    night.fade(dials.world);
    film.exposure = dials.exposure;
    flash.intensity = dials.flash * 2.6;
    flash.position.copy(camera.position).add(spot.set(0, 4, 0));
    flash.target.position.copy(carAt);
    night.flash.set(carAt.x, carAt.y, carAt.z, dials.flash * 0.5);
  }

  function draw(): void {
    if (!studio.width || !ready || printing) return;
    aim(camera, view, studio.width, studio.height);
    settle(size, resolution.scale);
    paint(picture);
    film.glow(picture.texture, size.x, size.y);
    film.develop(picture.texture, null, size);
    resolution.drawn();
    for (const run of watchers) run();
  }

  /** Lights the ground, then draws the night and everything in it as plain amounts of light. */
  function paint(to: WebGLRenderTarget): void {
    night.carriage.object.traverse((o) => o.layers.enable(MIRROR_LAYER));
    renderer.setRenderTarget(spill);
    renderer.clear();
    renderer.render(overhead, camera);
    renderer.setRenderTarget(null);
    night.spill.map.value = spill.texture;
    night.reflect(camera, road);
    renderer.setRenderTarget(to);
    renderer.clear();
    renderer.render(night.scene, camera);
  }

  function tick(now: number): void {
    frame = 0;
    const gap = now - last;
    last = now;
    const dt = going ? Math.min(gap / 1000, 0.05) : 1 / 60;
    // The first seconds are busy with starting up, so they say nothing about how fast this machine draws.
    if (going && now - born > 4000) resolution.measure(gap);
    going = false;
    for (const run of runs) if (run(dt)) going = true;
    if (resolution.settle(!going)) resize();
    draw();
    if (going) ask();
  }
  const ask = (): void => {
    if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', () => {
    going = false;
    ask();
  });
  new ResizeObserver(() => {
    resize();
    draw();
    ask();
  }).observe(canvas);

  /** Gets every shader ready in the background, for the targets they'll draw to, so the first picture doesn't stall. */
  async function warmUp(): Promise<void> {
    if (!studio.width) resize();
    renderer.setRenderTarget(picture);
    const main = renderer.compileAsync(night.scene, camera);
    renderer.setRenderTarget(spill);
    const ground = renderer.compileAsync(overhead, camera);
    renderer.setRenderTarget(null);
    await Promise.all([main, ground, car.ready]);
  }

  /** Lays the spill map over the drive, from where it starts to past the curve. */
  function lightUp(a: Exposure, b: Exposure, mix: number): void {
    const [p, q] = [a, b].map(({ road: { x, y, ds, curve }, from }) => {
      const i = Math.round(from / ds), j = Math.round((curve.start + 25) / ds);
      return { x: (x[i] + x[j]) / 2, y: (y[i] + y[j]) / 2, reach: Math.hypot(x[i] - x[j], y[i] - y[j]) / 2 + SPILL_PAST };
    });
    const between = (one: number, other: number): number => one + (other - one) * mix;
    const reach = between(p.reach, q.reach);
    shared.uSpillAt.value.set(between(p.x, q.x) - reach, -between(p.y, q.y) - reach, 2 * reach, 2 * reach);
    night.spill.at.copy(shared.uSpillAt.value);
  }

  const studio: Studio = {
    dials, view, canvas, low, grid, glints, strokes, width: 0, height: 0,

    async place(next, house) {
      const mine = (building = night.build(next, house));
      do await new Promise((done) => setTimeout(done));
      while (building === mine && !mine.next().done);
      if (building !== mine) return false;
      if (!ready) await warmUp();
      ready = true;
      return true;
    },
    slide: (exposure) => ({ exposure, lines: exposureTexture(exposure), drive: driveTexture(exposure.drive, exposure.road) }),
    drop(slide) {
      slide.lines.dispose();
      slide.drive.dispose();
    },
    blend(from, to, mix) {
      const between = (a: DataTexture, b: DataTexture): DataTexture => {
        const x = a.image.data as Float32Array, y = b.image.data as Float32Array;
        return lineTexture(x.map((v, i) => v + (y[i] - v) * mix), a.image.width - 1);
      };
      const { exposure } = mix < 0.5 ? from : to;
      return { exposure, lines: between(from.lines, to.lines), drive: between(from.drive, to.drive) };
    },
    show(from, to, mix) {
      tries.show(from.lines, to.lines);
      lamps.show(from.drive, to.drive);
      shared.uEdge.value = (mix < 0.5 ? from : to).exposure.timing.edge;
      shared.uMix.value = mix;
      lightUp(from.exposure, to.exposure, mix);
      if (!rehearsed && ready) rehearse();
      ask();
    },
    showYours(drive, began = 0) {
      drove = drive !== null;
      if (drive) writeYours(own, drive, began);
      ask();
    },
    setGrip(grip) {
      night.setGrip(grip);
      ask();
    },
    park(state, climbed, { brake, head, beam }) {
      if (!ready) return;
      car.setPose(state);
      // Up on the sculpture it's far away, so there it's a bigger model of itself.
      car.object.scale.setScalar(1 + 1.3 * dials.lift);
      car.setLights({ tail: 1, brake, head });
      night.carriage.sit(state, night.ground);
      const high = climbed * dials.climb * dials.lift;
      night.carriage.object.matrix.elements[13] += high;
      night.carLight(state.x, state.y, state.psi, Math.max(0, 1 - 3 * dials.lift), { head: beam, brake });
      carAt.set(state.x, night.carriage.height + high + 0.6, -state.y);
      road.set(state.x, 0, -state.y);
      ask();
    },
    redraw: ask,
    bend: night.plainRoad.lay,
    async print(width, height, piece) {
      printing = true;
      try {
        const framed = await print({ renderer, camera, film, view, width: studio.width, height: studio.height, settle, paint }, width, height, piece), eye = camera.clone();
        aim(eye, framed, width, height);
        return finder(eye, { width, height });
      } finally {
        printing = false;
        ask();
      }
    },
    onFrame: (run) => void runs.push(run),
    onDrawn: (run) => void watchers.push(run),
    toPage: (x, y, high, out) => find(x, y, high, out),
  };
  const find = finder(camera, studio);
  return studio;
}
