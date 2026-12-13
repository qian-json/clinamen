/**
 * A small map for picking a road. Drag, pinch, scroll or use the arrow keys to move around, then tap a
 * road. It follows the road through every join, finds its curves, and marks the worst one.
 *
 * It fills whatever element you give it. Bring your own buttons, text and colours.
 */
import { DEEP_ZOOM, metresPerUnit, TILE_UNITS, toLatLon, toUnits, type LatLon, type Point } from '../geo';
import { RoadError, wasStopped } from '../net';
import { snapAll, type Snap } from '../network';
import { curveNearest, pickRoad, type PickedRoad, type PickOptions, type RoadCurve } from '../pick';
import { loadTile, MAP_CREDIT } from '../tiles';
import { Camera, CLOSEST, FARTHEST } from './camera';
import { listen } from './gestures';
import { SNOW_MAP, type MapLook } from './look';
import { Painter, shapeTile, shownAt, type Box, type Overlay, type TileShapes } from './painter';

export interface RoadMapOptions {
  centre: LatLon;
  zoom?: number;
  look?: Partial<MapLook>;
  /** Read out by screen readers. */
  label?: string;
  /** Passed along when a road is picked. */
  pick?: Omit<PickOptions, 'signal' | 'name' | 'within'>;
  /** A road was picked. `curve` is the worst trap near the tap, or undefined on a straight road. */
  onRoad?(road: PickedRoad, curve: RoadCurve | undefined): void;
  /** One of the marked curves was tapped. */
  onCurve?(curve: RoadCurve): void;
  /** True while a picked road is loading. */
  onBusy?(busy: boolean): void;
  /** The message on the error is written for people. */
  onTrouble?(error: RoadError): void;
  onMove?(centre: LatLon, zoom: number): void;
}

export interface RoadMap {
  readonly canvas: HTMLCanvasElement;
  readonly centre: LatLon;
  readonly zoom: number;
  /** Moves there, smoothly when it's close by. */
  goTo(at: LatLon, zoom?: number): void;
  zoomBy(change: number): void;
  /** Picks the road at a place, as if it had been tapped there. */
  pickAt(at: LatLon, within?: number): Promise<void>;
  /** Highlights one curve of the picked road. */
  choose(curve: RoadCurve): void;
  clear(): void;
  setLook(look: Partial<MapLook>): void;
  dispose(): void;
}

/** How far from a road a tap still counts, in pixels. */
const FINGER = 24;
const MOUSE = 12;
/** Farther out than this, a tap zooms in instead, because you can't tell the roads apart. */
const PICK_FROM = 12;

