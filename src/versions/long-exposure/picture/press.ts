/** Prints the picture far bigger than any screen, a square piece at a time, so it fits in an ordinary graphics chip. */
import { HalfFloatType, LinearFilter, Vector2, Vector4, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer } from 'three';
import { aim, type View } from './eye';
import type { Film } from './film';

/** Pixels along one side of a piece, and across the small picture the glow comes from. */
const PIECE = 1500, GLOW = 1500;

export interface Press {
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  film: Film;
  view: View;
  /** Size of the picture on the page, so lines come out as thick on paper as they look there. */
  width: number;
  height: number;
  settle(pixels: Vector2, ratio: number): void;
  paint(to: WebGLRenderTarget): void;
}

/** Each finished piece is handed over with its place from the top left. */
export type Piece = (part: ImageData, x: number, y: number) => void;

/** Gives back the view it printed. */
export async function print({ renderer, camera, film, view, width: across, height: shown, settle, paint }: Press, width: number, height: number, piece: Piece): Promise<View> {
  // Paper is wider than a phone, so a phone's picture is cropped closer. And nothing has to make room for words.
  const crop = Math.min(1, (across / shown / (width / height)) ** 0.8), wide = (2 * Math.atan(Math.tan((view.wide * Math.PI) / 360) * crop) * 180) / Math.PI;
  const framed = { ...view, at: view.at.clone(), wide, aside: 0, above: view.above * 0.4 }, whole = new Vector2(width, height), tile = new Vector2();
  const light = new WebGLRenderTarget(PIECE, PIECE, { type: HalfFloatType, samples: 4, minFilter: LinearFilter, magFilter: LinearFilter });
  const paper = new WebGLRenderTarget(PIECE, PIECE, { depthBuffer: false });
  const upsideDown = new Uint8ClampedArray(PIECE * PIECE * 4), row = PIECE * 4;
  try {
    // The glow reaches from one piece into the next, so it's worked out once for the whole.
    tile.set(GLOW, Math.round((GLOW * height) / width));
    light.setSize(tile.x, tile.y);
    aim(camera, framed, tile.x, tile.y);
    settle(tile, tile.y / shown);
    paint(light);
    film.glow(light.texture, tile.x, tile.y);

    light.setSize(PIECE, PIECE);
    tile.set(PIECE, PIECE);
    for (let y = 0; y < height; y += PIECE) {
      for (let x = 0; x < width; x += PIECE) {
        // Let the page breathe between pieces.
        await new Promise((done) => setTimeout(done));
        aim(camera, framed, width, height, { x, y, width: PIECE, height: PIECE });
        settle(tile, height / shown);
        paint(light);
        film.develop(light.texture, paper, whole, new Vector4(x / width, 1 - (y + PIECE) / height, PIECE / width, PIECE / height));
        await renderer.readRenderTargetPixelsAsync(paper, 0, 0, PIECE, PIECE, upsideDown);
        const part = new ImageData(Math.min(PIECE, width - x), Math.min(PIECE, height - y));
        for (let line = 0; line < part.height; line++) {
          const from = (PIECE - 1 - line) * row;
          part.data.set(upsideDown.subarray(from, from + part.width * 4), line * part.width * 4);
        }
        piece(part, x, y);
      }
    }
    return framed;
  } finally {
    light.dispose();
    paper.dispose();
  }
}
