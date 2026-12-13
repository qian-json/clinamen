import {
  ACESFilmicToneMapping, Color, DirectionalLight, Mesh, Raycaster, Scene, Vector2, Vector3, WebGLRenderer, type Object3D, type ShaderMaterial,
} from 'three';
import { surface as surfaceOf, type SurfaceId } from '../sim/surfaces';
import type { Drive, Road } from '../sim/types';
import { makeView, type View } from './camera';
import { makeCarriage } from './carriage';
import { guessDetail, type Detail } from './detail';
import { makeBeams } from './effects/beams';
import { makeFlakes } from './effects/flakes';
import { makeTrace, replay, type Moving } from './effects/trace';
import { makeTrails, type FuturesOptions } from './effects/trails';
import { makeGround, type Ground } from './ground/heights';
import { groundMaterial } from './ground/material';
import { headingAt, makePath, pointAt, roadHeight, type Spot } from './ground/path';
import { freeWidth, makeRibbon } from './ground/ribbon';
import { makeTerrain } from './ground/terrain';
import { days, Light, type Look } from './looks';
import { makeMirror, MIRROR_LAYER } from './mirror';
import { makeForest } from './plants/forest';
import { makeRoadside, type Roadside, type RoadsideOptions } from './props/roadside';
import { solidMaterial, solidShadow } from './props/solid';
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
  /** Highest pixels per CSS pixel. */
  sharpest?: number;
  /** For people who asked for less motion: snow hangs still and nothing moves by itself. */
  calm?: boolean;
  /** Seconds without anyone touching anything before the falling snow comes to rest, to save battery. 20 unless you say. */
  restAfter?: number;
}

export interface Scenery extends RoadsideOptions {
  /** 0 is open fields, 1 is the usual woods. */
  trees: number;
  /** Change it for a different arrangement of the same road. */
  seed: number;
}

/** Brightness of the car's lamps, 0 to 1. */
export interface Lamps { head?: number; tail?: number; brake?: number }

export interface SignSpot {
  /** Distance along the road, the same `s` the simulation uses. */
  s: number;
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
  /** Slides the surface between ice, snow and dry road. */
  setGrip(grip: number, seconds?: number): void;
  setLook(look: Look, seconds?: number): void;
  /** Turns the whole place into one of the five roads: what lies on it, what grows beside it, the sky and the weather. */
  setSurface(surface: SurfaceId, seconds?: number): void;

