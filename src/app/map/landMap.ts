/**
 * The map: real land in any of five seasons that you can drag, pinch, zoom and tap, with a sign standing wherever you'd
 * start to slow down. It draws only while something changes.
 */
import { BufferAttribute, BufferGeometry, GLSL3, Matrix4, Mesh, RawShaderMaterial, Scene, WebGLRenderer, type IUniform } from 'three';
import { listen } from '../../core/road/map/gestures';
import { RoadError, wasStopped } from '../../core/road/net';
import { snapAll, type Snap } from '../../core/road/network';
import { pickRoad } from '../../core/road/pick';
import { primeShaders } from '../../core/shaders';
import { toLatLon, toUnits, type LatLon, type Point } from '../../core/road/geo';
import type { MapTile } from '../../core/road/tiles';
import type { SurfaceId } from '../../core/sim/surfaces';
import { climateAt } from '../../core/world/climate';
import { makeResolution, pictureTimer } from '../../core/world/resolution';
import type { Spot } from '../route/spots';
import { whole, type WholeRoad } from '../route/wholeRoad';
import { Eye, flight, gentle, type Pose } from './eye';
import { createLabels, type Box } from './labels';
import { createLand, type Reach } from './land';
import { skyShader } from './landShader';
import { createRoads, shownFrom } from './roads';
import { createRoute } from './route';
import { createSeasons } from './seasons';
import { createSigns } from './signs';
import { createWalkers } from './walkers';

/** Room the rest of the page takes up, in pixels from each edge. */
export interface Room { left: number; top: number; right: number; bottom: number }

export interface MapOptions {
  onRoad(road: WholeRoad): void;
  onSign(spot: Spot): void;
  /** New land has come in, and nothing more has for a moment. */
  onLand(): void;
  /** How dry the country in view is, 0 to 1, whenever that has changed enough to see. */
  onDry(dry: number): void;
  /** Someone is about to pick this one. */
  onNear(spot: Spot): void;
  onBusy(busy: boolean): void;
  onTrouble(error: RoadError): void;
  /** The road this page brings along, so tapping it never needs the network. */
  home: WholeRoad;
  season: SurfaceId;
}

export interface LandMap {
  readonly eye: Eye;
  readonly centre: LatLon;
  stock(heights: Map<string, Float32Array>, squares: readonly MapTile[]): void;
  /** Draws these roads. `fresh` was just picked, and spreads out from there. */
  show(roads: readonly WholeRoad[], fresh?: WholeRoad): void;
  /** Stands a sign for each of these, where the season wants it. */
  mark(spots: readonly Spot[]): void;
  /** The weather comes down over the map, and every sign walks to its new place. */
  season: SurfaceId;
  /** A view that fits these places into the free part of the page. */
  fit(places: readonly LatLon[], room: Room, tilt?: number, bearing?: number): Pose;
  fly(to: Pose, seconds: number, options?: { ease?: (t: number) => number; each?: (part: number) => void }): Promise<void>;
  /** Hands the camera over for some seconds: `run` says where it is at each part of the way. */
  play(seconds: number, run: (part: number) => Pose): Promise<void>;
  jump(to: Pose): void;
  /** From now on the map may fetch land from elsewhere. */
  goOnline(): void;
  pickAt(at: LatLon, within?: number, name?: string): Promise<void>;
  /** Metres above the sea at a place, or null where the land hasn't arrived. */
  groundAt(at: LatLon): number | null;
  /** 1 is the land as it is, 0 is flat. Signs and names step aside as it flattens. */
  relief: number;
  /** On the way to a curve or back nobody may stop the map. */
  busy: boolean;
  /** A small "Tap" on the biggest sign, for someone who hasn't yet. */
  hint: boolean;
  /** Puts the keyboard on this curve's sign, or on the map when it isn't up. */
  focus(spot: Spot | null): void;
  /** Parts of the page that cover the map, so no name hides half under them. */
  covered: readonly Box[];
  /**
   * Draws the same picture again for a moment. After a pause the graphics chip needs a few hundredths of a second to wake up,
   * and that should be over when something starts to move.
   */
  rouse(): void;
  /** Stops drawing while something else has the screen. */
  rest(resting: boolean): void;
  /** Share of the land in view that has arrived. */
  readonly ready: number;
}

