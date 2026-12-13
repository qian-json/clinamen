/** A small wooden cabin on the quiet side of the road. It says how big everything else is. */
import { BoxGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Shape, type Material } from 'three';
import { INK, SNOW, SPRUCE } from '../palette';
import type { Heights } from './heights';
import { onBlock, type Block } from './place';
import { makeWood } from './wood';

const [WIDE, LONG, WALL, PEAK] = [4.6, 6, 2.5, 4.7];
/** Room around it that trees stay out of. */
export const YARD = 6.5;

export interface Cabin {
  /** Where it stands, or null when there's no room for it on this block. */
  setBlock(block: Block, heights: Heights): { x: number; y: number } | null;
  setMelt(melt: number): void;
}

/** The end of the roof: a bent strip with its ends hanging over the walls. */
function roof(thick: number, over: number): Shape {
  const slope = (PEAK - WALL) / (WIDE / 2);
  const x = WIDE / 2 + over;
  const low = WALL - over * slope;
  const shape = new Shape();
  shape.moveTo(-x, low);
  shape.lineTo(0, PEAK);
  shape.lineTo(x, low);
  shape.lineTo(x, low + thick);
  shape.lineTo(0, PEAK + thick);
  shape.lineTo(-x, low + thick);
  shape.closePath();
  return shape;
}

const slab = (shape: Shape, depth: number, bevel: number) =>
  new ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4 }).translate(0, 0, bevel - depth / 2);

export function makeCabin(parent: Group): Cabin {
  const object = new Group();
  const body = new Group();
  const add = (geometry: ExtrudeGeometry | BoxGeometry, material: Material, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    body.add(mesh);
    return mesh;
  };
  const wood = makeWood();
  const [green, dark, white] = [SPRUCE, INK, SNOW].map((color) => new MeshStandardMaterial({ color, roughness: 0.85 }));
  const lamp = new MeshStandardMaterial({ color: '#f6c766', emissive: '#f2a93b', emissiveIntensity: 0.75, roughness: 0.5 });

  const walls = new Shape();
  walls.moveTo(-WIDE / 2, -1.5);
  walls.lineTo(WIDE / 2, -1.5);
  walls.lineTo(WIDE / 2, WALL);
  walls.lineTo(0, PEAK);
  walls.lineTo(-WIDE / 2, WALL);
  walls.closePath();
  add(slab(walls, LONG, 0), wood);
  add(slab(roof(0.16, 0.5), LONG + 1, 0), green);
  const snow = add(slab(roof(0.34, 0.34), LONG + 0.7, 0.16), white, 0, 0.3, 0);
  add(new BoxGeometry(0.8, 3, 0.8), dark, 1.1, PEAK + 0.2, -0.9);
  const cap = add(new BoxGeometry(0.92, 0.16, 0.92), white, 1.1, PEAK + 1.78, -0.9);

  // A door and a window in front, and a window in each long side.
  const front = LONG / 2 + 0.03;
  add(new BoxGeometry(1.05, 2, 0.14), green, -0.95, 0.95, front);
  const window = (x: number, z: number, sideways: boolean) => {
    const size = (w: number, deep: number): [number, number, number] => (sideways ? [deep, w, w] : [w, w, deep]);
    add(new BoxGeometry(...size(1.1, 0.12)), dark, x, 1.35, z);
    add(new BoxGeometry(...size(0.84, 0.18)), lamp, x, 1.35, z);
  };
  window(0.95, front, false);
  for (const side of [-1, 1]) window((side * WIDE) / 2, 0.4, true);

  object.add(body);
  parent.add(object);

  return {
    setBlock(block, heights) {
      const side = block.road.curve.left ? 1 : -1;
      const size = block.scale ** 0.6 * 1.15;
      // The far side of the road, before the curve, where no car ends up.
      const spots = block.shape === 'wide' ? [[-0.29, 0.22], [-0.33, 0.3]] : [[-0.2, -0.36], [-0.27, -0.36]];
      const found = spots.map(([a, b]) => ({ x: a * side * block.width, y: b * block.depth }))
        .find(({ x, y }) => onBlock(block, x, y, 4.5 * size) && heights.past(x, y) > YARD * size + 1);
      object.visible = !!found;
      if (!found) return null;
      object.position.set(found.x, heights.at(found.x, found.y) - 0.15, -found.y);
      object.rotation.y = -0.5 * side;
      object.scale.setScalar(size);
      return found;
    },
    setMelt(melt) {
      snow.visible = cap.visible = melt < 0.5;
    },
  };
}
