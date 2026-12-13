import type { Curve } from '../game/curves';
import { distance, speed, surface } from '../game/words';
import { drawStrips, type Strip } from './strips';

const FACE = '"Archivo Variable", "Arial Narrow", sans-serif';
export const WIDE = 1080, TALL = 1350;

export function sheetOf(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const paper = document.createElement('canvas');
  paper.width = WIDE;
  paper.height = TALL;
  return [paper, paper.getContext('2d')!];
}

/** Writes lines no wider than the space, and says where the next line would go. */
export function write(pen: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, px: number, style = '900 extra-condensed', leading = 1): number {
  pen.font = `${style} ${px}px ${FACE}`;
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && pen.measureText(next).width > width) {
      pen.fillText(line, x, y);
      y += px * leading;
      line = word;
    } else line = next;
  }
  pen.fillText(line, x, y);
  return y + px * leading;
}

/** The five strips as a poster. */
export async function resultPoster(strips: Strip[], headline: string, friend: string): Promise<Blob> {
  await document.fonts.ready;
  const [paper, pen] = sheetOf(), { colours } = strips[0].curve.poster;
  drawStrips(pen, 0, 0, WIDE, 950, strips, 2, friend);
  pen.fillStyle = colours.paper;
  pen.fillRect(0, 950, WIDE, TALL - 950);
  pen.fillStyle = colours.text;
  const next = write(pen, headline, 54, 1028, WIDE - 108, 62, '900 extra-condensed', 1);
  write(pen, 'Five winter curves, one press each. The numbers on the road say how far before the bend a real driver has to start.', 56, next, WIDE - 112, 29, '600 normal', 1.28);
  write(pen, 'Already crashed. Road shapes © OpenStreetMap contributors. Model results.', 56, TALL - 34, WIDE - 112, 22, '600 normal');
  return blobOf(paper);
}

/** Height of the picture on a road's poster. It's as wide as the poster. */
export const ROAD_PICTURE = 890;

/** One road as a travel poster: its own picture, and the spot to be slowing down by. `mapped` roads owe their shape to somebody. */
export async function roadPoster(picture: HTMLCanvasElement, curve: Curve, far: number, mapped: boolean): Promise<Blob> {
  await document.fonts.ready;
  const [paper, pen] = sheetOf(), { colours } = curve.poster, high = ROAD_PICTURE;
  pen.drawImage(picture, 0, 0);
  pen.fillStyle = colours.paper;
  pen.fillRect(0, high, WIDE, TALL - high);
  pen.fillStyle = colours.text;
  let y = write(pen, curve.full, 54, high + 74, WIDE - 108, 46, '800 semi-condensed', 1.05);
  y = write(pen, `Start slowing ${distance(far)} before the curve.`, 54, y + 52, WIDE - 108, 106, '900 extra-condensed', 0.92);
  write(pen, `At ${speed(curve.setup.speed)} on ${surface(curve.setup.grip).toLowerCase()}. That leaves a moment to react and room for steady braking. It’s a model’s limit, so sooner is better.`, 56, y - 30, WIDE - 112, 29, '600 normal', 1.25);
  write(pen, mapped ? 'Already crashed. Road shape © OpenStreetMap contributors.' : 'Already crashed.', 56, TALL - 34, WIDE - 112, 22, '600 normal');
  return blobOf(paper);
}

export const blobOf = (paper: HTMLCanvasElement): Promise<Blob> =>
  new Promise((done, fail) => paper.toBlob((blob) => (blob ? done(blob) : fail(new Error('The picture could not be made.'))), 'image/png'));

export function download(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

/** The phone's own share menu where there is one, the clipboard everywhere else. Says what happened. */
export async function send(text: string, url: string): Promise<'shared' | 'copied' | 'failed' | 'stopped'> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ text, url });
      return 'shared';
    } catch (problem) {
      if ((problem as Error).name === 'AbortError') return 'stopped';
    }
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}
