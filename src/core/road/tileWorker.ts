/** Unpacks map squares off the page. Reading one takes tens of milliseconds, and a town search asks for nine at once. */
import { unpackTile, type MapTile } from './tiles';

export interface TileJob { id: number; bytes: Uint8Array; zoom: number; column: number; row: number }
export type TileDone = { id: number; tile: MapTile } | { id: number; error: string };

/** Every list of numbers in a square, to hand over rather than copy. */
export function buffersOf({ roads, water, streams, woods }: MapTile): ArrayBuffer[] {
  const all = new Set<ArrayBuffer>();
  for (const list of [roads.map(({ points }) => points), ...water, ...woods, streams]) for (const numbers of list) all.add(numbers.buffer as ArrayBuffer);
  return [...all];
}

const port = self as unknown as { onmessage: ((event: MessageEvent<TileJob>) => void) | null; postMessage(message: TileDone, transfer: Transferable[]): void };
port.onmessage = ({ data: { id, bytes, zoom, column, row } }) => {
  try {
    const tile = unpackTile(bytes, zoom, column, row);
    port.postMessage({ id, tile }, buffersOf(tile));
  } catch (error) {
    port.postMessage({ id, error: error instanceof Error ? error.message : String(error) }, []);
  }
};