export const TILT = 50;
/** Most pixels to draw, whatever the screen. The same as the table. */
const MOST_PIXELS = 3_200_000;
/** Farther out than this there's nothing to see but whole counties, and no curve to pick. */
const FARTHEST = 9.5;
const CLOSEST = 17.2;
/** Farther out than this, a tap zooms in instead, because you can't tell the roads apart. */
const PICK_FROM = 11.5;
const FINGER = 24;
const MOUSE = 13;

export function createLandMap(host: HTMLElement, options: MapOptions): LandMap {
  const canvas = document.createElement('canvas');
  canvas.className = 'map-land';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', 'Map. Arrow keys move it, plus and minus zoom, and Enter picks the road in the middle.');
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.autoClearColor = false;
  // Looking for mistakes in the shaders means waiting for each one.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  const chip = renderer.getContext().getParameter(renderer.getContext().getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? renderer.getContext().RENDERER) as string;
  const light = matchMedia('(pointer: coarse)').matches || /intel|swiftshader|llvmpipe|mali|adreno/i.test(chip);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const eye = new Eye();
  const scene = new Scene();
  scene.matrixAutoUpdate = false;
  const seasons = createSeasons(options.season);
  let arriving = 0;
  const land = createLand(renderer, light, seasons.uniforms, () => {
    clearTimeout(arriving);
    arriving = window.setTimeout(options.onLand, 350);
    redraw();
  });
  const ground: Record<string, IUniform> = { ...land.uniforms, ...seasons.uniforms };
  const sky = createSky({ ...seasons.uniforms, uSun: land.sun });
  const labels = createLabels();
  const roads = createRoads(ground, redraw, (error) => isAway() && options.onTrouble(error as RoadError), () => labels.setSquares(roads.squares));
  /** Around its own road the page has all it needs, so a silent map server is nobody's problem there. */
  const isAway = () => Math.hypot(eye.pose.x - homeAt.x, eye.pose.y - homeAt.y) * eye.unit > 14_000;
  const homeAt = toUnits(options.home.at);
  // Far enough out that the page's own land fills the first picture.
  Object.assign(eye.pose, homeAt, { distance: 24_000 });
  const route = createRoute(ground);
  const walkers = createWalkers();
  const signs = createSigns((spot) => options.onSign(spot), (spot) => {
    map.rouse();
    options.onNear(spot);
  });
  scene.add(sky.mesh, land.mesh, roads.group, route.group);
  // The shaders are made while the page's own land is still on its way, so the first picture doesn't wait for them.
  void renderer.compileAsync(scene, eye.camera).then(() => primeShaders(renderer), () => {});
  const pin = document.createElement('div');
  pin.className = 'map-pin';
  const aimMark = document.createElement('div');
  aimMark.className = 'map-aim';
  // The signs come first for the keyboard.
  host.append(signs.element, canvas, labels.canvas, pin, aimMark);

  let ratio = 1;
  let frame = 0;
  let last = 0;
  // Nothing is drawn or asked for until the page's own land is in.
  let resting = true;
  let relief = 1;
  let [online, flying] = [false, false];
  let diving = false;
  let walking = false;
  let rousedUntil = 0;
  let sharpness = makeResolution(1, 1, () => {});
  let pinned: Point | null = null;
  let motion: ((now: number, dt: number) => boolean) | null = null;
  let settleFlight: (() => void) | null = null;
  let picking: AbortController | null = null;

  function redraw(): void {
    if (!frame && !resting) frame = requestAnimationFrame(tick);
  }

  function tick(now: number): void {
    frame = 0;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    if (now - last < 200) sharpness.measure(now - last);
    last = now;
    if (motion && !motion(now, dt)) {
      motion = null;
      settleFlight?.();
      settleFlight = null;
    }
    const changing = seasons.step(calm.matches ? 9 : dt);
    walking = walkers.step(dt, calm.matches) || walking;
    const moving = paint(now);
    sharpness.drawn();
    if (sharpness.settle(!(motion || moving || changing || walking || fingers.size))) fitCanvas();
    if (motion || moving || changing || walking || now < rousedUntil) redraw();
    walking = false;
  }

  /** The colours go with what grows where the map looks. */
  let [settledAt, dryness]: [Point, number] = [{ x: 0, y: 0 }, -1];
  function settleIn(): void {
    if (Math.hypot(eye.pose.x - settledAt.x, eye.pose.y - settledAt.y) * eye.unit < 4000) return;
    const height = land.realHeight(eye.pose.x, eye.pose.y);
    const { lat, lon } = toLatLon(eye.pose);
    const climate = climateAt(lat, lon, height ?? 0);
    seasons.settle(climate);
    // Without the height it's only a first guess.
    if (height !== null) settledAt = { x: eye.pose.x, y: eye.pose.y };
    if (Math.abs(climate.dry - dryness) > 0.03) options.onDry((dryness = climate.dry));
  }

  /** The patch of ground in view: its middle east and south of the spot looked at, its longer side, and its sides, in metres. */
  function reachOfView(): Reach {
    const spots = [[0, 0], [eye.width, 0], [0, eye.height], [eye.width, eye.height]].map(([x, y]) => eye.groundAt(x, y));
    const far = eye.pose.distance * 2.4;
    const [xs, ys] = [spots.map((s) => Math.max(-far, Math.min(far, s?.x ?? far))), spots.map((s) => Math.max(-far, Math.min(far, s?.y ?? -far)))];
    const [l, r, t, b] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return { x: (l + r) / 2, y: (t + b) / 2, width: Math.max(r - l, b - t) * 1.06, across: r - l, deep: b - t };
  }

  function paint(now: number): boolean {
    if (!eye.width || !eye.height) return false;
    // Follow the ground gently, so the view doesn't bob over every bump.
    const wanted = land.heightAt(eye.pose.x, eye.pose.y);
    eye.ground += (wanted - eye.ground) * (Math.abs(wanted - eye.ground) > eye.pose.distance * 0.2 ? 1 : 0.12);
    eye.place();
    settleIn();
    const reach = reachOfView();
    let moving = Math.abs(wanted - eye.ground) > eye.pose.distance * 0.0005;
    if (land.update(eye, now, reach)) moving = true;
    if (roads.update(eye, now, reach, ratio)) moving = true;
    if (route.update(eye, now, ratio, walkers.all, walking)) moving = true;
    sky.aim(eye);
    renderer.render(scene, eye.camera);
    if (relief > 0.4) signs.update(eye, land.heightAt, inSight, map.covered);
    labels.draw(eye, land.heightAt, [...map.covered, ...signs.boxes], Math.max(0, relief * 2.5 - 1.5));
    if (pinned) {
      const at = { x: 0, y: 0, w: 0 };
      eye.toPage(pinned.x, pinned.y, land.heightAt(pinned.x, pinned.y), at);
      pin.style.transform = `translate(${at.x}px, ${at.y}px)`;
    }
    pin.classList.toggle('on', !!pinned);
    return moving;
  }

  /** Can this spot on the land be seen from here, or does a mountain stand in the way? */
  function inSight(x: number, y: number, height: number): boolean {
    const { position } = eye.camera;
    const [east, south] = [(x - eye.pose.x) * eye.unit, (y - eye.pose.y) * eye.unit];
    const [toX, toY, toZ] = [position.x - east, position.y - height, position.z - south];
    const far = Math.hypot(toX, toY, toZ);
    // Close steps near the spot, where a ridge usually is, and longer ones on the way up. A little of a hill is let through.
    for (let t = 0.012; t < 0.6; t *= 1.22) {
      const ground = land.heightAt(x + (toX * t) / eye.unit, y + (toZ * t) / eye.unit);
      if (ground > height + toY * t + far * 0.004 + 6) return false;
    }
    return true;
  }

  // ---- picking a road ----
  /** The spot on the land under a pixel, in map units. A few steps settle it onto the hillside. */
  function spotAt(x: number, y: number): Point | null {
    let height = eye.ground;
    let at: Point | null = null;
    for (let i = 0; i < 5; i++) {
      const m = eye.groundAt(x, y, height);
      if (!m) return null;
      at = { x: eye.pose.x + m.x / eye.unit, y: eye.pose.y + m.y / eye.unit };
      height = land.heightAt(at.x, at.y);
    }
    return at;
  }

  function roadAt(at: Point, pixels: number): Snap | undefined {
    const units = (pixels * eye.metresPerPixel) / eye.unit;
    const lines = roads.squares.flatMap((tile) => tile.roads).filter((road) => eye.zoom >= shownFrom(road.kind));
    return snapAll(lines, at, units)[0];
  }

  async function pickAt(at: LatLon, within = 60, name?: string): Promise<void> {
    picking?.abort();
    const mine = (picking = new AbortController());
    options.onBusy(true);
    pinned = toUnits(at);
    redraw();
    const near = { within, name, signal: mine.signal };
    try {
      const road = await pickRoad(at.lat, at.lon, near);
      pinned = null;
      redraw();
      options.onRoad(whole(road, ''));
      options.onBusy(false);
      // What's near the tap shows at once. Then follow the same road as far as it goes, up to a few miles.
      const longer = await pickRoad(at.lat, at.lon, { ...near, reach: 6000 }).catch(() => null);
      if (longer && picking === mine && longer.length > road.length + 200) options.onRoad(whole(longer, ''));
    } catch (error) {
      if (picking !== mine) return;
      pinned = null;
      options.onBusy(false);
      redraw();
      if (!wasStopped(error)) options.onTrouble(error instanceof RoadError ? error : new RoadError('down'));
    }
  }

  function aim(x: number, y: number, reach: number): () => void {
    const at = spotAt(x, y);
    if (!at) return () => {};
    if (eye.zoom < PICK_FROM) return () => glide(0, 0, 2, x, y);
    const road = roadAt(at, reach);
    pinned = road?.at ?? at;
    redraw();
    return () => {
      const name = road?.line.name || road?.line.refs[0];
      const { home } = options;
      if (name && name === home.ref && isOn(home, pinned ?? at)) {
        pinned = null;
        return options.onRoad(home);
      }
      void pickAt(toLatLon(pinned ?? at), Math.max(15, reach * eye.metresPerPixel), name);
    };
  }

  const isOn = (road: WholeRoad, at: Point) => road.path.some((p, i) => i % 10 === 0 && Math.hypot(toUnits(p).x - at.x, toUnits(p).y - at.y) * eye.unit < 60);

  // ---- moving around ----
  function glide(dx: number, dy: number, zoom: number, x = eye.width / 2, y = eye.height / 2): void {
    let done = 0;
    const began = performance.now();
    const [mx, my] = [eye.width / 2, eye.height / 2];
    if (diving) return;
    goOnline();
    stop();
    motion = (now) => {
      const t = calm.matches ? 1 : Math.min(1, Math.max(0, (now - began) / 280));
      const eased = 1 - (1 - t) ** 3;
      const part = eased - done;
      done = eased;
      if (dx || dy) eye.drag(mx, my, mx + dx * part, my + dy * part);
      if (zoom) eye.zoomAt(zoom * part, x, y, FARTHEST, CLOSEST);
      return t < 1;
    };
    redraw();
  }

  function stop(): void {
    motion = null;
    settleFlight?.();
    settleFlight = null;
  }

  /** Asks for new squares only when they'd be seen: not while the camera flies past, and not before anyone has left the land that came with the page. */
  function allow(): void {
    land.mayAsk = roads.mayAsk = online && !diving && !flying;
    redraw();
  }
  function goOnline(): void {
    if (online) return;
    online = true;
    allow();
  }

  const fingers = new Map<number, Point>();
  const keep = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    if (event.type === 'pointerdown' || fingers.has(event.pointerId)) fingers.set(event.pointerId, { x: event.clientX - box.left, y: event.clientY - box.top });
  };
  const middle = (): Point => {
    const all = [...fingers.values()];
    return { x: all.reduce((sum, p) => sum + p.x, 0) / all.length, y: all.reduce((sum, p) => sum + p.y, 0) / all.length };
  };
  host.addEventListener('pointerdown', keep);
  host.addEventListener('pointermove', keep);
  const lift = (event: PointerEvent) => fingers.delete(event.pointerId);
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);

  let pointer = 'mouse';
  let aimed = () => {};
  host.addEventListener('pointerdown', (event) => {
    pointer = event.pointerType;
    aimMark.classList.remove('on');
  });
  canvas.addEventListener('keydown', () => aimMark.classList.add('on'));
  canvas.addEventListener('blur', () => aimMark.classList.remove('on'));

  listen(canvas, {
    hold: () => void (diving || stop()),
    pan(dx, dy) {
      if (!fingers.size) return;
      const at = middle();
      goOnline();
      if (!picking) pinned = null;
      canvas.style.cursor = 'grabbing';
      eye.drag(at.x - dx, at.y - dy, at.x, at.y);
      redraw();
    },
    zoom(change, x, y) {
      goOnline();
      eye.zoomAt(change, x, y, FARTHEST, CLOSEST);
      redraw();
    },
    fling(vx, vy) {
      canvas.style.cursor = '';
      if (diving || calm.matches || Math.hypot(vx, vy) < 90) return;
      const [mx, my] = [eye.width / 2, eye.height / 2];
      motion = (_now, dt) => {
        eye.drag(mx, my, mx + vx * dt, my + vy * dt);
        const left = Math.exp(-4 * dt);
        vx *= left;
        vy *= left;
        return Math.hypot(vx, vy) > 12;
      };
      redraw();
    },
    maybeTap: (x, y) => (aimed = aim(x, y, pointer === 'mouse' ? MOUSE : FINGER)),
    tap: () => aimed(),
    doubleTap(x, y) {
      pinned = null;
      glide(0, 0, 1, x, y);
    },
    hover(x, y) {
      const at = eye.zoom >= PICK_FROM ? spotAt(x, y) : null;
      canvas.style.cursor = at && roadAt(at, MOUSE) ? 'pointer' : '';
    },
    leave() {},
    choose: () => aim(eye.width / 2, eye.height / 2, FINGER)(),
    nudge: (dx, dy, zoom) => glide(dx, dy, zoom),
  }, host);

  function fitCanvas(): void {
    ratio = sharpness.scale;
    renderer.setPixelRatio(ratio);
    renderer.setSize(eye.width, eye.height, false);
    seasons.resize(canvas.width, canvas.height);
    redraw();
  }
  new ResizeObserver(() => {
    const { width, height } = host.getBoundingClientRect();
    if (!width || !height) return;
    const before = eye.height;
    if (before > 1) eye.pose.distance *= height / before;
    Object.assign(eye, { width, height });
    const most = Math.min(light ? 1.75 : 2, devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (width * height)));
    // On a plain screen a slow chip may go a little under one pixel per pixel: soft roads beat a jerky map. The names stay sharp on their own canvas.
    sharpness = makeResolution(most, Math.min(1, most * 0.7), pictureTimer(renderer.getContext() as WebGL2RenderingContext));
    fitCanvas();
    labels.resize(width, height, Math.min(2, devicePixelRatio || 1));
    if (!resting) paint(performance.now());
    redraw();
  }).observe(host);
  addEventListener('online', redraw);
  document.fonts?.load('750 16px "Overpass Variable"').then(() => {
    labels.resize(eye.width, eye.height, 0);
    labels.resize(eye.width, eye.height, Math.min(2, devicePixelRatio || 1));
    redraw();
  }, () => {});

  const map: LandMap = {
    eye,
    get centre() {
      return toLatLon(eye.pose);
    },
    get ready() {
      return land.ready;
    },
    stock(heights, squares) {
      land.stock(heights, squares);
      roads.stock(squares);
      resting = false;
      redraw();
    },
    show(roads, fresh) {
      pinned = null;
      route.show(roads, performance.now(), calm.matches ? undefined : fresh);
      redraw();
    },
    mark(spots) {
      walkers.set(spots, seasons.now);
      route.paint(walkers.all);
      signs.set(walkers.all, seasons.now);
      redraw();
    },
    get season() {
      return seasons.now;
    },
    set season(id) {
      if (id === seasons.now) return;
      seasons.set(id, resting);
      walkers.set(walkers.all.map(({ spot }) => spot), id);
      signs.set(walkers.all, id);
      redraw();
    },
    fit(places, room, tilt = TILT, bearing = 0) {
      const points = places.map(toUnits);
      const trial = Object.assign(new Eye(), { width: eye.width, height: eye.height, ground: eye.ground });
      const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
      trial.pose = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2, distance: 2e4, tilt, bearing, fov: 30 };
      const spot = { x: 0, y: 0, w: 0 };
      const [w, h] = [Math.max(80, eye.width - room.left - room.right), Math.max(80, eye.height - room.top - room.bottom)];
      const heights = points.map((p) => land.heightAt(p.x, p.y));
      trial.ground = land.heightAt(trial.pose.x, trial.pose.y);
      for (let i = 0; i < 24; i++) {
        trial.place();
        let [l, r, t, b] = [Infinity, -Infinity, Infinity, -Infinity];
        points.forEach((p, k) => {
          trial.toPage(p.x, p.y, heights[k], spot);
          if (spot.w <= 0) return;
          [l, r, t, b] = [Math.min(l, spot.x), Math.max(r, spot.x), Math.min(t, spot.y), Math.max(b, spot.y)];
        });
        const grow = Math.max((r - l) / w, (b - t) / h);
        trial.drag((l + r) / 2, (t + b) / 2, room.left + w / 2, room.top + h / 2);
        trial.pose.distance *= Math.max(0.5, Math.min(2, grow)) ** 0.8;
        trial.pose.distance = Math.max(trial.distanceFor(CLOSEST - 1), trial.pose.distance);
      }
      return trial.pose;
    },
    fly(to, seconds, { ease = gentle, each } = {}) {
      const from = { ...eye.pose };
      return map.play(seconds, (t) => {
        const part = ease(t);
        each?.(part);
        return flight(from, to, part);
      });
    },
    play(seconds, run) {
      stop();
      const began = performance.now();
      const duration = calm.matches ? 0.001 : seconds;
      flying = true;
      allow();
      return new Promise((resolve) => {
        settleFlight = () => {
          flying = false;
          allow();
          resolve();
        };
        motion = (now) => {
          const part = Math.min(1, Math.max(0, (now - began) / 1000 / duration));
          eye.pose = run(part);
          return part < 1;
        };
        redraw();
      });
    },
    jump(to) {
      stop();
      eye.pose = { ...to };
      eye.ground = land.heightAt(to.x, to.y);
      redraw();
    },
    pickAt, goOnline,
    groundAt(at) {
      const { x, y } = toUnits(at);
      return land.realHeight(x, y);
    },
    get relief() {
      return relief;
    },
    set relief(next) {
      relief = next;
      land.flatten(next);
      signs.hide(next < 1);
    },
    get busy() {
      return diving;
    },
    set busy(next) {
      diving = next;
      allow();
      canvas.inert = next;
    },
    get hint() {
      return signs.element.classList.contains('hint');
    },
    set hint(on) {
      signs.element.classList.toggle('hint', on);
    },
    focus(spot) {
      // Signs may have moved while nobody was looking.
      paint(performance.now());
      if (!spot || !signs.focus(spot)) canvas.focus({ preventScroll: true });
    },
    covered: [],
    rouse() {
      rousedUntil = performance.now() + 300;
      redraw();
    },
    rest(quiet) {
      resting = quiet;
      if (quiet) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else redraw();
    },
  };
  if (import.meta.env.DEV) Object.assign(window, { landMap: map });
  return map;
}

/** The sky, over the whole picture behind the land. */
function createSky(uniforms: Record<string, IUniform>): { mesh: Mesh; aim(eye: Eye): void } {
  const back = { value: new Matrix4() };
  const shape = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new Mesh(shape, new RawShaderMaterial({ glslVersion: GLSL3, depthTest: false, depthWrite: false, ...skyShader, uniforms: { ...uniforms, uBack: back } }));
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return {
    mesh,
    aim({ camera }) {
      // From the picture back to a direction: the lens undone, then the way the camera is turned.
      back.value.copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);
    },
  };
}

