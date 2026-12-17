import {
  ACESFilmicToneMapping, Color, DirectionalLight, Mesh, MeshBasicMaterial, OrthographicCamera, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
  type BufferGeometry, type DataTexture, type InstancedBufferGeometry, type Material, type Object3D,
} from 'three';
import type { Measures } from '../car/types';
import { surface as surfaceOf, type SurfaceId } from '../sim/surfaces';
import type { Drive, Road } from '../sim/types';
import { makeView, type View } from './camera';
import { makeCarriage } from './carriage';
import { makeCarSize } from './carSize';
import { guessDetail, type Detail } from './detail';
import { makeBeams } from './effects/beams';
import { makeFlakes } from './effects/flakes';
import { makeRain } from './effects/rain';
import { makeTrace, replay, type Moving } from './effects/trace';
import { makeTrails, type FuturesOptions } from './effects/trails';
import { groundInSteps, type Ground, type Town } from './ground/heights';
import type { Land } from './ground/land';
import { groundMaterial } from './ground/material';
import { edgeAt, headingAt, makePath, pointAt, roadHeight, type Spot } from './ground/path';
import { freeWidth, makeRibbon, NOWHERE, stripMap } from './ground/ribbon';
import { makeTerrain } from './ground/terrain';
import { days, Light, type Look } from './looks';
import { makeMirror, MIRROR_LAYER } from './mirror';
import { handsBusy } from '../pace';
import { compileInPieces, piecesOf, primeShaders } from '../shaders';
import { breath, finish, inPieces, type Work } from './pieces';
import { Cover, placeFor } from './place';
import { makeForest } from './plants/forest';
import { makeGrass } from './plants/grass';
import { makeWardrobe, roadsideInSteps, type Roadside, type RoadsideOptions } from './props/roadside';
import { mix, smoothstep } from './random';
import { makeResolution, pictureTimer } from './resolution';
import { makeShade } from './shade';
import { makeShadows } from './shadows';
import { makeSign, type Sign, type SignFace } from './sign';
import { makeSky } from './sky';
import { makeSurroundings } from './surroundings';
import { blank, makeNoise } from './textures';

export interface StageOptions {
  /** 'auto' guesses from the graphics chip. */
  detail?: Detail | 'auto';
  /** Highest pixels per CSS pixel. 1.6 unless you say: with smoothed edges, more costs a lot and hardly shows. */
  sharpest?: number;
  /** For people who asked for less motion: snow and rain hang still and nothing moves by itself. */
  calm?: boolean;
  /** Seconds without anyone touching anything before falling snow or rain comes to rest, to save battery. 20 unless you say. */
  restAfter?: number;
  /**
   * True while it's getting ready behind the page and nobody is waiting for it. Then it neither draws nor builds while
   * someone is dragging, scrolling or typing, so the page they're using stays smooth.
   */
  behind?: () => boolean;
}

export interface Scenery extends RoadsideOptions {
  /**
   * The same road again, longer, swapped in under a car that's driving on it: the camera, the light and the tracks stay as
   * they are. Points along it must lie where they did on the shorter one.
   */
  keepView: boolean;
  /** 0 is open fields, 1 is the usual woods. */
  trees: number;
  /** Change it for a different arrangement of the same road. */
  seed: number;
  /** People drive on the left here: the other lane is on your right. The road's points stay the middle of your own lane. */
  leftHand: boolean;
  /** What runs down the middle: two yellow lines, or one of white dashes. White where people drive on the left, unless you say. */
  middle: 'yellow' | 'white';
  /** How high the land rises: 0 is flat to the horizon, 1 is hill country with mountains far off. */
  hills: number;
  /** 0 is only leafy trees, 1 only conifers. Half is the usual mix. */
  pines: number;
  /** 0 is green country, 1 is desert: dusty ground, scrub, and hardly a tree. */
  dry: number;
  /** Where there really are woods, from 0 to 1, for a spot in the simulation's metres. Thick right up to the road there, and open everywhere else. */
  woods?: (x: number, y: number) => number;
  /**
   * The shape of the real land: its height in metres for a spot in the simulation's metres, with the same zero as `road.z`,
   * or null where it isn't known. It decides instead of `hills`, up to about 900 m from the road. The road itself always keeps
   * its own heights, and beside it lies a nearly level strip of 12 m.
   */
  land?: Land;
  /** 1 is a town: mown lawns, a kerb and a pavement, street trees, no marker posts. One number for the whole road, or 0 to 1 for a spot. */
  town: Town;
}

/** Brightness of the car's lamps, 0 to 1. */
export interface Lamps { head?: number; tail?: number; brake?: number }

