/** The painting itself, on the page or off it: nothing here needs the page. */

/** Closed lines, in the square's own steps. */
export interface Area { rings: readonly ArrayLike<number>[]; much: number }
export type Areas = readonly Area[];

/** What there is to paint on one square, and how big the square is in its own steps. */
export interface CoverJob { water: Areas; woods: Areas; houses: Areas; fields: Areas; extent: number; left: number; top: number }

type Pen = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Paints a square `size` points a side: water in red, woods in green, houses in blue and fields in alpha. */
export function paintCover(to: Pen, size: number, { water, woods, houses, fields, extent, left, top }: CoverJob): Uint8Array {
  const scale = size / extent;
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
    to.fillRect(0, 0, size, size);
    to.globalCompositeOperation = 'lighter';
  };
  start();
  draw(water, (n) => `rgb(${n} 0 0)`);
  draw(woods, (n) => `rgb(0 ${n} 0)`);
  draw(houses, (n) => `rgb(0 0 ${n})`);
  const out = new Uint8Array(to.getImageData(0, 0, size, size).data);
  // See-through points lose their colour on a canvas, so the last channel is painted by itself.
  let last: Uint8ClampedArray | null = null;
  if (fields.length) {
    start();
    draw(fields, (n) => `rgb(${n} 0 0)`);
    last = to.getImageData(0, 0, size, size).data;
  }
  for (let i = 3; i < out.length; i += 4) out[i] = last ? last[i - 3] : 0;
  return out;
}

/** Shapes to fill in a colour, each with its holes: lines of x and y in the picture's own points. */
export interface AreasJob { width: number; height: number; layers: readonly { colour: string; areas: readonly (readonly Float64Array[])[] }[] }

/** Fills them in, one colour over the other, and gives back the picture's points. */
export function paintAreas(pen: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, { width, height, layers }: AreasJob): Uint8ClampedArray {
  for (const { colour, areas } of layers) {
    pen.fillStyle = colour;
    for (const rings of areas) {
      pen.beginPath();
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i += 2) pen[i ? 'lineTo' : 'moveTo'](ring[i], ring[i + 1]);
        pen.closePath();
      }
      // A ring inside another is a hole.
      pen.fill('evenodd');
    }
  }
  return pen.getImageData(0, 0, width, height).data;
}
