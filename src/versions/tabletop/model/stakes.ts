/**
 * Matchsticks stuck in the snow along the road, where a real winter road has tall marker poles. They give
 * the eye something to measure speed by, and the car flattens the ones it hits. Pull it back and they stand
 * up again, because how they lean depends only on how much of the drive has happened.
 */
import { Color, CylinderGeometry, Float32BufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D, Vector3, type Group } from 'three';
import { F, STRIDE, type Drive } from '../../../core/sim';
import { BIRCH, INK } from '../palette';
import { HALF, OTHER } from './land';
import type { Heights } from './heights';
import { onBlock, spotAt, type Block } from './place';

const MOST = 90;
const APART = 12;
const TALL = 1.75;
/** Metres past the edge of the road, and how close the middle of the car has to pass to hit one. */
const ASIDE = 0.95;
const HIT = 1.3;
/** Seconds it takes one to fall. */
const FALL = 0.16;

interface Stake {
  x: number;
  y: number;
  height: number;
  /** When the car reaches it, in seconds into the drive, and which way that knocks it. */
  hit: number;
  way: number;
  /** The extra piece it stands on, or -1 for the block. */
  piece: number;
}

export interface Stakes {
  setBlock(block: Block, heights: Heights): void;
  /** How settled each extra piece is. The matches on it pop up as it lands. */
  raise(landed: (piece: number) => number, shift: (piece: number) => { x: number; y: number }): void;
  setDrive(drive: Drive | null): void;
  setTime(seconds: number): void;
}

export function makeStakes(parent: Group): Stakes {
  const mesh = new InstancedMesh(stick(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), MOST);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  parent.add(mesh);
  const stakes: Stake[] = [];
  const at = new Object3D();
  const axis = new Vector3();
  let now = 0;
  let up: (piece: number) => number = () => 0;
  let aside: (piece: number) => { x: number; y: number } = () => ({ x: 0, y: 0 });

  function stand(seconds: number): void {
    now = seconds;
    stakes.forEach(({ x, y, height, hit, way, piece }, i) => {
      const t = Math.min(1, Math.max(0, (seconds - hit) / FALL));
      const { x: dx, y: dy } = aside(piece);
      at.position.set(x + dx, height - 0.1, -y - dy);
      // Falling over means turning about the level line across the way it's pushed.
      at.quaternion.setFromAxisAngle(axis.set(Math.sin(way), 0, Math.cos(way)), -t * t * 1.42);
      at.scale.setScalar(Math.max(1e-4, piece < 0 ? 1 : up(piece)));
      at.updateMatrix();
      mesh.setMatrixAt(i, at.matrix);
    });
    mesh.count = stakes.length;
    mesh.instanceMatrix.needsUpdate = true;
  }

  return {
    setBlock(block, heights) {
      stakes.length = 0;
      const { road, other, entry, piece, most } = block;
      const first = Math.ceil((entry - most * piece - road.curve.start) / APART) * APART;
      for (let s = road.curve.start + first; s < road.curve.start + 320 && stakes.length < MOST; s += APART) {
        const extra = s < entry ? Math.floor((entry - s) / piece) : -1;
        for (const n of [-other * (HALF + ASIDE), other * (HALF + OTHER + ASIDE)]) {
          const { x, y } = spotAt(block, s, n);
          if (extra >= 0 || onBlock(block, x, y, 0.8)) stakes.push({ x, y, height: heights.on(x, y, n), hit: Infinity, way: 0, piece: extra });
        }
      }
      stand(0);
    },
    raise(landed, shift) {
      up = landed;
      aside = shift;
      stand(now);
    },
    setDrive(drive) {
      for (const stake of stakes) {
        stake.hit = Infinity;
        for (let f = 0; drive && f < drive.frames; f += 2) {
          const k = f * STRIDE;
          const [psi, u] = [drive.data[k + F.psi], drive.data[k + F.u]];
          const [dx, dy] = [stake.x - drive.data[k + F.x], stake.y - drive.data[k + F.y]];
          const [ahead, side] = [dx * Math.cos(psi) + dy * Math.sin(psi), dy * Math.cos(psi) - dx * Math.sin(psi)];
          if (Math.abs(side) > HIT || ahead > 2.5 || ahead < -2.2) continue;
          stake.hit = f * drive.dt;
          stake.way = psi + Math.atan2(drive.data[k + F.v], Math.max(0.1, u));
          break;
        }
      }
    },
    setTime: stand,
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
