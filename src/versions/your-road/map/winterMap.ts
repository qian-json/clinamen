/**
 * The map: a sunlit winter relief you can drag, pinch, zoom and tap, with the road you drive and its trap
 * curves standing on it. It draws only while something changes.
 */
import { Color, Scene, WebGLRenderer, type IUniform } from 'three';
import { listen } from '../../../core/road/map/gestures';
import { RoadError, wasStopped } from '../../../core/road/net';
import { snapAll, type Snap } from '../../../core/road/network';
import { pickRoad } from '../../../core/road/pick';
import { toLatLon, toUnits, type LatLon, type Point } from '../../../core/road/geo';
import type { MapTile } from '../../../core/road/tiles';
import { whole, type Meeting, type WholeRoad } from '../route/wholeRoad';
import { Eye, flight, gentle, type Pose } from './eye';
import { createLabels, type Box } from './labels';
import { createLand, type Land, type Reach } from './land';
import { createRoads, shownFrom } from './roads';
import { createRoute } from './route';
import { createTraps } from './traps';

/** Room the rest of the page takes up, in pixels from each edge. */
export interface Room { left: number; top: number; right: number; bottom: number }

export interface MapOptions {
  onRoad(road: WholeRoad): void;
  onTrap(meeting: Meeting): void;
  onBusy(busy: boolean): void;
  onTrouble(error: RoadError): void;
  /** The road this page brings along, so tapping it never needs the network. */
  home: WholeRoad;
}

export interface WinterMap {
  readonly canvas: HTMLCanvasElement;
  readonly eye: Eye;
  readonly centre: LatLon;
  stock(heights: Map<string, Float32Array>, squares: readonly MapTile[]): void;
  /** Draws these roads. With `grow` they spread out from where they were picked. */
  show(roads: readonly WholeRoad[], grow?: boolean): void;
  mark(list: readonly Meeting[], worst: Meeting | null, bands: boolean): void;
  /** A view that fits these places into the free part of the page. */
  fit(places: readonly LatLon[], room: Room, tilt?: number, bearing?: number): Pose;
  fly(to: Pose, seconds: number, options?: { flatten?: boolean; ease?: (t: number) => number }): Promise<void>;
  jump(to: Pose): void;
  /** Each picture while the map is being steered from outside. Return false to stop. */
  steer(run: ((dt: number) => boolean) | null): void;
  pickAt(at: LatLon, within?: number, name?: string): Promise<void>;
  zoomBy(change: number): void;
  /** The land as it is, at a spot in map units. */
  readonly land: Land['real'];
  hideTraps(hidden: boolean): void;
  /** Stands this curve's sign up big, or the worst one's again. */
  raise(meeting: Meeting | null): void;
  /** Parts of the page that cover the map, so no name hides half under them. */
  covered: readonly Box[];
  /** Stops drawing while something else has the screen. */
  rest(resting: boolean): void;
  redraw(): void;
  /** Share of the land in view that has arrived. */
  readonly ready: number;
}

export const TILT = 47;
const FARTHEST = 4;
const CLOSEST = 17.2;
/** Farther out than this, a tap zooms in instead, because you can't tell the roads apart. */
const PICK_FROM = 11.5;
const FINGER = 24;
const MOUSE = 13;