  /** Put the car model on the stage. It places itself on flat ground; the stage fits it to the hills and snow. */
  addCar(object: Object3D): void;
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

export function createStage(canvas: HTMLCanvasElement, look: Look, options: StageOptions = {}): Stage {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.info.autoReset = false;
  const detail = !options.detail || options.detail === 'auto' ? guessDetail(renderer) : options.detail;
  const low = detail === 'low';
  const calm = options.calm ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const resolution = makeResolution(Math.min(devicePixelRatio || 1, options.sharpest ?? (low ? 1.25 : 2)), low ? 0.6 : 0.8, pictureTimer(renderer.getContext() as WebGL2RenderingContext));

  const noise = makeNoise(renderer);
  const empty = blank();
  const shade = makeShade(noise, empty, low);
  const u = shade.uniforms;
  const scene = new Scene();
  const sky = makeSky(shade);
  const shadows = makeShadows(shade, scene, low ? 1024 : 2048);
  const forest = makeForest(renderer, shade, shadows, low);
  const mirror = low ? null : makeMirror();
  const surroundings = makeSurroundings(renderer, shade);
  const carriage = makeCarriage();
  const sun = new DirectionalLight();
  const solid = solidMaterial(shade), solidCast = solidShadow(shade);

  let ground: Ground | null = null;
  let roadside: Roadside | null = null;
  let surface: ShaderMaterial | null = null;
  const land: Mesh[] = [];
  let building: Generator | null = null;
  const signs = new Map<PlacedSign, SignSpot>();

  const trace = makeTrace(shade, () => ground, () => u.uGrip.value);
  const trails = makeTrails(shade);
  const flakes = makeFlakes(shade, low ? 3200 : 14000);
  const beams = makeBeams(shade, low ? 4 : 7);

  const view = makeView(42, () => (ground ? { ground: (x, z) => ground!.at(x, -z), clear: (p) => forest.clear(p) } : null), () => wake());
  const { camera } = view;

  scene.add(sky, forest.object, carriage.object, sun, sun.target, trace.tracks, trace.spray, trails.mesh, flakes.mesh, beams.mesh);
  const inMirror = (o: Object3D) => o.traverse((c) => c.layers.enable(MIRROR_LAYER));
  [sky, forest.object, sun].forEach(inMirror);

  // ---- things that change over time ----
  const from = new Light().set(look, 0), to = new Light().set(look, 0), light = new Light().set(look, 0);
  let wanted = look, blend = 1, blendTime = 1, heading = 0, sinceGlow = 0;
  let gripFrom = 0.12, gripTo = 0.12, gripBlend = 1, gripTime = 1;
  let shown = 0, frozen = false, lastClock = 0;
  // Time that passes by itself, and how fast: 1 is normal, 0 is a world holding its breath.
  let air = 0, breeze = calm ? 0 : 1, untouched = 0;
  const lamps = { head: 1, tail: 1, brake: 0 };
  const wind = new Vector3(), eyeWas = new Vector3(), eyeSpeed = new Vector3();
  const listeners = new Set<(dt: number) => boolean | void>(), watchers = new Set<() => void>();
  const ray = new Raycaster(), pointer = new Vector2(), hit = new Vector3(), focus = new Vector3();
  const onRoad = new Vector3(), rise = { x: 0, z: 0 };
  let width = 0, height = 0, glowStale = true;

  function applyLight() {
    shade.apply(light);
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

  /** Moves everything on by `dt`. 2 while something is going on, 1 when only snow is in the air, 0 when all is still. */
  function advance(dt: number): 0 | 1 | 2 {
    let alive = false;
    for (const run of listeners) if (run(dt)) alive = true;

    if (gripBlend < 1) {
      gripBlend = Math.min(1, gripBlend + dt / gripTime);
      u.uGrip.value = mix(gripFrom, gripTo, smoothstep(0, 1, gripBlend));
      alive = true;
    }
    if (blend < 1) {
      blend = Math.min(1, blend + dt / blendTime);
      light.blend(from, to, smoothstep(0, 1, blend));
      applyLight();
      if (++sinceGlow > 8 || blend === 1) glowStale = true;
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
    const { snowfall, drift } = light.n;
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
    flakes.set(snowfall, wind, eyeSpeed, (calm ? 0 : 1 / 80) * Math.max(rate, Math.min(1, eyeSpeed.lengthSq())));
    beams.set(light.n.fog * 3.2 + snowfall * 0.012 + 0.008, camera);
    forest.update(camera.position);
    if (alive) return 2;
    return (breeze > 0 || goal > 0) && (snowfall > 0.005 || drift > 0.01) ? 1 : 0;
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

  function draw() {
    if (!width || !height) return;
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
      shadows.update(renderer, focus, 110 + high * 1.3, light.keyDir, light.n.keySoft);
    }
    if (mirror && surface && ground) {
      const icy = 1 - smoothstep(0.22, 0.36, u.uGrip.value);
      surface.uniforms.uMirrorOn.value = icy;
      if (icy > 0) {
        // A model may still be loading its parts, so this is asked every time.
        inMirror(carriage.object);
        mirror.render(renderer, scene, camera, onRoad, rise, surface.uniforms.uMirrorMatrix.value);
      }
    }
    renderer.render(scene, camera);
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
  let frame = 0, last = 0, gone = false, going: 0 | 1 | 2 = 0;
  function tick(now: number) {
    frame = 0;
    const gap = now - last;
    // Snow drifting by itself looks the same at half the pictures, for half the battery.
    if (going === 1 && gap < 30) return ask();
    last = now;
    if (going === 2) resolution.measure(gap);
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
    // Draw right away, so dragging a window edge never shows a blank canvas.
    advance(0);
    draw();
    wake();
  });
  watcher.observe(canvas);

  const leaveMarks = (state: Moving) => {
    trace.add(state);
    roadside?.posts?.add(state);
  };

  function seat(sign: PlacedSign, { s, side = 'right', out = 2 }: SignSpot) {
    if (!ground) return;
    const { path } = ground, sign_ = side === 'left' ? 1 : -1;
    const n = side === 'left' ? path.left + out : path.right - out;
    const p = pointAt(path, s, n, { x: 0, y: 0, psi: 0 });
    sign.object.position.set(p.x, ground.on(s, n, p.x, p.y), -p.y);
    sign.object.rotation.y = p.psi + Math.PI + 0.1 * sign_;
    shadows.stale();
    wake();
  }

  function aim(clientX: number, clientY: number) {
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(pointer.set(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), camera);
  }

  /** Builds a road in steps and swaps it in with the last ones. */
  function* build(road: Road, { trees = 1, seed = 7, ...rest }: Partial<Scenery>) {
    const path = makePath(road), next = makeGround(path, seed), room = freeWidth(path);
    yield;
    const strip = makeRibbon(next, room);
    yield;
    const fields = makeTerrain(next, room, low ? 0.3 : 0.2);
    yield;
    for (const mesh of land.splice(0)) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    surface?.dispose();
    if (roadside) {
      scene.remove(roadside.object);
      roadside.dispose();
    }
    trace.clear();
    trails.mesh.visible = false;

    ground = next;
    surface = groundMaterial(shade, path, mirror?.texture ?? empty);
    land.push(new Mesh(strip, surface), new Mesh(fields, surface));
    for (const mesh of land) mesh.frustumCulled = false;
    roadside = makeRoadside(ground, shade, shadows, seed, { posts: true, rail: true, poles: true, house: true, ...rest });
    inMirror(roadside.object);
    forest.plant(ground, seed, { trees, clearings: roadside.clearings });
    scene.add(...land, roadside.object);

    const p = pointAt(path, road.curve.start - 30, 0, { x: 0, y: 0, psi: 0 });
    view.subject.at.set(p.x, ground.at(p.x, p.y), -p.y);
    view.subject.heading = view.subject.travel = view.subject.road = heading = p.psi;
    for (const l of [to, from, light]) l.set(wanted, heading);
    blend = 1;
    glowStale = true;
    applyLight();
    layMirror(road.curve.start - 30);
    signs.forEach((spot, sign) => seat(sign, spot));
    shadows.stale();
    view.settle();
  }

  const stage: Stage = {
    scene, view, renderer, detail,

    setRoad(road, scenery = {}) {
      building = build(road, scenery);
      while (!building.next().done);
    },
    async loadRoad(road, scenery = {}) {
      const mine = (building = build(road, scenery));
      do await new Promise((next) => setTimeout(next));
      while (building === mine && !gone && !mine.next().done);
      return building === mine && !gone;
    },

    setGrip(grip, seconds = 0) {
      gripFrom = u.uGrip.value;
      gripTo = grip;
      gripTime = seconds;
      gripBlend = seconds > 0 ? 0 : 1;
      if (!seconds) u.uGrip.value = grip;
      wake();
    },

    setSurface(id, seconds = 2) {
      stage.setGrip(surfaceOf(id).grip, seconds);
      stage.setLook(days[id], seconds);
    },
    setLook(next, seconds = 2) {
      wanted = next;
      from.copy(light);
      to.set(next, heading);
      blendTime = Math.max(seconds, 0.001);
      blend = 0;
      wake();
    },

    addCar(object) {
      carriage.object.add(object);
      wake();
    },

    setCar(state, next = {}) {
      if (!ground) return;
      carriage.sit(state, ground);
      const { subject } = view;
      subject.at.set(state.x, carriage.height, -state.y);
      subject.heading = state.psi;
      subject.travel = state.psi + (Math.hypot(state.u, state.v) > 1 ? Math.atan2(state.v, Math.max(state.u, 0.01)) : 0);
      subject.road = headingAt(ground.path, state.s);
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
      trace.clear();
      roadside?.posts?.cutAfter(-Infinity);
      if (drive) replay(drive, leaveMarks);
      wake();
    },
    addMoment(state) {
      leaveMarks(state);
      stage.setTime(state.t);
    },
    cutAfter(t) {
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
      const made = makeSign(shade, solid, spot.face);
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
      made.object.traverse((o) => o instanceof Mesh && shadows.cast(o, solidCast));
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
      const spent = new Set<{ dispose(): void }>([solid, solidCast]);
      for (const root of [sky, trace.tracks, trace.spray, trails.mesh, flakes.mesh, beams.mesh, ...land]) {
        spent.add(root.geometry).add(root.material as ShaderMaterial);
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
