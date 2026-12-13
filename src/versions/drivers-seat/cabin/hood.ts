import { Group, Mesh, MeshStandardMaterial } from 'three';
import type { Layout } from './layout';
import { sheet, through } from './shapes';

/** What you see of the car past the glass: the hood in its dark blue, and the snow packed along the foot of the windshield. */
export function makeHood({ horizon, dashTop, focal }: Layout): Group {
  const group = new Group();
  // How far below the horizon the dash starts, as a slope down from your eyes. The hood rises to a little over half of that.
  const edge = (dashTop - horizon) / focal, middle = 0.38;
  const side = through([[1.2, 1.02], [1.4, 0.8], [1.7, 0.655], [2, 0.59], [2.25, 0.565], [2.4, 0.565], [2.5, 0.6], [2.56, 0.75], [2.58, 1.1]]);
  const at = (x: number, v: number): [number, number, number] => {
    const [ahead, slope] = side(v);
    // Two creases run along it, and it falls away to the fenders.
    const crease = 0.016 * Math.exp(-(((Math.abs(x) - 0.46) / 0.055) ** 2)), fall = 0.05 * x ** 4 + 0.03 * x * x;
    return [x + middle, -slope * edge * ahead + crease - fall, -(ahead - 0.2 * x ** 4)];
  };
  const paint = new MeshStandardMaterial({ color: '#14304a', roughness: 0.28, metalness: 0.45, envMapIntensity: 1.9, side: 2 });
  group.add(new Mesh(sheet(90, 48, (u, v) => at((u * 2 - 1) * 0.98, v)), paint));

  const foot = -edge * 1.36 * 0.83;
  // Snow the wipers have pushed down, lumpy and thicker at the sides.
  const packed = new MeshStandardMaterial({ color: '#b9c6da', roughness: 1, envMapIntensity: 0.8 });
  group.add(new Mesh(sheet(220, 10, (u, v) => {
    const x = (u * 2 - 1) * 2.4, lump = 0.5 + 0.24 * Math.sin(x * 9 + 1) + 0.16 * Math.sin(x * 23 + 2) + 0.1 * Math.sin(x * 51);
    const high = 0.012 + 0.02 * lump * (0.5 + 0.9 * Math.min(1, Math.abs(x - 0.1)) ** 2), a = Math.PI * v;
    return [x + middle * 0.3, foot - 0.012 * Math.min(1.8, x * x) + Math.sin(a) * high, -(1.36 + Math.cos(a) * 0.05)];
  }), packed));
  return group;
}
