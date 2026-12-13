/**
 * A toy road sign: the yellow diamond that warns of a curve, with a plate under it that says how far. It
 * stands where a person, not a perfect driver, has to start slowing down.
 */
import { CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { FLAG, INK } from '../palette';

const TALL = 4.4;
const FACE = { wide: 4.4, high: 6 } as const;
/** It turns to be read from where you're looking, but never more than this far from the road. Radians. */
const TURN = 1.05;

export interface Sign {
  object: Group;
  /** Plant it, or with null, take it away. `psi` is the way the road runs there, `piece` the extra piece it's on, or -1. */
  plant(spot: { x: number; y: number; height: number; psi: number; piece: number } | null): void;
  readonly piece: number;
  /** What the plate says, and which way the curve goes. */
  say(feet: string, left: boolean): void;
  /** Turn the face toward a camera looking along this angle. */
  face(turn: number): void;
  /** Drawn bigger from far away, like the car. */
  grow(by: number): void;
  /** `ground` is false while the piece it belongs on is still on its way. */
  step(seconds: number, ground: boolean): boolean;
  readonly top: number;
  size: number;
}

export function makeSign(anisotropy: number): Sign {
  const object = new Group();
  const post = new Mesh(new CylinderGeometry(0.13, 0.13, TALL + 2, 10).translate(0, (TALL + 2) / 2, 0), new MeshStandardMaterial({ color: '#8f9aa2', metalness: 0.6, roughness: 0.4 }));
  const canvas = Object.assign(document.createElement('canvas'), { width: 440, height: 600 });
  const print = new CanvasTexture(canvas);
  print.colorSpace = SRGBColorSpace;
  print.anisotropy = anisotropy;
  const board = new PlaneGeometry(FACE.wide, FACE.high);
  const front = new Mesh(board, new MeshStandardMaterial({ map: print, alphaTest: 0.5, roughness: 0.45, emissive: '#ffffff', emissiveMap: print, emissiveIntensity: 0.28 }));
  const back = new Mesh(board, new MeshBasicMaterial({ map: print, alphaTest: 0.5, color: '#4a555d' }));
  front.position.set(0, TALL + 1, 0.16);
  back.position.set(0, TALL + 1, -0.16);
  back.rotation.y = Math.PI;
  // Only the post. The low light would throw the board's shade far from the sign, where it looks like a stain.
  post.castShadow = true;
  object.add(post, front, back);
  object.visible = false;

  let wanted = false;
  let piece = -1;
  let up = 0;
  let road = 0;
  let said = '';
  let bigger = 1;

  function pose(): void {
    // Pushed into the snow, a touch past where it ends up.
    const k = 1 - (1 - up) ** 3;
    object.scale.setScalar(Math.max(1e-3, sign.size * bigger * k * (1 + 0.14 * Math.sin(up * Math.PI))));
  }

  const sign: Sign = {
    object,
    size: 1,
    get top() {
      return (TALL + 4) * sign.size * bigger;
    },
    plant(spot) {
      wanted = !!spot;
      if (!spot) return;
      object.position.set(spot.x, spot.height, -spot.y);
      road = spot.psi;
      piece = spot.piece;
    },
    get piece() {
      return piece;
    },
    say(feet, left) {
      if (said === `${feet} ${left}`) return;
      said = `${feet} ${left}`;
      draw(canvas.getContext('2d')!, feet, left);
      print.needsUpdate = true;
    },
    face(turn) {
      // A sign looks back at whoever is driving up to it. The camera's turn is 0 when it looks along +y.
      const driver = road - Math.PI / 2;
      const off = Math.atan2(Math.sin(-turn - driver), Math.cos(-turn - driver));
      object.rotation.y = driver + Math.max(-TURN, Math.min(TURN, off));
    },
    grow(by) {
      if (by === bigger) return;
      bigger = by;
      pose();
    },
    step(seconds, ground) {
      const goal = wanted && ground ? 1 : 0;
      if (up === goal) return false;
      up = goal > up ? Math.min(1, up + seconds / 0.4) : Math.max(0, up - seconds / 0.16);
      object.visible = up > 0;
      pose();
      return true;
    },
  };
  return sign;
}

function draw(pen: CanvasRenderingContext2D, feet: string, left: boolean): void {
  pen.clearRect(0, 0, 440, 600);
  const plate = (path: () => void) => {
    pen.beginPath();
    path();
    pen.closePath();
    pen.fillStyle = FLAG;
    pen.fill();
    pen.lineWidth = 10;
    pen.strokeStyle = INK;
    pen.stroke();
  };
  pen.save();
  pen.translate(220, 208);
  pen.rotate(Math.PI / 4);
  plate(() => pen.roundRect(-140, -140, 280, 280, 22));
  pen.restore();

  // The arrow: straight up, then around.
  pen.save();
  pen.translate(220, 208);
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

  plate(() => pen.roundRect(54, 442, 332, 142, 18));
  pen.fillStyle = INK;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.font = '800 104px "Overpass Variable", sans-serif';
  pen.fillText(feet, 220, 520, 310);
}
