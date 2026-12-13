/** Draws the map. Each tile's shapes are built once and reused, so moving around stays cheap. */
import { DEEP_ZOOM, TILE_UNITS, type Point } from '../geo';
import { ROAD_KINDS, type MapTile, type RoadKind, type RoadLine } from '../tiles';
import type { Camera } from './camera';
import type { MapLook } from './look';

interface Label {
  x: number;
  y: number;
  angle: number;
  /** Length of road the name can sit on, in map units. Zero for towns. */
  room: number;
  text: string;
  /** Lower goes first. */
  order: number;
}

export interface TileShapes {
  tile: MapTile;
  /** Top left corner and size, in map units. */
  x: number;
  y: number;
  size: number;
  water: Path2D;
  woods: Path2D;
  streams: Path2D;
  roads: Map<RoadKind, Path2D>;
  labels: Label[];
}

export interface Overlay {
  hover: Int32Array | null;
  route: Point[];
  curves: { path: Point[]; chosen: boolean }[];
  /** The picked road's name. It isn't written on the map, because the line would run through it. */
  routeName: string;
  /** Where you tapped, while the road there is loading. */
  pin: Point | null;
  /** Shown while the keyboard is driving, to say what Enter would pick. */
  crosshair: boolean;
}

/** Width in pixels at zoom 14, and the zoom where each kind of road first shows. */
const WIDTH: Record<RoadKind, number> = { motorway: 4.6, trunk: 4.2, primary: 3.6, secondary: 3, tertiary: 2.5, minor: 1.9, service: 0.8 };
const FROM_ZOOM: Record<RoadKind, number> = { motorway: 0, trunk: 0, primary: 7, secondary: 9, tertiary: 11, minor: 12.5, service: 14.5 };
const BIG: readonly RoadKind[] = ['motorway', 'trunk', 'primary'];

export const shownAt = (kind: RoadKind, zoom: number) => zoom >= FROM_ZOOM[kind];

/** Roads get wider as you zoom in, a little slower than the map itself. */
const roadWidth = (kind: RoadKind, zoom: number) => WIDTH[kind] * 2 ** ((zoom - 14) * (zoom > 14 ? 0.72 : 0.36));

function trace(path: Path2D, line: ArrayLike<number>, x: number, y: number): void {
  path.moveTo(line[0] - x, line[1] - y);
  for (let i = 2; i < line.length; i += 2) path.lineTo(line[i] - x, line[i + 1] - y);
}

/** Looks for the longest nearly straight part of a road, because that's where its name reads best. */
function labelSpot(points: Int32Array): Omit<Label, 'text' | 'order'> | null {
  let best: Omit<Label, 'text' | 'order'> | null = null;
  for (let i = 0; i + 3 < points.length; ) {
    const heading = Math.atan2(points[i + 3] - points[i + 1], points[i + 2] - points[i]);
    let j = i + 2;
    while (j + 3 < points.length) {
      const next = Math.atan2(points[j + 3] - points[j + 1], points[j + 2] - points[j]);
      if (Math.cos(next - heading) < 0.965) break;
      j += 2;
    }
    const [dx, dy] = [points[j] - points[i], points[j + 1] - points[i + 1]];
    const room = Math.hypot(dx, dy);
    if (!best || room > best.room) {
      let angle = Math.atan2(dy, dx);
      if (Math.abs(angle) > Math.PI / 2) angle -= Math.sign(angle) * Math.PI;
      best = { x: points[i] + dx / 2, y: points[i + 1] + dy / 2, angle, room };
    }
    i = j;
  }
  return best;
}

