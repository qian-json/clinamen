/** Turns a picture file into its points off the page: reading a big one back takes tens of milliseconds. */
const port = self as unknown as { onmessage: ((event: MessageEvent<{ id: number; picture: Blob; size: number }>) => void) | null; postMessage(message: unknown, transfer?: Transferable[]): void };
port.onmessage = async ({ data: { id, picture, size } }) => {
  try {
    const bitmap = await createImageBitmap(picture, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const pen = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { data } = pen.getImageData(0, 0, size, size);
    port.postMessage({ id, data }, [data.buffer]);
  } catch {
    port.postMessage({ id, data: null });
  }
};