export function createRoadMap(host: HTMLElement, options: RoadMapOptions): RoadMap {
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', options.label ?? 'Map. Use the arrow keys to move, plus and minus to zoom, and Enter to pick the road in the middle.');
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab';
  const credit = makeCredit();
  const colourCredit = () => Object.assign(credit.style, { color: look.text, background: look.land });
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.append(canvas, credit);

  let look: MapLook = { ...SNOW_MAP, ...options.look };
  colourCredit();
  const camera = new Camera();
  camera.zoom = options.zoom ?? 14;
  camera.centre = options.centre;
  const painter = new Painter(canvas, look);
  const shapes = new Map<string, TileShapes>();
  const waiting = new Set<string>();
  const overlay: Overlay = { hover: null, route: [], routeName: '', curves: [], pin: null, crosshair: false };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let picked: PickedRoad | null = null;
  let chosen: RoadCurve | null = null;
  let picking: AbortController | null = null;
  let ratio = 1;
  let frame = 0;
  let disposed = false;
  let motion: ((now: number) => boolean) | null = null;
  let toldTrouble = false;

  const redraw = () => {
    if (!frame && !disposed) frame = requestAnimationFrame(tick);
  };

  function tick(now: number): void {
    frame = 0;
    if (motion) {
      if (motion(now)) redraw();
      else motion = null;
    }
    paint();
  }

  /** Which squares cover the view, and what to show for any that haven't arrived. */
  function paint(): void {
    const zoom = Math.max(2, Math.min(DEEP_ZOOM, Math.floor(camera.zoom) - 1));
    const size = TILE_UNITS * 2 ** (DEEP_ZOOM - zoom);
    const [from, to] = [camera.fromScreen(0, 0), camera.fromScreen(camera.width, camera.height)];
    const ready: TileShapes[] = [];
    const standIns: { shapes: TileShapes; over: Box }[] = [];
    for (let column = Math.max(0, Math.floor(from.x / size)); column <= Math.min(2 ** zoom - 1, Math.floor(to.x / size)); column++) {
      for (let row = Math.max(0, Math.floor(from.y / size)); row <= Math.min(2 ** zoom - 1, Math.floor(to.y / size)); row++) {
        const tile = shapes.get(`${zoom}/${column}/${row}`);
        if (tile) {
          ready.push(tile);
          continue;
        }
        want(zoom, column, row);
        for (let up = 1; up <= 5 && zoom - up >= 2; up++) {
          const parent = shapes.get(`${zoom - up}/${column >> up}/${row >> up}`);
          if (!parent) continue;
          standIns.push({ shapes: parent, over: { x: column * size, y: row * size, size } });
          break;
        }
        for (let child = 0; child < 4; child++) {
          const inner = shapes.get(`${zoom + 1}/${column * 2 + (child & 1)}/${row * 2 + (child >> 1)}`);
          if (inner) standIns.push({ shapes: inner, over: inner });
        }
      }
    }
    painter.draw(camera, ratio, ready, standIns, overlay);
    options.onMove?.(camera.centre, camera.zoom);
  }

  function want(zoom: number, column: number, row: number): void {
    const key = `${zoom}/${column}/${row}`;
    // While flying past, don't ask for every square on the way.
    if (waiting.has(key) || waiting.size > 24) return;
    waiting.add(key);
    loadTile(zoom, column, row).then(
      (tile) => {
        waiting.delete(key);
        toldTrouble = false;
        shapes.set(key, shapeTile(tile));
        if (shapes.size > 80) shapes.delete(shapes.keys().next().value!);
        redraw();
      },
      (error: RoadError) => {
        // Leave it marked as asked for a while, so a dead connection isn't hammered.
        setTimeout(() => {
          waiting.delete(key);
          redraw();
        }, 5000);
        if (!toldTrouble && !disposed) options.onTrouble?.(error);
        toldTrouble = true;
      },
    );
  }

  /** The road someone means when they point here, out of the ones they can see. */
  function roadAt(x: number, y: number, reach: number): Snap | undefined {
    const at = camera.fromScreen(x, y);
    const zoom = Math.max(2, Math.min(DEEP_ZOOM, Math.floor(camera.zoom) - 1));
    const size = TILE_UNITS * 2 ** (DEEP_ZOOM - zoom);
    const units = reach / camera.scale;
    const keys = new Set([-1, 1].flatMap((dx) => [-1, 1].map((dy) => `${zoom}/${Math.floor((at.x + dx * units) / size)}/${Math.floor((at.y + dy * units) / size)}`)));
    const lines = [...keys].flatMap((key) => shapes.get(key)?.tile.roads ?? []).filter((road) => shownAt(road.kind, camera.zoom));
    return snapAll(lines, at, units)[0];
  }

  function show(road: PickedRoad | null, curve: RoadCurve | null): void {
    picked = road;
    chosen = curve;
    overlay.route = road ? road.path.map(toUnits) : [];
    overlay.routeName = road ? road.name : '';
    overlay.pin = null;
    // A two-way road lists each curve once per direction. One mark is enough for both.
    overlay.curves = (road?.curves ?? []).filter((c) => c.forward || road!.oneWay || c === curve).map((c) => ({ path: c.path.map(toUnits), chosen: c === curve }));
    redraw();
  }

  function pinAt(at: LatLon | null): void {
    overlay.pin = at && toUnits(at);
    redraw();
  }

  async function pickAt(at: LatLon, within = 60, name?: string): Promise<void> {
    picking?.abort();
    const mine = (picking = new AbortController());
    options.onBusy?.(true);
    pinAt(at);
    try {
      const road = await pickRoad(at.lat, at.lon, { ...options.pick, within, name, signal: mine.signal });
      const curve = worstNear(road, at);
      show(road, curve ?? null);
      options.onRoad?.(road, curve);
    } catch (error) {
      // A newer pick has its own pin by now.
      if (picking === mine) pinAt(null);
      if (wasStopped(error)) return;
      options.onTrouble?.(error instanceof RoadError ? error : new RoadError('down'));
    } finally {
      if (picking === mine) {
        picking = null;
        options.onBusy?.(false);
      }
    }
  }

  /** What a tap here would do. Worked out when the finger lifts, and done once it's clear it wasn't a double tap. */
  function aim(x: number, y: number, reach: number): () => void {
    if (camera.zoom < PICK_FROM) return () => glide(0, 0, 2, x, y);
    const marked = picked && nearestMark(x, y, reach);
    if (marked) {
      return () => {
        api.choose(marked);
        options.onCurve?.(marked);
      };
    }
    const line = roadAt(x, y, reach);
    const at = toLatLon(line?.at ?? camera.fromScreen(x, y));
    const within = Math.max(15, reach * camera.metresPerPixel);
    pinAt(at);
    // Get a head start on the map square the pick will need. If it fails, the pick itself will say so.
    const { x: column, y: row } = toUnits(at);
    loadTile(DEEP_ZOOM, Math.floor(column / TILE_UNITS), Math.floor(row / TILE_UNITS)).catch(() => {});
    return () => void pickAt(at, within, line?.line.name || line?.line.refs[0]);
  }

  function nearestMark(x: number, y: number, reach: number): RoadCurve | undefined {
    const curve = curveNearest(picked!, toLatLon(camera.fromScreen(x, y)));
    if (!curve || (chosen && curve.at === chosen.at)) return undefined;
    const away = Math.min(...curve.path.map((p) => {
      const at = camera.toScreen(toUnits(p));
      return Math.hypot(at.x - x, at.y - y);
    }));
    return away <= reach ? curve : undefined;
  }

  /** Eases the view along. Used for keys, buttons and double taps. */
  function glide(dx: number, dy: number, zoom: number, x = camera.width / 2, y = camera.height / 2): void {
    if (calm.matches) {
      camera.pan(dx, dy);
      camera.zoomAt(zoom, x, y);
      return redraw();
    }
    const began = performance.now();
    let done = 0;
    motion = (now) => {
      const t = Math.min(1, Math.max(0, (now - began) / 260));
      const eased = 1 - (1 - t) ** 3;
      camera.pan(dx * (eased - done), dy * (eased - done));
      camera.zoomAt(zoom * (eased - done), x, y);
      done = eased;
      return t < 1;
    };
    redraw();
  }

  let lastPointer = 'mouse';
  let aimed = () => {};
  canvas.addEventListener('pointerdown', (event) => {
    lastPointer = event.pointerType;
    overlay.crosshair = false;
    redraw();
  });
  canvas.addEventListener('keydown', () => {
    overlay.crosshair = true;
    redraw();
  });
  canvas.addEventListener('blur', () => {
    overlay.crosshair = false;
    redraw();
  });

  const stopListening = listen(canvas, {
    hold: () => (motion = null),
    pan(dx, dy) {
      overlay.hover = null;
      // A tap that turned into a drag isn't picking anything.
      if (!picking) overlay.pin = null;
      canvas.style.cursor = 'grabbing';
      camera.pan(dx, dy);
      redraw();
    },
    zoom(change, x, y) {
      camera.zoomAt(change, x, y);
      redraw();
    },
    fling(vx, vy) {
      canvas.style.cursor = 'grab';
      if (calm.matches || Math.hypot(vx, vy) < 80) return;
      let last = performance.now();
      motion = (now) => {
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        camera.pan(vx * dt, vy * dt);
        const keep = Math.exp(-4.2 * dt);
        vx *= keep;
        vy *= keep;
        return Math.hypot(vx, vy) > 12;
      };
      redraw();
    },
    maybeTap: (x, y) => (aimed = aim(x, y, lastPointer === 'mouse' ? MOUSE : FINGER)),
    tap: () => aimed(),
    doubleTap(x, y) {
      // It means "closer", so forget the road under the first tap.
      pinAt(null);
      glide(0, 0, 1, x, y);
    },
    hover(x, y) {
      const road = camera.zoom >= PICK_FROM ? roadAt(x, y, MOUSE) : undefined;
      canvas.style.cursor = road ? 'pointer' : 'grab';
      if (overlay.hover === (road?.line.points ?? null)) return;
      overlay.hover = road?.line.points ?? null;
      redraw();
    },
    leave() {
      if (!overlay.hover) return;
      overlay.hover = null;
      redraw();
    },
    choose: () => aim(camera.width / 2, camera.height / 2, FINGER)(),
    nudge: (dx, dy, zoom) => glide(dx, dy, zoom),
  });

  const watcher = new ResizeObserver(() => {
    const box = host.getBoundingClientRect();
    if (!box.width || !box.height) return;
    ratio = Math.min(2, devicePixelRatio || 1);
    camera.width = box.width;
    camera.height = box.height;
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    // Paint now, or the resized canvas flashes empty for one frame.
    paint();
  });
  watcher.observe(host);

  const api: RoadMap = {
    canvas,
    get centre() {
      return camera.centre;
    },
    get zoom() {
      return camera.zoom;
    },
    goTo(at, zoom = camera.zoom) {
      const target = toUnits(at);
      const screen = camera.toScreen(target);
      const far = Math.hypot(screen.x - camera.width / 2, screen.y - camera.height / 2) > 2 * Math.max(camera.width, camera.height);
      const goal = Math.max(FARTHEST, Math.min(CLOSEST, zoom));
      if (far || calm.matches) {
        motion = null;
        camera.zoom = goal;
        camera.centre = at;
        return redraw();
      }
      const start: Point & { zoom: number } = { x: camera.x, y: camera.y, zoom: camera.zoom };
      const began = performance.now();
      motion = (now) => {
        const t = Math.min(1, Math.max(0, (now - began) / 550));
        const eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
        camera.zoom = start.zoom + (goal - start.zoom) * eased;
        camera.x = start.x + (target.x - start.x) * eased;
        camera.y = start.y + (target.y - start.y) * eased;
        return t < 1;
      };
      redraw();
    },
    zoomBy: (change) => glide(0, 0, change),
    pickAt: (at, within) => pickAt(at, within),
    choose: (curve) => show(picked, curve),
    clear() {
      picking?.abort();
      show(null, null);
    },
    setLook(change) {
      look = { ...look, ...change };
      painter.setLook(look);
      colourCredit();
      redraw();
    },
    dispose() {
      disposed = true;
      picking?.abort();
      cancelAnimationFrame(frame);
      stopListening();
      watcher.disconnect();
      canvas.remove();
      credit.remove();
    },
  };
  return api;
}

/** The worst trap within a short drive of the tap, or the worst on the whole stretch if none is close. */
function worstNear(road: PickedRoad, at: LatLon): RoadCurve | undefined {
  const here = toUnits(at);
  const reach = 450 / metresPerUnit(at.lat);
  const close = road.curves.find((curve) => {
    const there = toUnits(curve.at);
    return Math.hypot(there.x - here.x, there.y - here.y) < reach;
  });
  return close ?? road.curves[0];
}

/** Map data is free as long as its makers are credited on the map, so this always shows. */
function makeCredit(): HTMLElement {
  const credit = document.createElement('p');
  credit.className = 'road-map-credit';
  credit.style.cssText = 'position:absolute;right:0;bottom:0;margin:0;padding:3px 8px;font-size:11px;line-height:1.5';
  MAP_CREDIT.forEach(({ text, url }, i) => {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = text;
    link.style.color = 'inherit';
    if (i) credit.append(' ');
    credit.append(link);
  });
  return credit;
}
