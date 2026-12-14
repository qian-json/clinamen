/**
 * The soft dark patch a car has under it even on a grey day. It is one blend: darkest at the four
 * tyre patches, lighter under the floor, and gone just past the edge of the body.
 */
import { DataTexture, LinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { SIZES } from './sizes';
import type { Measures } from './types';

/** Size of the patch on the ground in metres, and how far behind the car's origin its middle is. */
export const shadowSize = ({ nose, tail, width }: Measures) => ({ long: nose - tail + 0.9, wide: width + 0.85, back: -(nose + tail) / 2 });
/** The same for the suv. */
export const SHADOW = shadowSize(SIZES.suv);
const FLOOR = 0.66, TYRE = 0.72;

/** 1 well inside half a width, 0 well outside, easing over `blur` metres. */
function soft(v: number, half: number, blur: number) {
  const t = Math.min(1, Math.max(0, (half + blur / 2 - Math.abs(v)) / blur));
  return t * t * t * (t * (6 * t - 15) + 10);
}

/** How dark the ground is at a spot in the car's frame, 0 to 1. */
function darkness({ nose, tail, width, axles, track, tyre }: Measures, x: number, y: number) {
  // The floor rises at both ends and the sides tuck in, so light creeps in from every side.
  let light = 1 - FLOOR * soft(x - (nose + tail) / 2, (nose - tail) / 2 - 0.25, 1.15) * soft(y, width / 2 - 0.185, 0.78);
  for (const axle of axles) for (const side of [-track, track]) {
    const far = Math.hypot(x - axle, (y - side) * 1.25);
    light *= 1 - TYRE * Math.exp(-((far / (tyre * 0.68)) ** 2));
  }
  return 1 - light;
}

/** White with the shade in alpha, so it can be tinted. The car points along the texture's u. */
export function contactShadowTexture(width = 160, car = SIZES.suv): DataTexture {
  const { long, wide, back } = shadowSize(car), height = Math.round((width * wide) / long), data = new Uint8Array(width * height * 4).fill(255);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const x = ((i + 0.5) / width - 0.5) * long - back, y = ((j + 0.5) / height - 0.5) * wide;
    data[(j * width + i) * 4 + 3] = Math.round(255 * darkness(car, x, y));
  }
  const map = new DataTexture(data, width, height);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** The patch as a mesh lying on the ground at the car's origin. */
export function contactShadow(car = SIZES.suv) {
  const { long, wide, back } = shadowSize(car), map = contactShadowTexture(160, car);
  const material = new MeshBasicMaterial({
    map, color: 0x05070a, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const geometry = new PlaneGeometry(long, wide).rotateX(-Math.PI / 2).translate(-back, 0.006, 0);
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = -1;
  return {
    mesh,
    dispose() {
      mesh.removeFromParent();
      map.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
