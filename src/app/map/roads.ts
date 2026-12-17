/** Every road in view, square by square. A new level of detail only replaces the old one once it's all here. */
import { Group, type BufferGeometry, type IUniform, type RawShaderMaterial, type Vector3 } from 'three';
import { TILE_UNITS } from '../../core/road/geo';
import { loadTile, ROAD_KINDS, type MapTile, type RoadLine } from '../../core/road/tiles';
import type { Eye } from './eye';
import type { Reach } from './land';
import { colours, rgba, squareStrokes, strokeMaterial, strokes } from './lines';
import { ROADS } from './roadColours';

/** Width in pixels at zoom 14, real width in metres, and the zoom where each kind first shows. */
const KINDS: Record<(typeof ROAD_KINDS)[number], { pixels: number; metres: number; from: number }> = {
  motorway: { pixels: 6, metres: 11, from: 0 },
  trunk: { pixels: 5.2, metres: 9, from: 0 },
  primary: { pixels: 4.6, metres: 8, from: 6.5 },
  secondary: { pixels: 3.8, metres: 7.5, from: 8.5 },
  tertiary: { pixels: 3.1, metres: 7, from: 10.5 },
  minor: { pixels: 2.1, metres: 6, from: 12.3 },
  service: { pixels: 1.1, metres: 3.5, from: 14.4 },
};
export const shownFrom = (kind: RoadLine['kind']) => KINDS[kind].from;

interface Laid {
  tile: MapTile;
  shapes: BufferGeometry[];
  edge: RawShaderMaterial;
  face: RawShaderMaterial;
  group: Group;
  arrived: number;
}

const EDGE = colours((id) => rgba(ROADS[id].edge));
const FACES = Object.fromEntries(ROAD_KINDS.map((kind) => [kind, colours((id) => rgba(ROADS[id][kind]))])) as Record<RoadLine['kind'], ReturnType<typeof colours>>;
const FADE = 260;

export interface Roads {
  readonly group: Group;
  /** The squares being shown, for names and for finding what was tapped. */
  readonly squares: readonly MapTile[];
  /** False while flying past, when squares would come too late to be seen. */
  mayAsk: boolean;
  stock(squares: readonly MapTile[]): void;
  update(eye: Eye, now: number, reach: Reach, ratio: number): boolean;
}

