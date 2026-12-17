/** Paints off the page where the browser can, and on the page where it can't: the same pictures either way. */
import { paintAreas, paintCover, type AreasJob, type CoverJob } from './paint';

/** Null once it turns out the browser can't. */
let painter: Worker | null | undefined;
const painting = new Map<number, (data: Uint8Array | Uint8ClampedArray | null) => void>();
let asked = 0;
let pen: CanvasRenderingContext2D | null = null;

/** Starts the painter, so it's there by the time the first picture needs it. */
export function wakePainter(): Worker | null {
  if (painter === undefined) {
    try {
      painter = typeof OffscreenCanvas === 'function' ? new Worker(new URL('./paintWorker.ts', import.meta.url), { type: 'module' }) : null;
    } catch {
      painter = null;
    }
    if (painter) {
      painter.onmessage = ({ data }: MessageEvent<{ id: number; data: Uint8Array | Uint8ClampedArray | null }>) => {
        painting.get(data.id)?.(data.data);
        painting.delete(data.id);
      };
      painter.onerror = () => {
        painter = null;
        for (const done of painting.values()) done(null);
        painting.clear();
      };
    }
  }
  return painter;
}

async function offPage(message: { cover?: { size: number; job: CoverJob }; areas?: AreasJob }): Promise<Uint8Array | Uint8ClampedArray | null> {
  const worker = wakePainter();
  if (!worker) return null;
  const id = ++asked;
  return new Promise((done) => {
    painting.set(id, done);
    worker.postMessage({ id, ...message });
  });
}

/** What lies on one square of the map, `size` points a side. */
export async function paintedCover(size: number, job: CoverJob): Promise<Uint8Array> {
  const data = await offPage({ cover: { size, job } });
  if (data) return data as Uint8Array;
  pen ??= Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d', { willReadFrequently: true })!;
  return paintCover(pen, size, job);
}

/** Shapes filled in, as the picture's points. */
export async function paintedAreas(job: AreasJob): Promise<Uint8ClampedArray> {
  const data = await offPage({ areas: job });
  if (data) return data as Uint8ClampedArray;
  return paintAreas(Object.assign(document.createElement('canvas'), { width: job.width, height: job.height }).getContext('2d', { willReadFrequently: true })!, job);
}
