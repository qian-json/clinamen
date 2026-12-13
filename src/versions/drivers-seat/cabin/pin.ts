import { Vector3, type Object3D, type PerspectiveCamera } from 'three';

/** A point in the car, in page pixels. */
export function onPage(point: Object3D, camera: PerspectiveCamera, width: number, height: number, out: { x: number; y: number }): void {
  at.setFromMatrixPosition(point.matrixWorld).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  out.x = (at.x * 0.5 + 0.5) * width;
  out.y = (0.5 - at.y * 0.5) * height;
}
const at = new Vector3();

/**
 * Bolts a piece of the page onto four corners in the car, in perspective, so real text and real buttons can
 * sit on the dashboard and lean with it.
 */
export function pinTo(element: HTMLElement, width: number, height: number, corners: readonly { x: number; y: number }[]): void {
  const [a, b, c, d] = corners;
  // The classic square-to-quad mapping, from Heckbert's 1989 thesis.
  const dx1 = b.x - c.x, dx2 = d.x - c.x, sx = a.x - b.x + c.x - d.x;
  const dy1 = b.y - c.y, dy2 = d.y - c.y, sy = a.y - b.y + c.y - d.y;
  const all = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / all, h = (dx1 * sy - sx * dy1) / all;
  const m = [
    (b.x - a.x + g * b.x) / width, (b.y - a.y + g * b.y) / width, 0, g / width,
    (d.x - a.x + h * d.x) / height, (d.y - a.y + h * d.y) / height, 0, h / height,
    0, 0, 1, 0, a.x, a.y, 0, 1,
  ];
  element.style.transform = `matrix3d(${m.map((v) => v.toFixed(7)).join()})`;
}