export interface SignSpot {
  /** Distance along the road, the same `s` the simulation uses. */
  s: number;
  /** The side of the road you drive on, unless you say. */
  side?: 'left' | 'right';
  /** Metres from the edge of the road. */
  out?: number;
  face: SignFace;
}

export interface PlacedSign extends Sign {
  /** Move it along the road. */
  moveTo(s: number): void;
}

export interface Stage {
  readonly scene: Scene;
  readonly view: View;
  readonly renderer: WebGLRenderer;
  readonly detail: Detail;

  setRoad(road: Road, scenery?: Partial<Scenery>): void;
  /**
   * The same, but a piece at a time, so the page keeps moving meanwhile. The old road stays until the new
   * one is ready. False if another road was asked for in the meantime.
   */
  loadRoad(road: Road, scenery?: Partial<Scenery>): Promise<boolean>;
  /** What a winter road looks like, as grip: ice, packed snow, half cleared or dry. No effect on the look of the other three roads. */
  setGrip(grip: number, seconds?: number): void;
  setLook(look: Look, seconds?: number): void;
  /**
   * Turns the whole place into one of the five roads: what lies on it, what grows beside it, the sky and the weather.
   * 0 seconds is at once. Calling it again halfway goes on from there. For another sky, call `setLook` after it.
   */
  setSurface(surface: SurfaceId, seconds?: number): void;
  /** Nothing may grow where this is true, for a side street or a building. Forgotten with the next road. */
  keepClear(covers: (x: number, y: number) => boolean): void;
  /**
   * Builds the shaders of whatever was added to the scene since, without holding up the page, and resolves once they're
   * all made. Call it before the first picture with them in it, or that picture waits for each one in turn.
   */
  compileNew(): Promise<void>;

  /**
   * Put the car model on the stage. It places itself on flat ground; the stage fits it to the hills and snow.
   * `measures` are the car's own (`car.measures`), for its shade, lamps, tracks and spray. Without them it's the usual SUV.
   */
  addCar(object: Object3D, measures?: Measures): void;
  /** The car on the stage has another size now. Call it when `car.setBuild` is done. */
  measureCar(measures: Measures): void;
  /** Where the car is: moves its shadow, its light, what the ice shows, and what the camera follows. */
  setCar(state: Moving & { brake?: number }, lamps?: Lamps): void;

  /** Tracks and spray for a whole recorded drive. Then `setTime` shows any moment of it. */
  setDrive(drive: Drive | null): void;
  /** The same for a drive that is happening now, one moment at a time. */
  addMoment(state: Moving): void;
  /** Forget tracks and spray made after this moment. */
  cutAfter(t: number): void;
  /** The moment being shown. Snow in the air moves with it, backwards too. */
  setTime(t: number): void;
  /** Hold the air still, so flakes and spray hang where they are. */
  freeze(frozen: boolean): void;

  setFutures(drives: Drive[], options?: FuturesOptions): void;
  /** Fade the trails, 0 to 1. */
  fadeFutures(strength: number): void;
  /** Which drive's trail is under the pointer, by its place in the list, or -1. */
  futureAt(clientX: number, clientY: number, within?: number): number;

  addSign(spot: SignSpot): PlacedSign;

  /** Height of the ground. Give the distance along the road as `near` if you know it. */
  heightAt(x: number, y: number, near?: number): number;
  /** Where a simulation point is on the page in the last picture, in CSS pixels from the canvas corner. `w` is 0 or less behind the camera. */
  toPage(x: number, y: number, height: number, out: { x: number; y: number; w: number }): void;
  /** The road position under the pointer, or null when it points at the sky. */
  roadAt(clientX: number, clientY: number): { s: number; n: number; x: number; y: number } | null;

  /** Runs before every picture. Return true to keep the pictures coming. Returns a function that stops it. */
  onFrame(run: (dt: number) => boolean | void): () => void;
  /** Runs after every picture, when the camera has moved. The place to put HTML labels with `toPage`. Returns a function that stops it. */
  onDrawn(run: () => void): () => void;
  /** Ask for one more picture after changing something in the scene yourself. */
  redraw(): void;
  stats(): { calls: number; triangles: number; scale: number; detail: Detail };
  dispose(): void;
}

/** Metres ahead of and behind the car over which the camera reads the slope. */
const SLOPE = 3;

export function createStage(canvas: HTMLCanvasElement, look: Look, options: StageOptions = {}): Stage {
  return finish(makeStage(canvas, look, options));
}

