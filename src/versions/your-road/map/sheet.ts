/**
 * One level of the land: a block of map squares kept on the graphics chip as a height picture and a
 * finished, sunlit snow picture. Squares wrap around like a clock face, so moving the map only replaces
 * the squares that came into view.
 */
import {
  ClampToEdgeWrapping, DataTexture, FloatType, GLSL3, LinearFilter, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, RawShaderMaterial,
  RedFormat, RepeatWrapping, RGBAFormat, Scene, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { metresPerUnit, TILE_UNITS, toLatLon } from '../../../core/road/geo';
import { SIDE } from './heights';
import { bakeShader } from './snowShader';

export interface Square {
  heights: Float32Array;
  /** Water in red, woods in green. */
  cover: HTMLCanvasElement;
  /** The same picture as numbers, read when someone first asks. */
  pixels?: Uint8ClampedArray;
}

const FADE = 0.35;

export class Sheet {
  readonly heights: DataTexture;
  readonly shown: DataTexture;
  readonly picture: WebGLRenderTarget;
  zoom = -1;
  /** Top left square of the block. */
  column = 0;
  row = 0;

  private readonly slots: ({ key: string; arrived: number } | null)[];
  private readonly stale = new Set<number>();
  private readonly scratch = new DataTexture(new Float32Array(SIDE * SIDE), SIDE, SIDE, RedFormat, FloatType);
  private readonly cover: DataTexture;
  private readonly coverPixels: Uint8ClampedArray;
  private readonly scene = new Scene();
  private readonly lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly paint: RawShaderMaterial;
  private kept = new Map<string, Square>();
  private readonly found: { column: number; row: number; zoom: number; square?: Square } = { column: -1, row: -1, zoom: -1 };

  /** `across` is how many squares fit along each side, `detail` how many picture points each square gets. */
  constructor(private readonly renderer: WebGLRenderer, readonly across: number, readonly detail: number, private readonly coverSide: number) {
    const size = across * SIDE;
    this.heights = new DataTexture(new Float32Array(size * size), size, size, RedFormat, FloatType);
    this.heights.minFilter = this.heights.magFilter = NearestFilter;
    this.heights.needsUpdate = true;
    this.shown = new DataTexture(new Uint8Array(across * across * 4), across, across, RGBAFormat);
    this.shown.minFilter = this.shown.magFilter = NearestFilter;
    this.shown.needsUpdate = true;
    this.slots = Array.from({ length: across * across }, () => null);
    this.picture = new WebGLRenderTarget(across * detail, across * detail, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping });
    this.coverPixels = new Uint8ClampedArray(coverSide * coverSide * 4);
    this.cover = new DataTexture(this.coverPixels as unknown as Uint8Array, coverSide, coverSide, RGBAFormat);
    this.cover.minFilter = this.cover.magFilter = LinearFilter;
    this.cover.wrapS = this.cover.wrapT = ClampToEdgeWrapping;
    this.paint = new RawShaderMaterial({
      glslVersion: GLSL3, depthTest: false, depthWrite: false, ...bakeShader,
      uniforms: {
        uHeights: { value: this.heights }, uCover: { value: this.cover }, uSize: { value: size }, uSlot: { value: new Vector2() },
        uNear: { value: new Array(9).fill(0) }, uTexel: { value: 1 }, uPlace: { value: new Vector3() },
      },
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.paint);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  private slot(column: number, row: number): number {
    const n = this.across;
    return (((row % n) + n) % n) * n + (((column % n) + n) % n);
  }

  /** Aims the block at a new place or level. Squares that stay in view are kept. */
  aim(zoom: number, column: number, row: number): void {
    if (zoom === this.zoom && column === this.column && row === this.row) return;
    if (zoom !== this.zoom) {
      this.slots.fill(null);
      this.kept.clear();
      this.stale.clear();
    }
    Object.assign(this, { zoom, column, row });
    this.found.square = undefined;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot && !this.wanted().includes(slot.key)) {
        this.kept.delete(slot.key);
        this.slots[i] = null;
        this.stale.delete(i);
      }
    }
    this.mark();
  }

  /** Keys of every square this block should hold. */
  wanted(): string[] {
    const most = 2 ** this.zoom;
    return Array.from({ length: this.across ** 2 }, (_, i) => [this.column + (i % this.across), this.row + Math.floor(i / this.across)])
      .filter(([c, r]) => c >= 0 && r >= 0 && c < most && r < most)
      .map(([c, r]) => `${this.zoom}/${c}/${r}`);
  }

  has(key: string): boolean {
    return this.kept.has(key);
  }

  add(key: string, square: Square, now: number): void {
    const [zoom, column, row] = key.split('/').map(Number);
    if (zoom !== this.zoom || column < this.column || row < this.row || column >= this.column + this.across || row >= this.row + this.across) return;
    const i = this.slot(column, row);
    this.slots[i] = { key, arrived: now };
    this.kept.set(key, square);
    this.scratch.image.data = square.heights as unknown as Uint8Array;
    this.scratch.needsUpdate = true;
    const at = new Vector2((i % this.across) * SIDE, Math.floor(i / this.across) * SIDE);
    this.renderer.copyTextureToTexture(this.scratch, this.heights, null, at);
    // Shadows and slopes reach across the edge, so the neighbours need painting again too.
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (this.holds(column + dx, row + dy)) this.stale.add(this.slot(column + dx, row + dy));
  }

  private holds(column: number, row: number): boolean {
    return this.slots[this.slot(column, row)]?.key === `${this.zoom}/${column}/${row}`;
  }

  /** Paints up to `most` squares that need it. True when some are left, or one is still fading in. */
  work(now: number, most: number): boolean {
    let done = 0;
    for (const i of this.stale) {
      if (done++ >= most) break;
      this.stale.delete(i);
      const slot = this.slots[i];
      if (slot) this.bake(i, slot.key);
    }
    return this.mark(now) || this.stale.size > 0;
  }

  private bake(i: number, key: string): void {
    const [zoom, column, row] = key.split('/').map(Number);
    const { uniforms: u } = this.paint;
    const { renderer, detail, coverSide } = this;
    const pen = this.kept.get(key)!.cover.getContext('2d')!;
    this.coverPixels.set(pen.getImageData(0, 0, coverSide, coverSide).data);
    this.cover.needsUpdate = true;
    const size = TILE_UNITS * 2 ** (14 - zoom);
    u.uSlot.value.set(i % this.across, Math.floor(i / this.across));
    for (let k = 0; k < 9; k++) u.uNear.value[k] = this.holds(column + (k % 3) - 1, row + Math.floor(k / 3) - 1) ? 1 : 0;
    u.uTexel.value = (metresPerUnit(toLatLon({ x: 0, y: (row + 0.5) * size }).lat) * size) / SIDE;
    // Wraps well before the numbers get too big for the graphics chip to hold exactly.
    u.uPlace.value.set(column % 64, row % 64, zoom);
    const before = renderer.getRenderTarget();
    this.picture.viewport.set(u.uSlot.value.x * detail, u.uSlot.value.y * detail, detail, detail);
    renderer.setRenderTarget(this.picture);
    renderer.autoClear = false;
    renderer.render(this.scene, this.lens);
    renderer.autoClear = true;
    renderer.setRenderTarget(before);
  }

  /** Writes how far each square has faded in. */
  private mark(now = 0): boolean {
    const data = this.shown.image.data as Uint8Array;
    let changing = false;
    let dirty = false;
    this.slots.forEach((slot, i) => {
      // A square only shows once it has been painted.
      const part = !slot || (this.stale.has(i) && data[i * 4] === 0) ? 0 : Math.min(1, Math.max(0.004, (now - slot.arrived) / (FADE * 1000)));
      const value = slot && now === 0 ? data[i * 4] : Math.round(part * 255);
      if (part < 1 && slot) changing = true;
      if (data[i * 4] === value) return;
      data[i * 4] = value;
      dirty = true;
    });
    if (dirty) this.shown.needsUpdate = true;
    return changing;
  }

  /** Share of these squares that are here and painted. */
  ready(keys: readonly string[]): number {
    if (!keys.length) return 1;
    const data = this.shown.image.data as Uint8Array;
    return keys.filter((key) => {
      const [, column, row] = key.split('/').map(Number);
      return this.holds(column, row) && data[this.slot(column, row) * 4] === 255;
    }).length / keys.length;
  }

  /** The square at a place in this level's grid. Neighbouring questions nearly always land in the same one. */
  private squareAt(column: number, row: number): Square | undefined {
    const { found } = this;
    if (found.column !== column || found.row !== row || found.zoom !== this.zoom || !found.square) {
      Object.assign(found, { column, row, zoom: this.zoom, square: this.kept.get(`${this.zoom}/${column}/${row}`) });
    }
    return found.square;
  }

  /** How wooded a spot in map units is, from 0 to 1, or null where nothing is known yet. */
  woodsAt(x: number, y: number): number | null {
    const size = TILE_UNITS * 2 ** (14 - this.zoom);
    const [column, row] = [Math.floor(x / size), Math.floor(y / size)];
    const square = this.squareAt(column, row);
    if (!square) return null;
    const side = this.coverSide;
    square.pixels ??= square.cover.getContext('2d')!.getImageData(0, 0, side, side).data;
    return square.pixels[(Math.floor((y / size - row) * side) * side + Math.floor((x / size - column) * side)) * 4 + 1] / 255;
  }

  /** Height of the ground at a spot in map units, or null where there is none yet. */
  heightAt(x: number, y: number): number | null {
    const size = TILE_UNITS * 2 ** (14 - this.zoom);
    const [column, row] = [Math.floor(x / size), Math.floor(y / size)];
    const heights = this.squareAt(column, row)?.heights;
    if (!heights) return null;
    const [u, v] = [(x / size - column) * SIDE - 0.5, (y / size - row) * SIDE - 0.5];
    const [i, j] = [Math.max(0, Math.min(SIDE - 2, Math.floor(u))), Math.max(0, Math.min(SIDE - 2, Math.floor(v)))];
    const [fx, fy] = [Math.max(0, Math.min(1, u - i)), Math.max(0, Math.min(1, v - j))];
    const k = j * SIDE + i;
    const a = heights[k] + (heights[k + 1] - heights[k]) * fx;
    const b = heights[k + SIDE] + (heights[k + SIDE + 1] - heights[k + SIDE]) * fx;
    return a + (b - a) * fy;
  }

  dispose(): void {
    for (const texture of [this.heights, this.shown, this.cover, this.scratch]) texture.dispose();
    this.picture.dispose();
    this.paint.dispose();
  }
}
