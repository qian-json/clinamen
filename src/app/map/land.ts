/** The land under the map: two levels of detail, the finer one fading in over the coarser one. */
import { BufferAttribute, BufferGeometry, GLSL3, Mesh, RawShaderMaterial, Vector2, Vector3, Vector4, type IUniform, type WebGLRenderer } from 'three';
import { TILE_UNITS } from '../../core/road/geo';
import type { MapTile } from '../../core/road/tiles';
import { coverOf, loadCover } from './cover';
import { wakePainter } from './painter';
import type { Eye } from './eye';
import { DEEPEST, loadHeights, SIDE } from './heights';
import { Sheet, type Square } from './sheet';
import { groundShader } from './landShader';

/** Points along each side of the ground mesh. */
const MESH = { fine: 320, light: 200 };
/** How much taller mountains are drawn than they are. */
const LIFT = 1.25;

/** The patch of ground in view, in metres: its middle from the spot looked at, its longer side, and both sides. */
export interface Reach { x: number; y: number; width: number; across: number; deep: number }

export interface Land {
  readonly mesh: Mesh;
  /** The numbers every other layer needs to sit on the ground. Shared objects, so they're always current. */
  readonly uniforms: Record<string, { value: unknown }>;
  /** Toward the sun, on the flat: east and south. */
  readonly sun: IUniform<Vector2>;
  /** Share of the squares in view that are ready, 0 to 1. */
  readonly ready: number;
  /** Squares kept with the page, so they never need the network. */
  stock(heights: Map<string, Float32Array>, squares: readonly MapTile[]): void;
  /** Brings everything up to date with the eye. True while something is still changing. */
  update(eye: Eye, now: number, reach: Reach): boolean;
  /** Metres above the sea, or null where the land hasn't arrived. */
  realHeight(x: number, y: number): number | null;
  /** Height as drawn, in metres. */
  heightAt(x: number, y: number): number;
  /** False while flying past, when squares would come too late to be seen. */
  mayAsk: boolean;
  /** 1 is the land as it is, 0 is flat. */
  flatten(lift: number): void;
}

/** About where trees stop growing, in metres. High near the equator and down to the sea in the far north. */
const treeline = (lat: number): number => Math.max(0, Math.min(4000, 3500 - (Math.abs(lat) - 40) * 115));