/** The same, a piece at a time, for when somebody is looking at something else that moves meanwhile. */
export function* makeStage(canvas: HTMLCanvasElement, look: Look, options: StageOptions = {}): Work<Stage> {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // Asking about mistakes makes the page wait for the graphics chip, and the built site has none to find.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.info.autoReset = false;
  const detail = !options.detail || options.detail === 'auto' ? guessDetail(renderer) : options.detail;
  const low = detail === 'low';
  const calm = options.calm ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const unseen = options.behind ?? (() => false);
  const resolution = makeResolution(Math.min(devicePixelRatio || 1, options.sharpest ?? (low ? 1.25 : 1.6)), low ? 0.6 : 0.8, pictureTimer(renderer.getContext() as WebGL2RenderingContext));
  yield;

  const noise = makeNoise(renderer);
  const empty = blank();
  const size = makeCarSize();
  const shade = makeShade(noise, empty, low, size);
  const u = shade.uniforms;
  const scene = new Scene();
  const sky = makeSky(shade);
  yield;
  const shadows = makeShadows(shade, scene, low ? 1024 : 2048);
  const forest = makeForest(renderer, shade, shadows, low);
  yield;
  const mirror = low ? null : makeMirror();
  const surroundings = makeSurroundings(renderer, shade);
  const carriage = makeCarriage(size);
  const sun = new DirectionalLight();
  const wear = makeWardrobe(shade);
  // One set for every road, so the next road doesn't have to build its shaders again.
  const earth = groundMaterial(shade, mirror?.texture ?? empty), surface = earth.all;
  yield;

  let ground: Ground | null = null;
  let roadside: Roadside | null = null;
  let strip: DataTexture | null = null;
  const land: Mesh[] = [];
  let building: Work | null = null;
  const signs = new Map<PlacedSign, SignSpot>();

  const trace = makeTrace(shade, () => ground, () => becoming, () => gripTo, size);
  const trails = makeTrails(shade);
  const flakes = makeFlakes(shade, low ? 3200 : 14000);
  yield;
  const rain = makeRain(shade, low ? 1400 : 5200);
  yield;
  const grass = makeGrass(shade, low ? 7500 : 25000);
  const beams = makeBeams(shade, low ? 4 : 5);
  // Nothing may wait from here on: what follows starts listening to the page.
  yield;

  const view = makeView(42, () => (ground ? { ground: (x, z) => ground!.at(x, -z), clear: (p) => forest.clear(p) } : null), () => wake());
  const { camera } = view;

  scene.add(sky, forest.object, forest.reflected, carriage.object, sun, sun.target, trace.tracks, trace.spray, trails.mesh, flakes.mesh, rain.object, grass.mesh, beams.mesh);
  const inMirror = (o: Object3D) => o.traverse((c) => c.layers.enable(MIRROR_LAYER));
  [sky, sun].forEach(inMirror);
  forest.reflected.traverse((o) => o.layers.set(MIRROR_LAYER));

  // ---- things that change over time ----
  const from = new Light().set(look, 0), to = new Light().set(look, 0), light = new Light().set(look, 0);
  let wanted = look, blend = 1, blendTime = 1, heading = 0, sinceGlow = 0;
  let gripFrom = 0.12, gripTo = 0.12, gripBlend = 1, gripTime = 1;
  // What lies on the ground, on its way from one road to another.
  const was = new Cover().set(placeFor('ice')), becoming = new Cover().copy(was), cover = new Cover().copy(was);
  let lying: SurfaceId = 'ice', dryness = 0;
  let turnBlend = 1, turnTime = 1, played: Drive | null = null;
  /** What `setCar` was last told. */
  let parked: Parameters<Stage['setCar']> | null = null;
  let shown = 0, frozen = false, lastClock = 0;
  // Time that passes by itself, and how fast: 1 is normal, 0 is a world holding its breath.
  let air = 0, breeze = calm ? 0 : 1, untouched = 0;
  const lamps = { head: 1, tail: 1, brake: 0 };
  const wind = new Vector3(), eyeWas = new Vector3(), eyeSpeed = new Vector3();
  const listeners = new Set<(dt: number) => boolean | void>(), watchers = new Set<() => void>();
  const ray = new Raycaster(), pointer = new Vector2(), hit = new Vector3(), focus = new Vector3();
  const onRoad = new Vector3(), rise = { x: 0, z: 0 };
  let width = 0, height = 0, glowStale = true, cold = true;

  function applyLight() {
    shade.apply(light, cover);
    const { n } = light;
    renderer.toneMappingExposure = n.exposure;
    sun.color.copy(light.key);
    sun.intensity = Math.PI;
    sun.position.copy(light.keyDir).multiplyScalar(100).add(view.subject.at);
    sun.target.position.copy(view.subject.at);
    wind.set(Math.cos(heading + 2) * n.wind, -0.9 - n.snowfall * 0.6, -Math.sin(heading + 2) * n.wind);
    u.uDrift.value.set(wind.x * 1.6, wind.z * 1.6, n.drift);
    applyLamps();
  }

  function applyLamps() {
    u.uLamps.value.set(lamps.head * light.n.headlights, lamps.tail * (0.25 + 0.75 * light.n.headlights), lamps.brake * (0.4 + 0.6 * light.n.headlights));
  }

  /** Puts on a mix of the last road and the next: 0 to 1. */
  function wearCover(t: number) {
    cover.blend(was, becoming, t);
    applyLight();
    if (!ground) return;
    // Wheels, signs and the camera come down with the snow.
    const before = ground.deep;
    ground.deep = cover.winter;
    if (before !== ground.deep) signs.forEach((spot, sign) => stand(sign, spot));
  }

  /** Moves everything on by `dt`. 2 while something is going on, 1 when only snow or rain is in the air, 0 when all is still. */
  function advance(dt: number): 0 | 1 | 2 {
    let alive = false;
    for (const run of listeners) if (run(dt)) alive = true;

    if (gripBlend < 1) {
      gripBlend = Math.min(1, gripBlend + dt / gripTime);
      u.uGrip.value = mix(gripFrom, gripTo, smoothstep(0, 1, gripBlend));
      alive = true;
    }
    if (turnBlend < 1) {
      turnBlend = Math.min(1, turnBlend + dt / turnTime);
      wearCover(smoothstep(0, 1, turnBlend));
      alive = true;
    }
    if (blend < 1) {
      blend = Math.min(1, blend + dt / blendTime);
      light.blend(from, to, smoothstep(0, 1, blend));
      applyLight();
      if (++sinceGlow > 20 || blend === 1) glowStale = true;
      alive = true;
    }
    if (trails.update(dt)) alive = true;
    if (view.update(dt)) alive = true;

    if (dt > 0) {
      eyeSpeed.subVectors(camera.position, eyeWas).divideScalar(dt);
      // A cut is not a movement.
      if (eyeSpeed.lengthSq() > 60 * 60) eyeSpeed.set(0, 0, 0);
    }
    eyeWas.copy(camera.position);
    const { snowfall, drift, rain: wet, glitter } = light.n;
    untouched = alive ? 0 : untouched + dt;
    const held = frozen || calm, goal = held || untouched > (options.restAfter ?? 20) ? 0 : 1;
    breeze += Math.max(-dt / (held ? 0.3 : 2.5), Math.min(dt / 0.6, goal - breeze));
    air += dt * breeze;
    const clock = air + shown, passed = clock - lastClock;
    const rate = dt > 0 ? Math.min(2, Math.abs(passed) / dt) : 0;
    lastClock = clock;
    u.uTime.value = clock;
    // Added up bit by bit, so a change of wind only counts from now on. It runs backwards with the clock.
    u.uBlown.value.addScaledVector(wind, passed);
    flakes.set(snowfall, glitter, wind, eyeSpeed, (calm ? 0 : 1 / 80) * Math.max(rate, Math.min(1, eyeSpeed.lengthSq())));
    rain.set(wet, wind, eyeSpeed, rowOf(camera.position));
    beams.set(light.n.fog * 3.2 + snowfall * 0.012 + wet * 0.012 + 0.008, camera);
    grass.update(camera, cover.winter);
    forest.update(camera.position, cover.winter);
    if (alive) return 2;
    return (breeze > 0 || goal > 0) && (snowfall > 0.005 || drift > 0.01 || wet > 0.005 || glitter > 0.01) ? 1 : 0;
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(resolution.scale);
    renderer.setSize(width, height, false);
    renderer.getDrawingBufferSize(u.uScreen.value);
    u.uRatio.value = resolution.scale;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  /** Does something while everything that only shows in some weather is there. */
  function unhidden(run: () => void) {
    const parts = [rain.object, grass.mesh, flakes.mesh, beams.mesh, trace.spray], before = parts.map((part) => part.visible);
    const shapes = [...rain.object.children, flakes.mesh, trace.spray].map((part) => (part as Mesh).geometry as InstancedBufferGeometry), counts = shapes.map((g) => g.instanceCount);
    for (const part of parts) part.visible = true;
    for (const g of shapes) g.instanceCount = 1;
    run();
    parts.forEach((part, i) => (part.visible = before[i]));
    shapes.forEach((g, i) => (g.instanceCount = counts[i]));
  }

  /**
   * Builds every shader before the first picture, one ground at a time, while the page goes on. Nothing is drawn until
   * then, because drawing would wait for each of them in turn.
   */
  async function compile() {
    const made: Promise<unknown>[] = [];
    // Only asks for them, so the browser can make many at a time. Only the ground has one for each kind of road.
    for (const material of earth.each) {
      for (const mesh of land) mesh.material = material;
      unhidden(() => made.push(...land.map((mesh) => renderer.compileAsync(mesh, camera, scene))));
      for (const mesh of land) mesh.material = surface;
      await breath();
      if (gone) return;
    }
    made.push(...askAll(), shadows.compile(renderer));
    await Promise.all(made);
    await breath();
    if (gone) return;
    scene.environment = surroundings.render();
    glowStale = false;
    // The chip itself only gets ready for a shader when it first draws with it. One pixel of each will do.
    for (const material of earth.each) {
      await breath();
      if (gone) return;
      for (const mesh of land) mesh.material = material;
      renderer.setScissor(0, 0, 1, 1);
      renderer.setScissorTest(true);
      unhidden(() => renderer.render(scene, camera));
      renderer.setScissorTest(false);
      for (const mesh of land) mesh.material = surface;
    }
    await breath();
    if (gone) return;
    mirror?.render(renderer, scene, camera, onRoad, rise, surface.uniforms.uMirrorMatrix.value);
    await breath();
    cold = false;
    wake();
  }

  /** The same for what came later: houses, hills and paint. Only the shaders that aren't there yet get made. */
  async function compileNew() {
    if (cold) return compile();
    await Promise.all([...askAll(), shadows.compile(renderer)]);
    await primeShaders(renderer);
  }

  /** Asks for the shaders of everything in the scene, for the window and for the ice's mirror, a few things at a time. */
  function askAll(): Promise<void>[] {
    const parts = piecesOf(scene), wanted = () => !gone;
    return (mirror ? [null, mirror.target] : [null]).map((target) => compileInPieces(renderer, parts, camera, scene, { target, around: unhidden, wanted }));
  }

  function draw() {
    if (!width || !height || cold) return;
    renderer.info.reset();
    if (glowStale) {
      scene.environment = surroundings.render();
      glowStale = false;
      sinceGlow = 0;
    }
    if (ground) {
      const high = camera.position.y - view.subject.at.y;
      camera.getWorldDirection(hit);
      // The patch of ground in the middle of the picture, or a little way ahead when looking level.
      const away = Math.min(hit.y < -0.02 ? high / -hit.y : Infinity, 60 + high);
      focus.copy(camera.position).addScaledVector(hit, away);
      focus.y = view.subject.at.y;
      shadows.update(renderer, focus, 110 + high * 1.3, light.keyDir, light.n.keySoft, blend < 1);
    }
    if (mirror && ground) {
      const icy = (1 - smoothstep(0.17, 0.27, u.uGrip.value)) * smoothstep(0, 0.3, cover.winter);
      const shiny = Math.max(icy, smoothstep(0, 0.3, cover.wet));
      surface.uniforms.uMirrorOn.value = shiny;
      if (shiny > 0) {
        // A model may still be loading its parts, so this is asked every time.
        inMirror(carriage.object);
        mirror.render(renderer, scene, camera, onRoad, rise, surface.uniforms.uMirrorMatrix.value);
      }
    }
    // Only for this moment: code outside that copies the ground's material should get the one that can do everything.
    for (const mesh of land) mesh.material = earth.now(cover);
    // Out of sight it only gets the chip ready, and one pixel does that as well as the whole window.
    const hidden = unseen();
    if (hidden) {
      renderer.setScissor(0, 0, 1, 1);
      renderer.setScissorTest(true);
    }
    renderer.render(scene, camera);
    if (hidden) renderer.setScissorTest(false);
    for (const mesh of land) mesh.material = surface;
    resolution.drawn();
    watchers.forEach((run) => run());
  }

  /** What the ice lies flat with: the road beside the car, whatever the car itself is climbing over. */
  function layMirror(s: number) {
    if (!ground) return;
    const { path } = ground, along = headingAt(path, s), climb = (roadHeight(path, s + 3) - roadHeight(path, s - 3)) / 6;
    onRoad.copy(view.subject.at).y = roadHeight(path, s);
    rise.x = climb * Math.cos(along);
    rise.z = -climb * Math.sin(along);
  }

  // ---- the loop: runs only while something moves and the page is visible ----
  let frame = 0, last = 0, gone = false, going: 0 | 1 | 2 = 0, later = 0;
  function tick(now: number) {
    frame = 0;
    // A stage nobody can see yet doesn't take the graphics chip from a moving finger.
    if (unseen() && handsBusy()) {
      later = window.setTimeout(ask, 120);
      return;
    }
    const gap = now - last;
    // Snow drifting by itself looks the same at half the pictures, for half the battery.
    if (going === 1 && gap < 30) return ask();
    last = now;
    // A change of road is more work than usual, but it's over before fewer pixels would help.
    if (going === 2 && turnBlend === 1) resolution.measure(gap);
    const cut = view.cutting;
    going = advance(going ? Math.min(gap / 1000, 0.05) : 1 / 60);
    if (resolution.settle(cut || going < 2)) resize();
    draw();
    if (going) ask();
  }
  function ask() {
    if (!frame && !gone && !document.hidden) frame = requestAnimationFrame(tick);
  }
  /** Something changed: draw it, at full speed. */
  function wake() {
    untouched = 0;
    if (going === 1) going = 2;
    ask();
  }
  const touches = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
  const onTouch = () => {
    untouched = 0;
    if (breeze < 1 && !frozen && !calm) ask();
  };
  for (const kind of touches) addEventListener(kind, onTouch, { passive: true });
  const onHide = () => {
    going = 0;
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else wake();
  };
  document.addEventListener('visibilitychange', onHide);
  const watcher = new ResizeObserver(() => {
    resize();
    // Draw right away, so dragging a window edge never shows a blank canvas. One nobody can see waits for its turn.
    if (!canvas.closest('[inert]')) {
      advance(0);
      draw();
    }
    wake();
  });
  watcher.observe(canvas);

  const leaveMarks = (state: Moving) => {
    trace.add(state);
    roadside?.posts?.add(state);
  };

  const rowOf = ({ x, z }: Vector3) => (ground ? ground.locate(x, -z).s - ground.path.first : 0);

  function stand(sign: PlacedSign, { s, side = ground?.path.leftHand ? 'left' : 'right', out = 2 }: SignSpot) {
    if (!ground) return;
    const { path } = ground, sign_ = side === 'left' ? 1 : -1;
    const n = edgeAt(path, s, sign_) + sign_ * out;
    const p = pointAt(path, s, n, { x: 0, y: 0, psi: 0 });
    sign.object.position.set(p.x, ground.on(s, n, p.x, p.y), -p.y);
    sign.object.rotation.y = p.psi + Math.PI + 0.1 * sign_;
  }
  function seat(sign: PlacedSign, spot: SignSpot) {
    stand(sign, spot);
    shadows.stale();
    wake();
  }

  function aim(clientX: number, clientY: number) {
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(pointer.set(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), camera);
  }

  /**
   * Hands the graphics chip a shape ahead of the picture that first shows it, by drawing it once out of sight, very
   * plainly. A whole road's ground is a lot to take in, and a picture that had to send all of it at once would wait.
   */
  let sending: { scene: Scene; camera: OrthographicCamera; target: WebGLRenderTarget; plain: MeshBasicMaterial } | null = null;
  function send(geometry: BufferGeometry) {
    sending ??= { scene: new Scene(), camera: new OrthographicCamera(), target: new WebGLRenderTarget(1, 1), plain: new MeshBasicMaterial() };
    const mesh = new Mesh(geometry, sending.plain), was = renderer.getRenderTarget();
    mesh.frustumCulled = false;
    sending.scene.add(mesh);
    renderer.setRenderTarget(sending.target);
    renderer.render(sending.scene, sending.camera);
    renderer.setRenderTarget(was);
    sending.scene.remove(mesh);
  }

  /** Builds a road a piece at a time, next to the one that's there, and then swaps it in at once, so no picture ever shows half of it. */
  function* build(road: Road, { trees = 1, seed = 7, leftHand = false, middle = leftHand ? 'white' : 'yellow', hills = 1, pines = 0.5, dry = 0, woods, land: real, town = 0, keepView = false, ...rest }: Partial<Scenery>): Work {
    const path = makePath(road, leftHand);
    yield;
    const next = yield* groundInSteps(path, seed, hills, real, town);
    yield;
    const room = yield* freeWidth(path);
    yield;
    const near = yield* makeRibbon(next, room);
    yield;
    const map = yield* stripMap(near, next);
    yield;
    const fields = yield* makeTerrain(next, room, low ? 0.3 : 0.2);
    yield;
    const beside = yield* roadsideInSteps(next, wear, shadows, size, seed, { posts: true, rail: true, poles: true, house: true, ...rest });
    let used = false;
    try {
      yield;
      const plant = yield* forest.plant(next, seed, { trees, pines, dry, woods, clearings: beside.clearings });
      yield;
      // One at a time, so no picture waits for all of them.
      for (const shape of [near, fields]) {
        send(shape);
        yield;
      }
      beside.object.traverse((part) => part instanceof Mesh && send(part.geometry));
      yield;
      renderer.initTexture(map);
      yield;
      used = true;
      plant();
    } finally {
      // Another road was asked for before this one was done.
      if (!used) [beside, near, fields, map].forEach((part) => part.dispose());
    }

    for (const mesh of land.splice(0)) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    if (roadside) {
      scene.remove(roadside.object);
      roadside.dispose();
    }
    if (!keepView) {
      trace.clear();
      trails.mesh.visible = false;
    }

    ground = next;
    parked = null;
    // The ground thinks of every road as one where you drive on the right. The strip says if it's the other way round.
    surface.uniforms.uEdges.value = [-Math.min(path.left, -path.right), path.wide, path.lane];
    surface.uniforms.uYellow.value = middle === 'yellow' ? 1 : 0;
    // The painted hills on the horizon would stand in front of the real ones.
    u.uHills.value = real ? 0 : hills;
    u.uReal.value = real ? 1 : 0;
    u.uDry.value = dryness = dry;
    becoming.set(placeFor(lying, dry));
    turnBlend = 1;
    cover.copy(becoming);
    ground.deep = cover.winter;
    land.push(new Mesh(near, surface), new Mesh(fields, surface));
    strip = map;
    grass.plant(ground, strip);
    rain.land(strip);
    for (const mesh of land) mesh.frustumCulled = false;
    roadside = beside;
    u.uHouse.value.copy(beside.home);
    inMirror(roadside.object);
    scene.add(...land, roadside.object);

    glowStale = true;
    signs.forEach((spot, sign) => seat(sign, spot));
    shadows.stale();
    if (keepView) return applyLight();
    const p = pointAt(path, road.curve.start - 30, 0, { x: 0, y: 0, psi: 0 });
    view.subject.at.set(p.x, ground.at(p.x, p.y), -p.y);
    view.subject.heading = view.subject.travel = view.subject.road = heading = p.psi;
    for (const l of [to, from, light]) l.set(wanted, heading);
    blend = 1;
    applyLight();
    layMirror(road.curve.start - 30);
    view.settle();
  }

  const stage: Stage = {
    scene, view, renderer, detail,

    setRoad(road, scenery = {}) {
      building?.return();
      finish((building = build(road, scenery)));
      if (cold) void compile();
    },
    async loadRoad(road, scenery = {}) {
      building?.return();
      const mine = (building = build(road, scenery)), wanted = () => building === mine && !gone;
      if (!(await inPieces(mine, wanted, unseen))) return false;
      if (cold) await compile();
      return wanted();
    },

    setGrip(grip, seconds = 0) {
      gripFrom = u.uGrip.value;
      gripTo = grip;
      gripTime = seconds;
      gripBlend = seconds > 0 ? 0 : 1;
      if (!seconds) u.uGrip.value = grip;
      wake();
    },

    setSurface(id, seconds = 1.5) {
      was.copy(cover);
      lying = id;
      becoming.set(placeFor(id, dryness));
      turnTime = seconds;
      turnBlend = seconds > 0 ? 0 : 1;
      if (!seconds) wearCover(1);
      if (becoming.winter) {
        // From bare ground the new road is there at once, under snow that is only starting to lie.
        stage.setGrip(surfaceOf(id).grip, was.winter > 0.02 ? seconds : 0);
      }
      stage.setLook(days[id], seconds);
      // What the car threw up and left behind belongs to the road it was on.
      if (played) stage.setDrive(played);
    },
    compileNew,
    keepClear(covers) {
      if (!ground || !strip) return;
      const spots = strip.image.data as Float32Array;
      // Nowhere near the road, as far as the grass can tell.
      for (let i = 0; i < spots.length; i += 4) if (covers(spots[i], -spots[i + 2])) spots[i + 3] = NOWHERE;
      strip.needsUpdate = true;
      forest.keepClear(covers);
      shadows.stale();
      wake();
    },
    setLook(next, seconds = 2) {
      wanted = next;
      from.copy(light);
      to.set(next, heading);
      blendTime = Math.max(seconds, 0.001);
      blend = 0;
      wake();
    },

    addCar(object, measures) {
      carriage.object.add(object);
      if (measures) stage.measureCar(measures);
      wake();
    },
    measureCar(measures) {
      size.set(measures);
      if (parked) stage.setCar(...parked);
      // Its tyres run somewhere else now.
      if (played) stage.setDrive(played);
      wake();
    },

    setCar(state, next = {}) {
      if (!ground) return;
      parked = [{ ...state }, next];
      carriage.sit(state, ground);
      const { subject } = view;
      subject.at.set(state.x, carriage.height, -state.y);
      subject.heading = state.psi;
      subject.travel = state.psi + (Math.hypot(state.u, state.v) > 1 ? Math.atan2(state.v, Math.max(state.u, 0.01)) : 0);
      subject.road = headingAt(ground.path, state.s);
      // The slope under the car, the way it's going, over a car's length or so each way.
      const [cos, sin] = [Math.cos(subject.travel), Math.sin(subject.travel)];
      subject.grade = Math.max(-0.7, Math.min(0.7, (ground.at(state.x + cos * SLOPE, state.y + sin * SLOPE, state.s) - ground.at(state.x - cos * SLOPE, state.y - sin * SLOPE, state.s)) / (2 * SLOPE)));
      layMirror(state.s);
      u.uCar.value.set(state.x, carriage.height, -state.y, 1);
      u.uCarDir.value.set(Math.cos(state.psi), -Math.sin(state.psi));
      lamps.head = next.head ?? 1;
      lamps.tail = next.tail ?? 1;
      lamps.brake = next.brake ?? state.brake ?? 0;
      applyLamps();
      wake();
    },

    setDrive(drive) {
      played = drive;
      trace.clear();
      roadside?.posts?.cutAfter(-Infinity);
      if (drive) replay(drive, leaveMarks);
      wake();
    },
    addMoment(state) {
      played = null;
      leaveMarks(state);
      stage.setTime(state.t);
    },
    cutAfter(t) {
      played = null;
      trace.cutAfter(t);
      roadside?.posts?.cutAfter(t);
      wake();
    },
    setTime(t) {
      shown = u.uNow.value = t;
      wake();
    },
    freeze(still) {
      frozen = still;
      wake();
    },

    setFutures(drives, opts) {
      if (ground) trails.set(drives, ground, calm ? { ...opts, grow: false } : opts);
      wake();
    },
    fadeFutures(strength) {
      trails.strength = strength;
      wake();
    },
    futureAt(clientX, clientY, within) {
      const box = canvas.getBoundingClientRect();
      return trails.nearest(clientX - box.left, clientY - box.top, (x, h, z, out) => stage.toPage(x, -z, h, out), within);
    },

    addSign(spot) {
      const made = makeSign(shade, wear.solid, spot.face);
      const place = { ...spot };
      const sign: PlacedSign = {
        object: made.object,
        set(face) {
          made.set(face);
          wake();
        },
        moveTo(s) {
          place.s = s;
          seat(sign, place);
        },
        dispose() {
          made.object.traverse((o) => o instanceof Mesh && shadows.forget(o));
          signs.delete(sign);
          made.dispose();
          shadows.stale();
          wake();
        },
      };
      inMirror(made.object);
      made.object.traverse((o) => o instanceof Mesh && shadows.cast(o, wear.shadow));
      signs.set(sign, place);
      scene.add(made.object);
      seat(sign, place);
      return sign;
    },

    heightAt: (x, y, near) => ground?.at(x, y, near) ?? 0,
    toPage(x, y, h, out) {
      hit.set(x, h, -y).applyMatrix4(camera.matrixWorldInverse);
      out.w = -hit.z;
      hit.applyMatrix4(camera.projectionMatrix);
      out.x = (hit.x * 0.5 + 0.5) * width;
      out.y = (0.5 - hit.y * 0.5) * height;
    },
    roadAt(clientX, clientY) {
      if (!ground) return null;
      aim(clientX, clientY);
      const { origin, direction } = ray.ray;
      if (direction.y > -0.005) return null;
      // Meet the ground by closing in on its height a few times.
      let level = view.subject.at.y, spot: Spot | null = null;
      for (let i = 0; i < 4; i++) {
        hit.copy(origin).addScaledVector(direction, (level - origin.y) / direction.y);
        spot = ground.locate(hit.x, -hit.z);
        level = ground.at(hit.x, -hit.z, spot.s);
      }
      spot = ground.locate(hit.x, -hit.z);
      return { s: spot.s, n: spot.n, x: hit.x, y: -hit.z };
    },

    onFrame(run) {
      listeners.add(run);
      wake();
      return () => listeners.delete(run);
    },
    onDrawn(run) {
      watchers.add(run);
      return () => watchers.delete(run);
    },
    redraw: () => wake(),
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, scale: resolution.scale, detail }),

    dispose() {
      gone = true;
      cancelAnimationFrame(frame);
      clearTimeout(later);
      document.removeEventListener('visibilitychange', onHide);
      for (const kind of touches) removeEventListener(kind, onTouch);
      watcher.disconnect();
      [...signs.keys()].forEach((s) => s.dispose());
      roadside?.dispose();
      forest.dispose();
      shadows.dispose();
      mirror?.dispose();
      surroundings.dispose();
      noise.dispose();
      empty.dispose();
      sending?.target.dispose();
      sending?.plain.dispose();
      strip?.dispose();
      const spent = new Set<{ dispose(): void }>([...Object.values(wear), ...earth.each]);
      for (const root of [sky, trace.tracks, trace.spray, trails.mesh, flakes.mesh, grass.mesh, beams.mesh, ...rain.object.children, ...land]) {
        const { geometry, material } = root as Mesh;
        spent.add(geometry).add(material as Material);
      }
      spent.forEach((s) => s.dispose());
      // Leave the canvas the way it was found, so another stage can start on it.
      renderer.resetState();
      renderer.dispose();
    },
  };

  renderer.setClearColor(new Color(0));
  applyLight();
  return stage;
}
