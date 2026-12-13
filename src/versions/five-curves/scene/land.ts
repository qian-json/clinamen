import { BufferAttribute, BufferGeometry, Mesh, PlaneGeometry } from 'three';
import { inkIndex } from './inks';
import { clamp, dice, smooth, type Finished, type Line } from './line';
import type { Shade } from './shade';

/** Metres between points of the snow fields, and how far they reach past the road. */
const GRID = 5, REACH = 180;
/** Farther from the road than this, in metres, it makes no difference how far. */
const FAR = 40;

/**
 * Snow fields that roll beside the road: one smooth surface with one hard line between light and shade. Comes in
 * steps, so it can be made between pictures without anybody noticing.
 */
export function* makeLand(line: Line, shade: Shade, seed: number, relief: number, sea: boolean) {
  const { road } = line;
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < road.n; i += 4) {
    x0 = Math.min(x0, road.x[i]);
    x1 = Math.max(x1, road.x[i]);
    y0 = Math.min(y0, road.y[i]);
    y1 = Math.max(y1, road.y[i]);
  }
  x0 -= REACH; y0 -= REACH; x1 += REACH; y1 += REACH;
  const across = Math.ceil((x1 - x0) / GRID) + 1, down = Math.ceil((y1 - y0) / GRID) + 1;

  // Distance to the road, stamped along it out to where the land stops caring. The line carries on past both ends.
  const away = new Float32Array(across * down).fill(FAR * FAR);
  const reach = Math.ceil(FAR / GRID), spot = { x: 0, y: 0, psi: 0 };
  for (let s = -200; s < line.length + 200; s += 4) {
    line.at(s, 0, spot);
    const ci = Math.round((spot.x - x0) / GRID), cj = Math.round((spot.y - y0) / GRID);
    for (let j = Math.max(0, cj - reach); j <= Math.min(down - 1, cj + reach); j++) {
      const dy = y0 + j * GRID - spot.y;
      for (let i = Math.max(0, ci - reach); i <= Math.min(across - 1, ci + reach); i++) {
        const dx = x0 + i * GRID - spot.x, d = dx * dx + dy * dy, k = j * across + i;
        if (d < away[k]) away[k] = d;
      }
    }
  }
  for (let k = 0; k < away.length; k++) away[k] = Math.sqrt(away[k]);
  yield;

  const roll = dice(seed), waves = Array.from({ length: 7 }, (_, i) => {
    const size = 22 + i * 11 + roll() * 12, a = roll() * Math.PI * 2;
    return { x: Math.cos(a) / size, y: Math.sin(a) / size, at: roll() * 6.3, tall: size * 0.032 };
  });
  const bump = (x: number, y: number): number => {
    let sum = 0;
    for (const w of waves) sum += Math.sin(x * w.x * 6.28 + y * w.y * 6.28 + w.at + Math.sin(y * w.x * 3 + w.at)) * w.tall;
    return sum;
  };
  const awayAt = (x: number, y: number): number => {
    const i = clamp((x - x0) / GRID, 0, across - 1.001), j = clamp((y - y0) / GRID, 0, down - 1.001), a = Math.floor(i), b = Math.floor(j), k = b * across + a;
    const top = away[k] + (away[k + 1] - away[k]) * (i - a), bottom = away[k + across] + (away[k + across + 1] - away[k + across]) * (i - a);
    return top + (bottom - top) * (j - b);
  };
  const height = (x: number, y: number, d: number): number => {
    if (d < 8) return -0.4;
    const rim = Math.min(x - x0, x1 - x, y - y0, y1 - y);
    return -0.4 + smooth(8, 34, d) * smooth(0, 60, rim) * relief * Math.max(-0.2, 3.2 + bump(x, y));
  };

  const places = new Float32Array(across * down * 3), index = new Uint32Array((across - 1) * (down - 1) * 6);
  for (let j = 0, k = 0, t = 0; j < down; j++) {
    if (j % 40 === 39) yield;
    for (let i = 0; i < across; i++, k++) {
      const x = x0 + i * GRID, y = y0 + j * GRID;
      places[k * 3] = x;
      places[k * 3 + 1] = height(x, y, away[k]);
      places[k * 3 + 2] = -y;
      if (i === across - 1 || j === down - 1) continue;
      for (const corner of [k, k + 1, k + across, k + 1, k + across + 1, k + across]) index[t++] = corner;
    }
  }
  yield;
  const shape = new BufferGeometry().setAttribute('position', new BufferAttribute(places, 3)).setIndex(new BufferAttribute(index, 1));
  shape.computeVertexNormals();
  yield;

  const snow = inkIndex('snow'), dim = inkIndex('snowShade');
  const material = shade.material({
    vertex: /* glsl */ `
      uniform vec2 uTreeTop;
      varying vec3 vAt, vFace;
      void main() {
        vAt = position;
        vFace = normal;
        // A hill close to a low camera ducks too, so it never covers a number in the sky.
        float most = cameraPosition.y + length(position.xz - cameraPosition.xz) * uTreeTop.x * 0.6;
        vAt.y = mix(vAt.y, min(vAt.y, most), uTreeTop.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
      }`,
    fragment: /* glsl */ `
      varying vec3 vAt, vFace;
      void main() {
        float facing = dot(normalize(vFace), uSun) / uSun.y;
        gl_FragColor = vec4(printed(${snow}, ${dim}, edge(0.62, facing) * sunReaches(vAt), vAt), 1.0);
      }`,
  });
  const fields = new Mesh(shape, material);
  fields.frustumCulled = false;

  // Flat land to the horizon. A coast leaves it out, and the water shows instead.
  const plain = new Mesh(new PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, -0.55, -(y0 + y1) / 2), material);
  plain.frustumCulled = false;
  plain.visible = !sea;
  return {
    meshes: [fields, plain],
    height: (x: number, y: number) => height(x, y, awayAt(x, y)),
    awayAt,
    dispose() {
      shape.dispose();
      plain.geometry.dispose();
      material.dispose();
    },
  };
}
export type Land = Finished<typeof makeLand>;
