/**
 * The camera. Every view is the same five numbers, a point to look at and where to stand around it, so any
 * view can turn into any other in one smooth move.
 */
import { PerspectiveCamera, Vector3 } from 'three';

export interface View {
  /** What the camera looks at. */
  at: Vector3;
  /** Compass direction it looks in, seen from above, and how steeply down. Radians. */
  turn: number;
  tilt: number;
  far: number;
  /** Height of the picture, in degrees. */
  wide: number;
  /** Moves the subject off the middle, in shares of the picture: to the right, and up. */
  aside: number;
  above: number;
}

export const copyView = (v: View): View => ({ ...v, at: v.at.clone() });

/** From one view to another. Distance goes by ratio, so a long way in feels as even as a short one. */
export function mixViews(a: View, b: View, t: number, out: View): View {
  const turn = Math.atan2(Math.sin(b.turn - a.turn), Math.cos(b.turn - a.turn));
  out.at.lerpVectors(a.at, b.at, t);
  out.turn = a.turn + turn * t;
  out.tilt = a.tilt + (b.tilt - a.tilt) * t;
  out.far = a.far * (b.far / a.far) ** t;
  out.wide = a.wide + (b.wide - a.wide) * t;
  out.aside = a.aside + (b.aside - a.aside) * t;
  out.above = a.above + (b.above - a.above) * t;
  return out;
}

/** `part` is the piece of the picture to draw, in its own pixels, when it's printed bit by bit. */
export function aim(camera: PerspectiveCamera, v: View, width: number, height: number, part = { x: 0, y: 0, width, height }): void {
  const flat = Math.cos(v.tilt) * v.far;
  camera.position.set(v.at.x - Math.cos(v.turn) * flat, v.at.y + Math.sin(v.tilt) * v.far, v.at.z + Math.sin(v.turn) * flat);
  camera.lookAt(v.at);
  camera.fov = v.wide;
  camera.aspect = width / height;
  camera.setViewOffset(width, height, part.x - v.aside * width, part.y + v.above * height, part.width, part.height);
  camera.updateMatrixWorld();
}
