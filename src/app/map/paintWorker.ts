/** Paints off the page: what lies on a square of the map, and where the woods are around a road. The first picture takes tens of milliseconds, and a big one longer. */
import { paintAreas, paintCover, type AreasJob, type CoverJob } from './paint';

let pen: OffscreenCanvasRenderingContext2D | null = null;
const port = self as unknown as { onmessage: ((event: MessageEvent<{ id: number; cover?: { size: number; job: CoverJob }; areas?: AreasJob }>) => void) | null; postMessage(message: unknown, transfer?: Transferable[]): void };
port.onmessage = ({ data: { id, cover, areas } }) => {
  try {
    let data: Uint8Array | Uint8ClampedArray;
    if (cover) {
      pen ??= new OffscreenCanvas(cover.size, cover.size).getContext('2d', { willReadFrequently: true })!;
      data = paintCover(pen, cover.size, cover.job);
    } else {
      data = paintAreas(new OffscreenCanvas(areas!.width, areas!.height).getContext('2d', { willReadFrequently: true })!, areas!);
    }
    port.postMessage({ id, data }, [data.buffer]);
  } catch {
    port.postMessage({ id, data: null });
  }
};
