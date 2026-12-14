/**
 * The answer, as a toy road sign: the yellow diamond that warns of a curve, with the speed to be down to under it. It
 * stands where slowing down should start. A small round one with the sun on it stands where that would be on a dry road.
 */
import { CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { INK, YELLOW } from '../paint';
import { drawSun } from './pictures';

const POST = 5.4;
const FACE = { wide: 8.4, high: 11.4 } as const;
/** It turns to be read from where you're looking, but never more than this far from the road. Radians. */
const TURN = 1.05;
/** Pixels of its picture for every unit. */
const FINE = 60;

export interface Sign {
  object: Group;
  /** Where it stands on the board. `psi` is the way the road runs there, `turn` the way the camera looks. */
  stand(x: number, y: number, height: number, psi: number, turn: number): void;
  show(on: boolean): void;
  /** True while it's going up or down. */
  step(seconds: number): boolean;
  readonly up: number;
  /** Bigger on a small screen. */
  size: number;
  dispose(): void;
}

function makePost(tall: number, thick: number, canvas: HTMLCanvasElement, wide: number, high: number, middle: number, anisotropy: number) {
  const object = new Group();
  const print = new CanvasTexture(canvas);
  print.colorSpace = SRGBColorSpace;
  print.anisotropy = anisotropy;
  const steel = new MeshStandardMaterial({ color: '#8f9aa2', metalness: 0.6, roughness: 0.4 });
  const post = new Mesh(new CylinderGeometry(thick, thick, tall, 10).translate(0, tall / 2, 0), steel);
  const board = new PlaneGeometry(wide, high);
  const front = new Mesh(board, new MeshStandardMaterial({ map: print, alphaTest: 0.5, roughness: 0.45, emissive: '#ffffff', emissiveMap: print, emissiveIntensity: 0.6 }));
  const back = new Mesh(board, new MeshBasicMaterial({ map: print, alphaTest: 0.5, color: '#4a555d' }));
  front.position.set(0, middle, thick + 0.04);
  back.position.set(0, middle, -thick - 0.04);
  back.rotation.y = Math.PI;
  // Only the post. The low light would throw the board's shade far from the sign, where it looks like a stain.
  post.castShadow = true;
  object.add(post, front, back);
  object.visible = false;

  let [wanted, up] = [false, 0];
  const sign: Sign = {
    object,
    size: 1,
    get up() {
      return up;
    },
    stand(x, y, height, psi, turn) {
      object.position.set(x, height, -y);
      // A sign looks back at whoever is driving up to it. The camera's turn is 0 when it looks along +y.
      const driver = psi - Math.PI / 2;
      const off = Math.atan2(Math.sin(-turn - driver), Math.cos(-turn - driver));
      object.rotation.y = driver + Math.max(-TURN, Math.min(TURN, off));
    },
    show: (on) => void (wanted = on),
    step(seconds) {
      const goal = wanted ? 1 : 0;
      if (up === goal) return false;
      up = goal > up ? Math.min(1, up + seconds / 0.4) : Math.max(0, up - seconds / 0.2);
      object.visible = up > 0;
      // Pushed into the ground, a touch past where it ends up.
      object.scale.setScalar(Math.max(1e-3, sign.size * (1 - (1 - up) ** 3) * (1 + 0.14 * Math.sin(up * Math.PI))));
      return true;
    },
    dispose() {
      post.geometry.dispose();
      board.dispose();
      for (const material of [steel, front.material, back.material]) material.dispose();
      print.dispose();
    },
  };
  return { sign, print };
}

/** The big one. `say` changes what's on it. */
export function makeSign(anisotropy: number): Sign & { say(speed: string, unit: string, left: boolean): void } {
  const canvas = Object.assign(document.createElement('canvas'), { width: FACE.wide * FINE, height: FACE.high * FINE });
  const { sign, print } = makePost(POST + 5, 0.24, canvas, FACE.wide, FACE.high, POST + FACE.high / 2 - 1.2, anisotropy);
  let said = '';
  return Object.assign(sign, {
    say(speed: string, unit: string, left: boolean) {
      if (said === `${speed}${unit}${left}`) return;
      said = `${speed}${unit}${left}`;
      drawFace(canvas.getContext('2d')!, speed, unit, left);
      print.needsUpdate = true;
    },
  });
}

/** A smaller one at the curve itself, with only the arrow, for when the big one is about a bend on the way. */
export function makeTurnMark(anisotropy: number): Sign & { say(left: boolean): void } {
  const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 300 });
  const { sign, print } = makePost(5.4, 0.16, canvas, 5, 5, 5.6, anisotropy);
  const pen = canvas.getContext('2d')!;
  return Object.assign(sign, {
    say(left: boolean) {
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, 300, 300);
      pen.setTransform(0.7, 0, 0, 0.7, 150 - 0.7 * 220, 150 - 0.7 * 210);
      drawDiamond(pen, left);
      print.needsUpdate = true;
    },
  });
}

/** The small one, where the sign would stand on a dry road. */
export function makeDryMark(anisotropy: number): Sign {
  const canvas = Object.assign(document.createElement('canvas'), { width: 220, height: 220 });
  const pen = canvas.getContext('2d')!;
  pen.beginPath();
  pen.arc(110, 110, 104, 0, 7);
  pen.fillStyle = '#ffffff';
  pen.fill();
  pen.lineWidth = 9;
  pen.strokeStyle = INK;
  pen.stroke();
  drawSun(pen, 110, 110, 62, '#e99a00');
  return makePost(4.4, 0.12, canvas, 3.1, 3.1, 4.6, anisotropy).sign;
}

/** A yellow plate with a dark rim. */
function plate(pen: CanvasRenderingContext2D, path: () => void): void {
  pen.beginPath();
  path();
  pen.closePath();
  pen.fillStyle = YELLOW;
  pen.fill();
  pen.lineWidth = 10;
  pen.strokeStyle = INK;
  pen.stroke();
}

/** The warning itself, around 220, 210: a plate on its corner with an arrow that goes straight up, then around. */
function drawDiamond(pen: CanvasRenderingContext2D, left: boolean): void {
  pen.save();
  pen.translate(220, 210);
  pen.rotate(Math.PI / 4);
  plate(pen, () => pen.roundRect(-140, -140, 280, 280, 22));
  pen.restore();

  pen.save();
  pen.translate(220, 210);
  if (!left) pen.scale(-1, 1);
  pen.strokeStyle = pen.fillStyle = INK;
  pen.lineWidth = 38;
  pen.beginPath();
  pen.moveTo(44, 108);
  pen.lineTo(44, 30);
  pen.quadraticCurveTo(44, -18, 4, -42);
  pen.lineTo(-18, -55);
  pen.stroke();
  pen.beginPath();
  pen.moveTo(-84, -94);
  pen.lineTo(8, -98);
  pen.lineTo(-38, -14);
  pen.fill();
  pen.restore();
}

function drawFace(pen: CanvasRenderingContext2D, speed: string, unit: string, left: boolean): void {
  const [w, h] = [FACE.wide * FINE, FACE.high * FINE];
  const scale = w / 440;
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.clearRect(0, 0, w, h);
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  drawDiamond(pen, left);
  plate(pen, () => pen.roundRect(82, 404, 276, 186, 22));
  pen.fillStyle = INK;
  pen.textAlign = 'center';
  pen.textBaseline = 'alphabetic';
  pen.font = '850 132px "Overpass Variable", sans-serif';
  pen.fillText(speed, 220, 512, 250);
  pen.font = '800 50px "Overpass Variable", sans-serif';
  pen.fillText(unit.toUpperCase(), 220, 568);
}