export function shapeTile(tile: MapTile): TileShapes {
  const size = TILE_UNITS * 2 ** (DEEP_ZOOM - tile.zoom);
  const [x, y] = [tile.column * size, tile.row * size];
  const shapes: TileShapes = { tile, x, y, size, water: new Path2D(), woods: new Path2D(), streams: new Path2D(), roads: new Map(), labels: [] };
  for (const area of tile.water) for (const ring of area) trace(shapes.water, ring, x, y);
  for (const area of tile.woods) for (const ring of area) trace(shapes.woods, ring, x, y);
  for (const line of tile.streams) trace(shapes.streams, line, x, y);
  const named = new Map<string, Label>();
  for (const road of tile.roads) {
    let path = shapes.roads.get(road.kind);
    if (!path) shapes.roads.set(road.kind, (path = new Path2D()));
    trace(path, road.points, x, y);
    const text = road.name || road.refs[0];
    if (!text || road.link) continue;
    const spot = labelSpot(road.points);
    const old = named.get(text);
    if (spot && (!old || spot.room > old.room)) named.set(text, { ...spot, text, order: 1000 + ROAD_KINDS.indexOf(road.kind) * 100 });
  }
  shapes.labels = [...named.values(), ...tile.places.map((p) => ({ x: p.x, y: p.y, angle: 0, room: 0, text: p.name, order: p.rank }))];
  return shapes;
}

export class Painter {
  private readonly pen: CanvasRenderingContext2D;
  private readonly widths = new Map<string, number>();

  constructor(canvas: HTMLCanvasElement, public look: MapLook) {
    this.pen = canvas.getContext('2d', { alpha: false })!;
  }

  /** A new font needs its words measured again. */
  setLook(look: MapLook): void {
    this.look = look;
    this.widths.clear();
  }

  draw(camera: Camera, ratio: number, tiles: readonly TileShapes[], standIns: readonly { shapes: TileShapes; over: Box }[], overlay: Overlay): void {
    const { pen, look } = this;
    const { zoom } = camera;
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.fillStyle = look.land;
    pen.fillRect(0, 0, camera.width, camera.height);
    pen.lineCap = pen.lineJoin = 'round';

    for (const { shapes, over } of standIns) {
      pen.save();
      this.moveTo(camera, ratio, over.x, over.y);
      pen.beginPath();
      pen.rect(0, 0, over.size, over.size);
      pen.clip();
      this.ground(camera, ratio, shapes);
      this.roads(camera, ratio, [shapes]);
      pen.restore();
    }
    for (const shapes of tiles) this.ground(camera, ratio, shapes);
    this.roads(camera, ratio, tiles);

    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    const thick = Math.max(4, roadWidth('secondary', zoom) + 1);
    if (overlay.hover) this.line(camera, flatPoints(overlay.hover), look.hover, thick);
    if (overlay.route.length) {
      this.line(camera, overlay.route, look.halo, thick + 4);
      this.line(camera, overlay.route, look.route, thick);
    }
    for (const curve of overlay.curves) if (!curve.chosen) this.line(camera, curve.path, look.curve, thick);
    for (const curve of overlay.curves) {
      if (!curve.chosen) continue;
      this.line(camera, curve.path, look.halo, thick + 9);
      this.line(camera, curve.path, look.chosen, thick + 4);
    }
    this.labels(camera, [...tiles, ...standIns.map((s) => s.shapes)], overlay.routeName);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (overlay.pin) this.pin(camera.toScreen(overlay.pin));
    if (overlay.crosshair) this.crosshair(camera.width / 2, camera.height / 2);
  }

  private moveTo(camera: Camera, ratio: number, x: number, y: number): void {
    const at = camera.toScreen({ x, y });
    const scale = camera.scale * ratio;
    this.pen.setTransform(scale, 0, 0, scale, at.x * ratio, at.y * ratio);
  }

  private ground(camera: Camera, ratio: number, shapes: TileShapes): void {
    const { pen, look } = this;
    this.moveTo(camera, ratio, shapes.x, shapes.y);
    pen.fillStyle = look.wood;
    pen.fill(shapes.woods, 'evenodd');
    pen.fillStyle = look.water;
    pen.fill(shapes.water, 'evenodd');
    if (camera.zoom < 12) return;
    pen.strokeStyle = look.water;
    pen.lineWidth = 1.2 / camera.scale;
    pen.stroke(shapes.streams);
  }