export function createWinterMap(host: HTMLElement, options: MapOptions): WinterMap {
  const canvas = document.createElement('canvas');
  canvas.className = 'map-land';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', 'Winter map. Arrow keys move it, plus and minus zoom, and Enter picks the road in the middle.');
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(new Color().setRGB(0.91, 0.94, 0.975), 1);
  const chip = renderer.getContext().getParameter(renderer.getContext().getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? renderer.getContext().RENDERER) as string;
  const light = matchMedia('(pointer: coarse)').matches || /intel|swiftshader|llvmpipe|mali|adreno/i.test(chip);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const eye = new Eye();
  const scene = new Scene();
  scene.matrixAutoUpdate = false;
  const land = createLand(renderer, light, redraw);
  const ground = land.uniforms as Record<string, IUniform>;
  const labels = createLabels();
  const roads = createRoads(ground, redraw, (error) => isAway() && options.onTrouble(error as RoadError), () => labels.setSquares(roads.squares));
  /** Around its own road the page has all it needs, so a silent map server is nobody's problem there. */
  const isAway = () => Math.hypot(eye.pose.x - homeAt.x, eye.pose.y - homeAt.y) * eye.unit > 14_000;
  const homeAt = toUnits(options.home.at);
  // Far enough out that the page's own land fills the first picture.
  Object.assign(eye.pose, homeAt, { distance: 24_000 });
  const route = createRoute(ground);
  const traps = createTraps((meeting) => options.onTrap(meeting));
  scene.add(land.mesh, roads.group, route.group);
  const pin = document.createElement('div');
  pin.className = 'map-pin';
  const aimMark = document.createElement('div');
  aimMark.className = 'map-aim';
  host.append(canvas, labels.canvas, pin, aimMark, traps.element);

  let ratio = 1;
  let frame = 0;
  let last = 0;
  // Nothing is drawn or asked for until the page's own land is in.
  let resting = true;
  let names = 1;
  /** On the way into a curve or back out. The land is half flat then, so nobody may stop it there. */
  let diving = false;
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
    last = now;
    if (motion && !motion(now, dt)) {
      motion = null;
      settleFlight?.();
      settleFlight = null;
    }
    const moving = paint(now);
    if (motion || moving) redraw();
  }

  /** The patch of ground in view: its middle east and south of the spot looked at, its longer side, and its sides, in metres. */
  function reachOfView(): Reach {
    const spots = [[0, 0], [eye.width, 0], [0, eye.height], [eye.width, eye.height]].map(([x, y]) => eye.groundAt(x, y));
    const far = eye.pose.distance * 4;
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
    const reach = reachOfView();
    let moving = Math.abs(wanted - eye.ground) > eye.pose.distance * 0.0005;
    if (land.update(eye, now, reach)) moving = true;
    if (roads.update(eye, now, reach, ratio)) moving = true;
    if (route.update(eye, now, ratio)) moving = true;
    renderer.render(scene, eye.camera);
    traps.update(eye, land.heightAt, map.covered);
    labels.draw(eye, land.heightAt, [...map.covered, ...traps.boxes], names);
    if (pinned) {
      const at = { x: 0, y: 0, w: 0 };
      eye.toPage(pinned.x, pinned.y, land.heightAt(pinned.x, pinned.y), at);
      pin.style.transform = `translate(${at.x}px, ${at.y}px)`;
    }
    pin.classList.toggle('on', !!pinned);
    return moving;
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
  const clampZoom = (zoom: number) => Math.max(FARTHEST, Math.min(CLOSEST, zoom));

  function glide(dx: number, dy: number, zoom: number, x = eye.width / 2, y = eye.height / 2): void {
    let done = 0;
    const began = performance.now();
    const [mx, my] = [eye.width / 2, eye.height / 2];
    if (diving) return;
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

  const fingers = new Map<number, Point>();
  const keep = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    if (event.type === 'pointerdown' || fingers.has(event.pointerId)) fingers.set(event.pointerId, { x: event.clientX - box.left, y: event.clientY - box.top });
  };
  const middle = (): Point => {
    const all = [...fingers.values()];
    return { x: all.reduce((sum, p) => sum + p.x, 0) / all.length, y: all.reduce((sum, p) => sum + p.y, 0) / all.length };
  };
  canvas.addEventListener('pointerdown', keep);
  canvas.addEventListener('pointermove', keep);
  const lift = (event: PointerEvent) => fingers.delete(event.pointerId);
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);

  let pointer = 'mouse';
  let aimed = () => {};
  canvas.addEventListener('pointerdown', (event) => {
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
      if (!picking) pinned = null;
      canvas.style.cursor = 'grabbing';
      eye.drag(at.x - dx, at.y - dy, at.x, at.y);
      redraw();
    },
    zoom(change, x, y) {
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
  });

  new ResizeObserver(() => {
    const { width, height } = host.getBoundingClientRect();
    if (!width || !height) return;
    const before = eye.height;
    ratio = Math.min(light ? 1.75 : 2, devicePixelRatio || 1);
    if (before > 1) eye.pose.distance *= height / before;
    Object.assign(eye, { width, height });
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    labels.resize(width, height, ratio);
    if (!resting) paint(performance.now());
    redraw();
  }).observe(host);
  addEventListener('online', redraw);
  document.fonts?.load('750 16px "Overpass Variable"').then(() => {
    labels.resize(eye.width, eye.height, 0);
    labels.resize(eye.width, eye.height, ratio);
    redraw();
  }, () => {});

  const map: WinterMap = {
    canvas, eye,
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
    show(roads, grow = true) {
      pinned = null;
      route.show(roads, performance.now(), grow && !calm.matches);
      redraw();
    },
    mark(list, worst, bands) {
      route.mark(list, bands);
      traps.set(list, worst);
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
    fly(to, seconds, { flatten: flat = false, ease = gentle } = {}) {
      stop();
      const from = { ...eye.pose };
      const began = performance.now();
      const goingIn = flat && to.distance < from.distance;
      const duration = calm.matches ? 0.001 : seconds;
      return new Promise((resolve) => {
        settleFlight = resolve;
        motion = (now) => {
          const t = Math.min(1, Math.max(0, (now - began) / 1000 / duration));
          const eased = ease(t);
          eye.pose = flight(from, to, eased);
          if (flat) {
            diving = t < 1;
            land.mayAsk = roads.mayAsk = !diving && !goingIn;
            const near = goingIn ? eased : 1 - eased;
            names = Math.max(0, 1 - near * 2.4);
            // Up close the real road takes its place.
            route.fade(1 - Math.max(0, Math.min(1, (near - 0.76) / 0.16)));
            land.flatten(1 - Math.max(0, (near - 0.45) / 0.55) ** 1.5);
          }
          return t < 1;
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
    steer(run) {
      stop();
      motion = run && ((_now, dt) => run(dt));
      redraw();
    },
    pickAt,
    zoomBy: (change) => glide(0, 0, clampZoom(eye.zoom + change) - eye.zoom),
    land: land.real,
    hideTraps: (hidden) => traps.hide(hidden),
    raise(meeting) {
      traps.raise(meeting);
      redraw();
    },
    covered: [],
    rest(quiet) {
      resting = quiet;
      if (quiet) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else redraw();
    },
    redraw,
  };
  if (import.meta.env.DEV) Object.assign(window, { winterMap: map });
  return map;
}

