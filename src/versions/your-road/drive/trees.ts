/**
 * Takes down trees that stand where they shouldn't: in a side street, in a building, or between the camera and the road.
 * The stage plants its own woods and has no way to ask for a clearing, so this blanks them out right before they're drawn.
 */
import { InstancedMesh, type InstancedBufferAttribute, type Mesh, type Object3D, type Scene } from 'three';
import { blocker, type Place, type Stand } from './framing';

/** How wide a tree is for its height, as a share, halfway up. */
const WIDE = 0.22;

export interface Trees {
  /** Nothing may stand where this is true. Takes the place of the last one, and brings every other tree back. */
  clear(covers: (x: number, y: number) => boolean): void;
  /** Opens the view from here to these spots on the road. */
  open(stand: Stand, spots: readonly Place[]): void;
}

type Visit = (x: number, y: number, tall: number) => boolean;

/** Calls `visit` for every tree being drawn, near ones as models and far ones as pictures. Where it says true, the tree goes. */
function eachTree(scene: Object3D, visit: Visit): void {
  scene.traverse((part) => {
    if (part instanceof InstancedMesh) {
      const { array } = part.instanceMatrix;
      for (let i = 0; i < part.count; i++) {
        const k = i * 16;
        if (array[k + 5] <= 0 || !visit(array[k + 12], -array[k + 14], array[k + 5])) continue;
        for (const turn of [0, 2, 5, 8, 10]) array[k + turn] = 0;
        part.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    const spots = (part as Mesh).geometry?.getAttribute('spot') as InstancedBufferAttribute | undefined;
    const count = spots ? Math.min(spots.count, ((part as Mesh).geometry as unknown as { instanceCount: number }).instanceCount) : 0;
    for (let i = 0; i < count; i++) {
      if (spots!.getW(i) <= 0 || !visit(spots!.getX(i), -spots!.getZ(i), spots!.getW(i))) continue;
      spots!.setW(i, 0);
      spots!.needsUpdate = true;
    }
  });
}

const nameOf = (x: number, y: number) => Math.round(x * 4) * 1e7 + Math.round(y * 4);

export function createTrees(scene: Scene): Trees {
  const gone = new Set<number>();
  let covers: (x: number, y: number) => boolean = () => false;
  /** Views still to be opened. It waits for the stage to pick its trees for the next picture. */
  let views: ReturnType<typeof blocker>[] = [];
  let fresh = true;
  let drawn = 0;

  scene.onBeforeRender = () => {
    // The stage picks its trees again whenever the camera has moved a little. There's only work to do after that.
    let now = 0;
    scene.traverse((part) => part instanceof InstancedMesh && (now += part.instanceMatrix.version));
    if (now === drawn && !fresh) return;
    drawn = now;
    fresh = false;
    eachTree(scene, (x, y, tall) => {
      if (views.some((blocks) => blocks(x, y, tall * WIDE + 1, tall))) gone.add(nameOf(x, y));
      return gone.has(nameOf(x, y)) || covers(x, y);
    });
    views = [];
  };

  return {
    clear(next) {
      gone.clear();
      [covers, views, fresh] = [next, [], true];
    },
    open(stand, spots) {
      views.push(blocker(stand, spots));
      fresh = true;
    },
  };
}
