/**
 * Matchsticks stuck in the ground along the road, where a real winter road has tall marker poles. They show how the
 * road runs and how big everything is. When the land zooms out, every other one goes, so they're never a fence.
 */
import { Color, CylinderGeometry, Float32BufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D, type Group } from 'three';
import { BIRCH, INK } from '../paint';
import { spotAt, type Cut } from './cut';
import { groundHeight, HALF, OTHER } from './land';
import type { Season } from './season';
import type { Block, View } from './view';

const MOST = 120;
/** Metres between two of them up close, and units past the edge of the road. */
const APART = 12;
const ASIDE = 1;
const TALL = 1.75;

export interface Poles {
  place(block: Block, cut: Cut, view: View, season: Season): void;
  dispose(): void;
}

export function makePoles(parent: Group): Poles {
  const mesh = new InstancedMesh(stick(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), MOST);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  parent.add(mesh);
  const at = new Object3D();

  return {
    place(block, cut, view, season) {
      // Never closer together than about nine units.
      const level = Math.max(0, Math.log2(9 / (APART * view.zoom)));
      const whole = Math.ceil(level);
      const every = 2 ** whole;
      // The ones about to go are already getting smaller.
      const leaving = 1 - Math.min(1, Math.max(0, (level - whole + 0.3) / 0.3));
      const reach = 160 / view.zoom;
      const step = APART * every;
      const last = (cut.road.n - 1) * cut.road.ds - cut.road.curve.start;
      let count = 0;
      for (let s = Math.ceil(Math.max(-reach, -cut.road.curve.start) / step) * step; s < Math.min(reach, last) && count < MOST - 1; s += step) {
        const size = (s / step) % 2 === 0 ? 1 : leaving;
        if (size < 0.05) continue;
        const road = spotAt(cut, s);
        for (const side of [-1, 1]) {
          const n = side * cut.other;
          const off = (side > 0 ? HALF + OTHER : HALF) * view.lane + ASIDE;
          const [x, y] = [road.x * view.zoom + view.x - n * off * Math.sin(road.psi), road.y * view.zoom + view.y + n * off * Math.cos(road.psi)];
          const edge = Math.min(block.width / 2 - Math.abs(x), block.depth / 2 - Math.abs(y));
          if (edge < 0.7) continue;
          at.position.set(x, groundHeight(view, road.x, road.y, ASIDE, season.snowy(x, y) > 0.5) - 0.1, -y);
          at.scale.setScalar(size * Math.min(1, (edge - 0.7) / 1.2) * (0.72 + 0.28 * view.lane));
          at.updateMatrix();
          mesh.setMatrixAt(count++, at.matrix);
        }
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    },
  };
}

/** One match: a square birch stick with a dark head. */
function stick(): CylinderGeometry {
  const geometry = new CylinderGeometry(0.1, 0.1, TALL, 4, 5).translate(0, TALL / 2, 0);
  const at = geometry.getAttribute('position');
  const [wood, head] = [new Color(BIRCH), new Color(INK)];
  const colours: number[] = [];
  for (let i = 0; i < at.count; i++) {
    const top = at.getY(i) > TALL * 0.75;
    if (top) at.setXYZ(i, at.getX(i) * 1.3, at.getY(i), at.getZ(i) * 1.3);
    colours.push(...(top ? head : wood).toArray());
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  return geometry;
}
