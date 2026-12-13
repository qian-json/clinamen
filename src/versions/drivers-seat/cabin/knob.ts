import { CanvasTexture, CircleGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, SRGBColorSpace, type Object3D } from 'three';
import { faceDriver, inCar, type Layout } from './layout';
import { outline, plate } from './shapes';
import { PANEL, type Stuff } from './stuff';

/** The knob that sets how slippery the road is. `turn` goes from 0, wet ice, to 1, dry road. */
export interface Knob {
  object: Group;
  /** Where its label goes. */
  label: Object3D;
  turn(share: number): void;
}

const FROM = (225 * Math.PI) / 180, SWEEP = (270 * Math.PI) / 180;
const knobAngle = (share: number) => FROM - share * SWEEP;

export function makeKnob(layout: Layout, stuff: Stuff): Knob {
  const { knob, focal } = layout, r = (knob.size / focal) * knob.depth;
  const object = new Group(), cap = new Group();
  object.position.set(...inCar(layout, knob.x, knob.y, knob.depth));
  faceDriver(layout, object);

  const ring = new CanvasTexture(drawRing());
  ring.colorSpace = SRGBColorSpace;
  ring.anisotropy = 8;
  const scale = new Mesh(new CircleGeometry(r * 1.75, 64), new MeshBasicMaterial({ map: ring, toneMapped: false, transparent: true }));
  scale.position.z = -r * 0.44;
  const skirt = new Mesh(new LatheGeometry(outline([[r * 1.06, -r * 0.45], [r * 1.06, -r * 0.3], [r, -r * 0.2], [r * 0.93, r * 0.5], [r * 0.86, r * 0.6], [r * 0.5, r * 0.62], [0, r * 0.6]]), 64), stuff.bakelite);
  skirt.rotation.x = Math.PI / 2;
  cap.add(skirt);
  const ridge = new CylinderGeometry(r * 0.045, r * 0.05, r * 0.66, 6);
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2, bump = new Mesh(ridge, stuff.bakelite);
    bump.position.set(Math.cos(a) * r * 0.97, Math.sin(a) * r * 0.97, r * 0.14);
    bump.rotation.x = Math.PI / 2;
    cap.add(bump);
  }
  const line = new Mesh(plate(r * 0.62, r * 0.12, r * 0.05, r * 0.04), new MeshBasicMaterial({ color: PANEL, toneMapped: false }));
  line.position.set(r * 0.56, 0, r * 0.6);
  cap.add(line);
  // Looked down on from a tall screen, a deep knob would hide its own scale.
  if (layout.kind === 'tall') cap.scale.z = 0.35;
  object.add(scale, cap);
  const label = new Group();
  label.position.set(0, -r * (layout.kind === 'wide' ? 1.72 : 2), -r * 0.44);
  object.add(label);
  return { object, label, turn: (share) => { cap.rotation.z = knobAngle(share); } };
}

/** Ticks that get fatter towards the grippy end. */
function drawRing(): HTMLCanvasElement {
  const size = 512, c = size / 2, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.translate(c, c);
  g.strokeStyle = g.shadowColor = PANEL;
  g.shadowBlur = 6;
  for (let i = 0; i <= 28; i++) {
    const a = -knobAngle(i / 28);
    g.lineWidth = 2 + 6 * (i / 28);
    g.globalAlpha = 0.55 + 0.45 * (i / 28);
    g.beginPath();
    g.moveTo(Math.cos(a) * 190, Math.sin(a) * 190);
    g.lineTo(Math.cos(a) * 224, Math.sin(a) * 224);
    g.stroke();
  }
  return canvas;
}