export function createLand(renderer: WebGLRenderer, light: boolean, season: Record<string, IUniform>, changed: () => void): Land {
  const across = light ? 5 : 6;
  const make = () => new Sheet(renderer, across, light ? 256 : 512);
  let [under, over] = [make(), make()];
  const stocked = new Map<string, Square>();
  wakePainter();
  /** Squares that came with the page and haven't been needed yet. What lies on them is painted when they are. */
  const unpainted = new Map<string, { heights: Float32Array; tile: MapTile; painting?: boolean }>();
  /** Painting one takes a few milliseconds, so a picture paints only this many. */
  const PAINTS = 2;
  let stockZoom = -1;
  const asked = new Map<string, number>();
  let base: number | null = null;
  /** Height to draw land at until it arrives: that of the spot being looked at, so it never towers over the rest. */
  let blank = 0;
  let ready = 0;
  let scale = 1;
  let [facing, lately, still] = [NaN, 0, 0];

  const uniforms: Record<string, { value: unknown }> = {
    uHeights0: { value: null }, uHeights1: { value: null }, uShown0: { value: null }, uShown1: { value: null },
    uPicture0: { value: null }, uPicture1: { value: null }, uCover0: { value: null }, uCover1: { value: null },
    uBlock0: { value: new Vector4() }, uBlock1: { value: new Vector4() }, uCorner0: { value: new Vector3() }, uCorner1: { value: new Vector3() },
    uBase: { value: 0 }, uBlank: { value: 0 }, uLift: { value: LIFT }, uDistance: { value: 1 },
  };
  const sun = { value: new Vector2(-0.82, -0.57).normalize() };
  const own = {
    uSun: sun,
    uGrid: { value: new Vector3() }, uTrees: { value: new Vector4(40, 0, 1, 1) }, uTreeHome: { value: new Vector2() }, uFacing: { value: new Vector2(1, 0) }, uLevel: { value: new Vector2(1, 0) }, uHome: { value: new Vector2() },
    uTreeline: { value: 3500 }, uEye: { value: new Vector3() },
  };

  const side = light ? MESH.light : MESH.fine;
  const mesh = new Mesh(flatGrid(side), new RawShaderMaterial({ glslVersion: GLSL3, ...groundShader, uniforms: { ...season, ...uniforms, ...own } }));
  mesh.frustumCulled = false;

  /** Squares of a sheet that can be seen. `part` of 1 is the whole view, less is only the middle of it. */
  function inView(sheet: Sheet, eye: Eye, reach: Reach, part: number): string[] {
    const size = TILE_UNITS * 2 ** (14 - sheet.zoom);
    const metres = size * eye.unit;
    return sheet.wanted().filter((key) => {
      const [, column, row] = key.split('/').map(Number);
      const [x, y] = [((column + 0.5) * size - eye.pose.x) * eye.unit - reach.x, ((row + 0.5) * size - eye.pose.y) * eye.unit - reach.y];
      if (Math.abs(x) > (reach.across * part + metres) / 2 || Math.abs(y) > (reach.deep * part + metres) / 2) return false;
      return eye.sees(x + reach.x, y + reach.y, metres);
    });
  }

  function ask(sheet: Sheet, seen: readonly string[]): void {
    let painted = 0;
    for (const key of seen) {
      if (sheet.has(key)) continue;
      const waiting = unpainted.get(key);
      if (waiting) {
        // Painted off the page. It's there for a picture soon after.
        if (waiting.painting) continue;
        if (painted++ >= PAINTS) {
          changed();
          continue;
        }
        waiting.painting = true;
        void coverOf(waiting.tile).then((cover) => {
          if (unpainted.get(key) === waiting) unpainted.delete(key);
          stocked.set(key, { heights: waiting.heights, cover });
          changed();
        });
        continue;
      }
      const kept = stocked.get(key);
      if (kept) {
        sheet.add(key, kept, performance.now());
        continue;
      }
      if ((asked.get(key) ?? 0) > Date.now() || !land.mayAsk || navigator.onLine === false) continue;
      // Asked for now. If it fails, leave the server alone for a while.
      asked.set(key, Date.now() + 15_000);
      const [zoom, column, row] = key.split('/').map(Number);
      Promise.all([loadHeights(zoom, column, row), loadCover(zoom, column, row)]).then(
        ([heights, cover]) => {
          asked.delete(key);
          const square = { heights, cover };
          for (const each of [under, over]) if (each.zoom === zoom) each.add(key, square, performance.now());
          changed();
        },
        () => setTimeout(changed, 15_500),
      );
    }
  }

  const keyAt = ({ pose }: Eye, zoom: number) => {
    const size = TILE_UNITS * 2 ** (14 - zoom);
    return `${zoom}/${Math.floor(pose.x / size)}/${Math.floor(pose.y / size)}`;
  };

  function tell(sheet: Sheet, i: 0 | 1, eye: Eye): void {
    const size = TILE_UNITS * 2 ** (14 - sheet.zoom);
    const perMetre = SIDE / (size * eye.unit);
    uniforms[`uHeights${i}`].value = sheet.heights;
    uniforms[`uShown${i}`].value = sheet.shown;
    uniforms[`uPicture${i}`].value = sheet.light.texture;
    uniforms[`uCover${i}`].value = sheet.cover;
    (uniforms[`uBlock${i}`].value as Vector4).set((eye.pose.x / size - sheet.column) * SIDE, (eye.pose.y / size - sheet.row) * SIDE, perMetre, across * SIDE);
    const wrap = (n: number) => ((n % across) + across) % across;
    (uniforms[`uCorner${i}`].value as Vector3).set(wrap(sheet.column), wrap(sheet.row), across);
  }

  const land: Land = {
    mesh, uniforms, sun, mayAsk: false,
    get ready() {
      return ready;
    },
    stock(heights, squares) {
      for (const tile of squares) {
        const key = `${tile.zoom}/${tile.column}/${tile.row}`;
        const data = heights.get(key);
        if (data) unpainted.set(key, { heights: data, tile });
        stockZoom = tile.zoom;
      }
      changed();
    },
    update(eye, now, reach) {
      // Pick the finest level at which the block still covers the view.
      const squarePixels = Math.max(400, reach.width / eye.metresPerPixel / (across - 1));
      const ideal = Math.max(3, Math.min(DEEPEST, Math.floor(eye.zoom - Math.log2(squarePixels / 256))));
      const inStock = stocked.has(keyAt(eye, stockZoom)) || unpainted.has(keyAt(eye, stockZoom));
      // The squares that came with the page are good enough one level further out, and a good way in.
      const wanted = inStock && (ideal === stockZoom - 1 || (ideal > stockZoom && eye.zoom < 14.4)) ? stockZoom : ideal;
      if (over.zoom !== wanted && (over.zoom < 0 || wanted === stockZoom || Math.abs(eye.zoom - Math.log2(squarePixels / 256) - over.zoom - 0.5) > 0.85)) {
        if (ready > 0.5 || under.zoom < 0) [under, over] = [over, under];
        over.aim(wanted, -100, -100);
      }
      // While other squares are on their way, or can't come, stand on the ones that came with the page.
      if (inStock && ready < 1 && over.zoom !== stockZoom && under.zoom !== stockZoom) under.aim(stockZoom, -100, -100);
      for (const sheet of [over, under]) {
        if (sheet.zoom < 0) continue;
        const size = TILE_UNITS * 2 ** (14 - sheet.zoom);
        sheet.aim(sheet.zoom, Math.round((eye.pose.x + reach.x / eye.unit) / size - across / 2), Math.round((eye.pose.y + reach.y / eye.unit) / size - across / 2));
      }
      ask(over, inView(over, eye, reach, 1));
      if (under.zoom === stockZoom && under.zoom !== over.zoom) ask(under, inView(under, eye, reach, 1).filter((key) => stocked.has(key) || unpainted.has(key)));

      // Once there's land to see, one square a picture is plenty, so a moving map never waits for paint.
      const painting = over.work(now, light || ready > 0.5 ? 1 : 3);
      const fading = under.zoom >= 0 && under.work(now, 1);

      const size = TILE_UNITS * 2 ** (14 - over.zoom);
      ready = over.ready(inView(over, eye, reach, 0.6));

      tell(under.zoom >= 0 ? under : over, 0, eye);
      tell(over, 1, eye);
      const here = over.heightAt(eye.pose.x, eye.pose.y) ?? under.heightAt(eye.pose.x, eye.pose.y);
      if (here !== null) [blank, base] = [here, base ?? here];
      uniforms.uBase.value = base ?? 0;
      uniforms.uBlank.value = blank;
      uniforms.uDistance.value = eye.pose.distance;

      // The mesh keeps to a grid fixed on the land, so hills don't shimmer as it slides along.
      const texel = (size * eye.unit) / SIDE;
      const step = texel * 2 ** Math.ceil(Math.log2(reach.width / side / texel));
      const [gx, gy] = [(eye.pose.x * eye.unit) % step, (eye.pose.y * eye.unit) % step];
      own.uGrid.value.set(Math.round(reach.x / step) * step - gx, Math.round(reach.y / step) * step - gy, step);

      // Trees keep about the same size on screen. Two sizes blend, so zooming never makes them jump. Seen from a low angle the
      // ground is squeezed, so there the cells are taller.
      const tree = Math.log2(eye.metresPerPixel * 12);
      const whole = 2 ** Math.ceil(tree);
      // Once the view has turned, the rows do too. Nobody should see that, so the woods go soft for a moment.
      const { bearing, tilt } = eye.pose;
      if (Number.isNaN(facing)) facing = bearing;
      const steady = bearing === lately;
      lately = bearing;
      if (bearing === facing || !steady) still = Math.min(1, still + 0.1);
      else if ((still -= 0.2) <= 0) [facing, still] = [bearing, 0];
      own.uTrees.value.set(whole, 1 - (tree - Math.floor(tree) || 1), Math.max(0.3, Math.cos((tilt * Math.PI) / 180) * 1.2), still);
      const [cos, sin] = [Math.cos((facing * Math.PI) / 180), Math.sin((facing * Math.PI) / 180)];
      own.uFacing.value.set(cos, sin);
      const turned = ((bearing - facing) * Math.PI) / 180;
      own.uLevel.value.set(Math.cos(turned), Math.sin(turned) * own.uTrees.value.z).normalize();
      // Metres per unit change a little on the way north. Counted from here with a fixed size, the woods would slide sideways.
      if (Math.abs(eye.unit / scale - 1) > 0.04) scale = eye.unit;
      const [x, y] = [eye.pose.x * scale, eye.pose.y * scale];
      own.uTreeHome.value.set(((x * cos + y * sin) / whole) % 4096, ((y * cos - x * sin) / whole) % 4096);
      own.uHome.value.set(x % 65536, y % 65536);
      own.uTreeline.value = treeline(eye.lat);
      own.uEye.value.copy(eye.camera.position).setY(eye.camera.position.y - eye.ground);
      return painting || fading || still < 1 || facing !== bearing;
    },
    realHeight: (x, y) => over.heightAt(x, y) ?? under.heightAt(x, y),
    heightAt(x, y) {
      const real = land.realHeight(x, y) ?? blank;
      const from = base ?? 0;
      return from + (real - from) * (uniforms.uLift.value as number);
    },
    flatten(lift) {
      uniforms.uLift.value = lift * LIFT;
    },
  };
  return land;
}

/** A flat grid of `side` by `side` points, centred on 0, 0, one unit apart. */
function flatGrid(side: number): BufferGeometry {
  const points = new Float32Array(side * side * 3);
  for (let i = 0; i < side * side; i++) {
    points[i * 3] = (i % side) - side / 2;
    points[i * 3 + 1] = Math.floor(i / side) - side / 2;
  }
  const index = new Uint32Array((side - 1) ** 2 * 6);
  let at = 0;
  for (let j = 0; j < side - 1; j++) {
    for (let i = 0; i < side - 1; i++) {
      const a = j * side + i;
      index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], at);
      at += 6;
    }
  }
  const grid = new BufferGeometry();
  grid.setAttribute('position', new BufferAttribute(points, 3));
  grid.setIndex(new BufferAttribute(index, 1));
  return grid;
}