export function createRoads(ground: Record<string, IUniform>, changed: () => void, trouble: (error: Error) => void, newSquares: () => void): Roads {
  const group = new Group();
  const laid = new Map<string, Laid>();
  const stocked = new Map<string, MapTile>();
  const asked = new Map<string, number>();
  let level = -1;
  let squares: MapTile[] = [];
  let quiet = false;

  /** Squares that have come and wait to be laid. Laying one takes a few milliseconds, so each picture lays only a few. */
  const waiting = new Map<string, MapTile>();
  function lay(key: string, tile: MapTile): void {
    if (laid.has(key) || waiting.has(key)) return;
    waiting.set(key, tile);
    changed();
  }
  function layNow(key: string, tile: MapTile): void {
    const { all, small, big } = squareStrokes(tile);
    const edge = strokeMaterial(ground, ROAD_KINDS.map((kind) => ({ colour: EDGE, pixels: KINDS[kind].pixels })));
    const face = strokeMaterial(ground, ROAD_KINDS.map((kind) => ({ colour: FACES[kind], pixels: KINDS[kind].pixels })));
    const own = new Group();
    // Every edge first, then small roads, then big ones, over all the squares: where roads meet, their faces run together.
    own.add(strokes(all, edge, 1), strokes(small, face, 2), strokes(big, face, 3));
    own.visible = false;
    group.add(own);
    laid.set(key, { tile, shapes: [all, small, big], edge, face, group: own, arrived: performance.now() });
  }

  function want(key: string): void {
    if (laid.has(key)) return;
    const kept = stocked.get(key);
    if (kept) return lay(key, kept);
    if ((asked.get(key) ?? 0) > Date.now() || !layer.mayAsk) return;
    asked.set(key, Date.now() + 8000);
    const [zoom, column, row] = key.split('/').map(Number);
    loadTile(zoom, column, row).then(
      (tile) => {
        asked.delete(key);
        quiet = false;
        lay(key, tile);
      },
      (error: Error) => {
        setTimeout(changed, 8200);
        if (!quiet) trouble(error);
        quiet = true;
      },
    );
  }

  const layer: Roads = {
    group, mayAsk: false,
    get squares() {
      return squares;
    },
    stock(tiles) {
      for (const tile of tiles) stocked.set(`${tile.zoom}/${tile.column}/${tile.row}`, tile);
      changed();
    },
    update(eye, now, reach, ratio) {
      const ideal = Math.max(2, Math.min(14, Math.floor(eye.zoom - (eye.width > 1700 ? 1.15 : 0.95))));
      const [x, y, half, deep] = [eye.pose.x + reach.x / eye.unit, eye.pose.y + reach.y / eye.unit, reach.across / eye.unit / 2, reach.deep / eye.unit / 2];
      const inView = (zoom: number): string[] => {
        const size = TILE_UNITS * 2 ** (14 - zoom);
        const keys: string[] = [];
        for (let c = Math.floor((x - half) / size); c <= Math.floor((x + half) / size); c++) {
          for (let r = Math.floor((y - deep) / size); r <= Math.floor((y + deep) / size); r++) {
            if (c < 0 || r < 0 || c >= 2 ** zoom || r >= 2 ** zoom) continue;
            const [east, south] = [((c + 0.5) * size - eye.pose.x) * eye.unit, ((r + 0.5) * size - eye.pose.y) * eye.unit];
            if (eye.sees(east, south, size * eye.unit)) keys.push(`${zoom}/${c}/${r}`);
          }
        }
        return keys;
      };
      // The squares that came with the page are good enough one level further out.
      const finer = inView(ideal + 1);
      const fromStock = finer.every((key) => stocked.has(key));
      const zoom = fromStock ? ideal + 1 : ideal;
      const keys = fromStock ? finer : inView(ideal);
      // With nothing on screen yet, start from stock even if finer squares are on their way.
      if (level < 0 && !fromStock) inView(ideal - 1).filter((key) => stocked.has(key)).forEach(want);
      keys.forEach(want);
      // The squares in view first, then any others, within a few milliseconds a picture. At least one always goes.
      const began = performance.now();
      for (const key of [...keys.filter((k) => waiting.has(k)), ...waiting.keys()]) {
        const tile = waiting.get(key);
        if (!tile) continue;
        waiting.delete(key);
        if (!laid.has(key)) layNow(key, tile);
        if (performance.now() - began > 5) break;
      }
      const here = keys.filter((key) => laid.has(key));
      if (zoom !== level && (here.length === keys.length || ![...laid.values()].some((l) => l.tile.zoom === level))) {
        level = here.length || ![...laid.values()].some((l) => l.tile.zoom === zoom - 1) ? zoom : zoom - 1;
        for (const key of here) laid.get(key)!.arrived = now;
      }

      let moving = waiting.size > 0;
      const wider = 2 ** ((eye.zoom - 14) * (eye.zoom > 14 ? 0.62 : 0.3));
      const shown: MapTile[] = [];
      for (const [key, square] of laid) {
        const { tile } = square;
        const span = TILE_UNITS * 2 ** (14 - tile.zoom);
        const [left, top] = [tile.column * span, tile.row * span];
        const near = left < x + half && left + span > x - half && top < y + half && top + span > y - half;
        const visible = tile.zoom === level && near;
        square.group.visible = visible;
        if (!visible) {
          if (tile.zoom !== level || laid.size > 70) {
            if (tile.zoom === zoom) continue;
            square.shapes.forEach((shape) => shape.dispose());
            square.edge.dispose();
            square.face.dispose();
            group.remove(square.group);
            laid.delete(key);
          }
          continue;
        }
        shown.push(tile);
        const alpha = Math.min(1, Math.max(0.01, (now - square.arrived) / FADE));
        if (alpha < 1) moving = true;
        for (const [material, extra] of [[square.edge, 2.6], [square.face, 0]] as const) {
          const u = material.uniforms;
          (u.uFrom.value as Vector3).set((left - eye.pose.x) * eye.unit, (top - eye.pose.y) * eye.unit, eye.unit);
          u.uScreen.value.set(eye.width * ratio, eye.height * ratio);
          u.uNear.value = eye.camera.near * 1.05;
          // Up close the ground mesh is coarse, so roads need to float a little higher over it.
          u.uBias.value = eye.zoom > 15 ? 0.93 : 0.985;
          u.uAlpha.value = alpha;
          ROAD_KINDS.forEach((kind, i) => {
            const { pixels, metres, from } = KINDS[kind];
            const part = Math.min(1, Math.max(0, (eye.zoom - from) * 2.5));
            u.uWidths.value[i] = part ? (pixels * wider * (0.5 + part / 2) + (pixels * wider > 2.4 ? extra : 0)) * ratio : 0;
            u.uMetres.value[i] = part ? metres + (extra ? 2 : 0) : 0;
          });
        }
      }
      if (shown.length !== squares.length || shown.some((tile) => !squares.includes(tile))) {
        squares = shown;
        newSquares();
      }
      return moving;
    },
  };
  return layer;
}