  private roads(camera: Camera, ratio: number, tiles: readonly TileShapes[]): void {
    const { pen, look } = this;
    const kinds = ROAD_KINDS.filter((kind) => shownAt(kind, camera.zoom)).reverse();
    for (const edge of [true, false]) {
      for (const kind of kinds) {
        const width = roadWidth(kind, camera.zoom);
        // Thin roads on a far view would be all edge, so they get one plain colour.
        const thin = width < 2.2;
        if (edge && thin) continue;
        pen.strokeStyle = edge ? look.roadEdge : thin ? look.thinRoad : BIG.includes(kind) ? look.bigRoad : look.road;
        pen.lineWidth = (width + (edge ? 1.8 : 0)) / camera.scale;
        for (const shapes of tiles) {
          const path = shapes.roads.get(kind);
          if (!path) continue;
          this.moveTo(camera, ratio, shapes.x, shapes.y);
          pen.stroke(path);
        }
      }
    }
  }

  private line(camera: Camera, points: readonly Point[], colour: string, width: number): void {
    if (points.length < 2) return;
    const { pen } = this;
    pen.beginPath();
    for (const point of points) {
      const { x, y } = camera.toScreen(point);
      pen.lineTo(x, y);
    }
    pen.strokeStyle = colour;
    pen.lineWidth = width;
    pen.stroke();
  }

  private labels(camera: Camera, tiles: readonly TileShapes[], skip: string): void {
    const { pen, look } = this;
    const taken: [number, number, number, number][] = [];
    const used = new Map<string, Point[]>();
    const all = tiles.flatMap((t) => t.labels).sort((a, b) => a.order - b.order);
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.strokeStyle = look.halo;
    pen.fillStyle = look.text;
    for (const label of all) {
      const town = label.room === 0;
      const at = camera.toScreen(label);
      if (label.text === skip || at.x < 0 || at.y < 0 || at.x > camera.width || at.y > camera.height) continue;
      if (town ? label.order >= 500 && camera.zoom < 12 : camera.zoom < 13) continue;
      const font = town ? `600 ${label.order < 300 ? 15 : 13}px ${look.font}` : `500 12px ${look.font}`;
      const key = font + label.text;
      pen.font = font;
      let width = this.widths.get(key);
      if (width === undefined) this.widths.set(key, (width = pen.measureText(label.text).width));
      if (!town && label.room * camera.scale < width + 8) continue;
      // The same street shows up in every tile it crosses. Once per stretch of screen is enough.
      const others = used.get(label.text) ?? [];
      if (others.some((o) => Math.hypot(o.x - at.x, o.y - at.y) < (town ? 1e4 : 320))) continue;
      const half = [Math.abs(Math.cos(label.angle)) * (width / 2) + 9, Math.abs(Math.sin(label.angle)) * (width / 2) + 9];
      const box: [number, number, number, number] = [at.x - half[0], at.y - half[1], at.x + half[0], at.y + half[1]];
      if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      used.set(label.text, [...others, at]);
      pen.save();
      pen.translate(at.x, at.y);
      pen.rotate(label.angle);
      pen.lineWidth = 3.5;
      pen.strokeText(label.text, 0, 0);
      pen.fillText(label.text, 0, 0);
      pen.restore();
    }
  }

  private pin({ x, y }: Point): void {
    const { pen, look } = this;
    pen.beginPath();
    pen.arc(x, y, 7, 0, 2 * Math.PI);
    pen.fillStyle = look.route;
    pen.strokeStyle = look.halo;
    pen.lineWidth = 3;
    pen.fill();
    pen.stroke();
  }

  private crosshair(x: number, y: number): void {
    const { pen, look } = this;
    for (const [colour, width] of [[look.halo, 5], [look.route, 2]] as const) {
      pen.beginPath();
      pen.arc(x, y, 14, 0, 2 * Math.PI);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        pen.moveTo(x + dx * 8, y + dy * 8);
        pen.lineTo(x + dx * 22, y + dy * 22);
      }
      pen.strokeStyle = colour;
      pen.lineWidth = width;
      pen.stroke();
    }
  }
}

export interface Box {
  x: number;
  y: number;
  size: number;
}

function flatPoints(line: RoadLine['points']): Point[] {
  return Array.from({ length: line.length / 2 }, (_, i) => ({ x: line[i * 2], y: line[i * 2 + 1] }));
}
