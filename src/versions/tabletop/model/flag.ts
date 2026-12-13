/** A little paper flag on a stick: where somebody let go of the car, or with a number on it, where one of their drives began to slow. */
import { CanvasTexture, CylinderGeometry, DoubleSide, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, SphereGeometry } from 'three';

const TALL = 6.2;
const LONG = 3.4;
const HIGH = 2.1;

export interface Flag {
  object: Group;
  /** Plant it, or with null, take it away. */
  plant(spot: { x: number; y: number; height: number } | null): void;
  /** Dye the paper, and write something short on it. `left` hangs it on the left of the stick. */
  dye(colour: string, label: string, left: boolean): void;
  /** Turn the paper toward a camera looking along this angle. */
  face(turn: number): void;
  /** Drawn bigger from far away, like the car. */
  grow(by: number): void;
  step(seconds: number): boolean;
  /** Where the top of the stick is. */
  readonly top: number;
  /** 1 for the toy block. */
  size: number;
}

export function makeFlag(colour: string, stick: string): Flag {
  const object = new Group();
  const pole = new Mesh(new CylinderGeometry(0.1, 0.1, TALL, 10).translate(0, TALL / 2, 0), new MeshStandardMaterial({ color: stick, roughness: 0.6 }));
  const knob = new Mesh(new SphereGeometry(0.2, 12, 10).translate(0, TALL, 0), pole.material);
  const sheet = new PlaneGeometry(LONG, HIGH, 12, 1).translate(LONG / 2, 0, 0);
  const at = sheet.getAttribute('position');
  const on = sheet.getAttribute('uv');
  for (let i = 0; i < at.count; i++) {
    const t = at.getX(i) / LONG;
    const up = at.getY(i) * (1 - t);
    // A pennant: it narrows to a point and has a soft bend, as if someone rolled it on a pencil.
    at.setXYZ(i, at.getX(i), TALL - 1.15 + up, Math.sin(t * LONG) * 0.32 * t);
    on.setXY(i, t, up / HIGH + 0.5);
  }
  sheet.computeVertexNormals();
  const dyed = new MeshStandardMaterial({ color: colour, side: DoubleSide, roughness: 0.75, emissive: colour, emissiveIntensity: 0.25 });
  const paper = new Mesh(sheet, dyed);
  object.add(pole, knob, paper);
  object.traverse((o) => void (o.castShadow = true));
  object.visible = false;
  let age = 1;
  let said = '';
  let print: CanvasTexture | null = null;
  let bigger = 1;
  // Pushed in from above.
  const pose = () => void object.scale.setScalar(flag.size * bigger * (1 - 0.75 * (1 - age) ** 3));
  const flag: Flag = {
    object,
    size: 1,
    get top() {
      return TALL * flag.size * bigger;
    },
    plant(spot) {
      const moved = !spot || !object.visible || Math.hypot(object.position.x - spot.x, object.position.z + spot.y) > 0.01;
      object.visible = !!spot;
      if (!spot || !moved) return;
      object.position.set(spot.x, spot.height, -spot.y);
      age = 0;
    },
    dye(next, label, left) {
      if (said === `${next} ${label} ${left}`) return;
      said = `${next} ${label} ${left}`;
      paper.scale.x = left ? -1 : 1;
      print ??= new CanvasTexture(Object.assign(document.createElement('canvas'), { width: 272, height: 168 }));
      print.colorSpace = SRGBColorSpace;
      print.anisotropy = 4;
      const pen = (print.image as HTMLCanvasElement).getContext('2d')!;
      pen.textBaseline = 'middle';
      pen.font = '850 112px "Overpass Variable", sans-serif';
      pen.fillStyle = next;
      pen.fillRect(0, 0, 272, 168);
      pen.save();
      // Paper that hangs to the left is the same sheet turned over, so it's written back to front.
      if (left) pen.transform(-1, 0, 0, 1, 32 + pen.measureText(label).width, 0);
      pen.fillStyle = '#fff';
      pen.fillText(label, 16, 92);
      pen.restore();
      print.needsUpdate = true;
      dyed.map = dyed.emissiveMap = print;
      dyed.color.set('#fff');
      dyed.emissive.set('#fff');
      dyed.needsUpdate = true;
    },
    face: (turn) => void (object.rotation.y = -turn),
    grow(by) {
      if (by === bigger) return;
      bigger = by;
      pose();
    },
    step(seconds) {
      if (age >= 1 || !object.visible) return false;
      age = Math.min(1, age + seconds / 0.42);
      pose();
      // With a small wobble.
      object.rotation.z = Math.sin(age * 16) * 0.12 * (1 - age);
      return true;
    },
  };
  return flag;
}
