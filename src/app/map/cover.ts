/** What lies on one square of the map: water, woods, houses and fields, as one small picture with a channel for each. */
import { TILE_UNITS } from '../../core/road/geo';
import { fetchBytes } from '../../core/road/net';
import { loadTile, type MapTile } from '../../core/road/tiles';
import { readTile } from '../../core/road/vectorTile';
import { COVER } from './sheet';

/** What the map calls it, and how much of it counts. A third of the woods is a tree here and there. */
const WOODS: Record<string, number> = { forest: 1, orchard: 0.5, scrub: 0.42, park: 0.36, cemetery: 0.34, golf_course: 0.3, recreation_ground: 0.26 };
const HOUSES: Record<string, number> = { residential: 1, retail: 1, commercial: 1, industrial: 0.9, garages: 0.9, farmyard: 0.6 };
const FIELDS: Record<string, number> = { farmland: 1, vineyard: 1, orchard: 0.6, greenhouse_horticulture: 1 };

/** Closed lines, in the square's own steps. */
interface Area { rings: readonly ArrayLike<number>[]; much: number }
type Areas = readonly Area[];

let pen: CanvasRenderingContext2D | null = null;

function paint(water: Areas, woods: Areas, houses: Areas, fields: Areas, extent: number, left = 0, top = 0): Uint8Array {
  pen ??= Object.assign(document.createElement('canvas'), { width: COVER, height: COVER }).getContext('2d', { willReadFrequently: true })!;
  const to = pen;
  const scale = COVER / extent;
  const draw = (areas: Areas, colour: (much: number) => string) => {
    for (const { rings, much } of areas) {
      to.fillStyle = colour(Math.round(much * 255));
      to.beginPath();
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i += 2) to[i ? 'lineTo' : 'moveTo']((ring[i] - left) * scale, (ring[i + 1] - top) * scale);
        to.closePath();
      }
      to.fill('evenodd');
    }
  };
  const start = () => {
    to.globalCompositeOperation = 'source-over';
    to.fillStyle = '#000';
    to.fillRect(0, 0, COVER, COVER);
    to.globalCompositeOperation = 'lighter';
  };
  start();
  draw(water, (n) => `rgb(${n} 0 0)`);
  draw(woods, (n) => `rgb(0 ${n} 0)`);
  draw(houses, (n) => `rgb(0 0 ${n})`);
  const out = new Uint8Array(to.getImageData(0, 0, COVER, COVER).data);
  // See-through points lose their colour on a canvas, so the last channel is painted by itself.
  let last: Uint8ClampedArray | null = null;
  if (fields.length) {
    start();
    draw(fields, (n) => `rgb(${n} 0 0)`);
    last = to.getImageData(0, 0, COVER, COVER).data;
  }
  for (let i = 3; i < out.length; i += 4) out[i] = last ? last[i - 3] : 0;
  return out;
}

/** From a square that's already unpacked. It only knows water and woods. */
export function coverOf(tile: MapTile): Uint8Array {
  const size = TILE_UNITS * 2 ** (14 - tile.zoom);
  const all = (areas: readonly Int32Array[][]): Areas => areas.map((rings) => ({ rings, much: 1 }));
  return paint(all(tile.water), all(tile.woods), [], [], size, tile.column * size, tile.row * size);
}

/** From the map server, with houses and fields too. Without it, whatever the spare server knows. */
export async function loadCover(zoom: number, column: number, row: number): Promise<Uint8Array> {
  try {
    const bytes = await fetchBytes(`https://tiles.versatiles.org/tiles/osm-vector/${zoom}/${column}/${row}`, { tries: 1 });
    const layers = readTile(bytes, ['water_polygons', 'ocean', 'land']);
    const areas = (name: string, kinds?: Record<string, number>): Areas => (layers[name]?.features ?? []).flatMap(({ kind, parts, tags }) => {
      const much = kinds ? kinds[String(tags.kind)] ?? 0 : 1;
      return kind === 3 && much ? [{ rings: parts, much }] : [];
    });
    const extent = (layers.land ?? layers.water_polygons ?? layers.ocean)?.extent ?? TILE_UNITS;
    return paint([...areas('water_polygons'), ...areas('ocean')], areas('land', WOODS), areas('land', HOUSES), areas('land', FIELDS), extent);
  } catch {
    return loadTile(zoom, column, row).then(coverOf, () => new Uint8Array(COVER * COVER * 4));
  }
}
