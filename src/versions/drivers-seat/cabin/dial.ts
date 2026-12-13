import { CanvasTexture, CircleGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, Shape, ShapeGeometry, SRGBColorSpace } from 'three';
import { faceDriver, inCar, type Layout } from './layout';
import { outline } from './shapes';
import { NEEDLE, PANEL, type Stuff } from './stuff';

/** The speedometer. The needle is how fast you're going. The orange marker at the edge is the speed you set. */
export interface Dial {
  object: Group;
  needle(mph: number): void;
  tab(mph: number): void;
  /** Distance on the odometer, in metres. Runs backwards with time. */
  odometer(metres: number): void;
}

export const TOP_SPEED = 80;
const FROM = (-140 * Math.PI) / 180 + Math.PI * 2, SWEEP = (260 * Math.PI) / 180;
/** Where a speed sits on the dial, in radians, counter-clockwise from the right. */
export const dialAngle = (mph: number) => FROM - (mph / TOP_SPEED) * SWEEP;
export const FONT = '"Overpass Variable", Overpass, "Highway Gothic", "Arial Narrow", sans-serif';
const DIGITS = 6;

export function makeDial(layout: Layout, stuff: Stuff): Dial {
  const { dial, focal } = layout, r = (dial.size / focal) * dial.depth;
  const object = new Group();
  object.position.set(...inCar(layout, dial.x, dial.y, dial.depth));
  faceDriver(layout, object);

  const face = new CanvasTexture(drawFace());
  face.colorSpace = SRGBColorSpace;
  face.anisotropy = 8;
  object.add(new Mesh(new CircleGeometry(r, 64), new MeshBasicMaterial({ map: face, toneMapped: false })));
  const bezel = new Mesh(new LatheGeometry(outline([[r * 1.1, -0.02], [r * 1.1, 0.004], [r * 1.07, 0.012], [r * 1.02, 0.013], [r * 0.99, 0.008], [r * 0.985, 0.001]]), 96), stuff.trim);
  bezel.rotation.x = Math.PI / 2;
  object.add(bezel);

  // Odometer: each digit is a window onto a strip of numbers, and the last one turns smoothly.
  const strip = new CanvasTexture(drawDigits());
  strip.colorSpace = SRGBColorSpace;
  const wheels = Array.from({ length: DIGITS }, (_, i) => {
    const map = strip.clone();
    map.repeat.set(1, 1 / 11);
    const window_ = new Mesh(new PlaneGeometry(r * 0.1, r * 0.155), new MeshBasicMaterial({ map, toneMapped: false }));
    window_.position.set((i - (DIGITS - 1) / 2) * r * 0.112, -r * 0.4, 0.0012);
    object.add(window_);
    return map;
  });

  const orange = new MeshBasicMaterial({ color: NEEDLE, toneMapped: false });
  const hand = new Group();
  const blade = new Shape();
  blade.moveTo(-r * 0.16, -r * 0.022).lineTo(r * 0.86, -r * 0.007).lineTo(r * 0.86, r * 0.007).lineTo(-r * 0.16, r * 0.022);
  hand.add(new Mesh(new ShapeGeometry(blade), orange));
  hand.position.z = 0.006;
  const cap = new Mesh(new LatheGeometry(outline([[r * 0.105, 0], [r * 0.1, 0.008], [r * 0.07, 0.0115], [0, 0.012]]), 32), stuff.plastic);
  cap.rotation.x = Math.PI / 2;
  object.add(hand, cap);

  const mark = new Group(), tabShape = new Shape();
  tabShape.moveTo(r * 0.845, 0).lineTo(r * 0.985, r * 0.062).lineTo(r * 0.985, -r * 0.062);
  mark.add(new Mesh(new ShapeGeometry(tabShape), orange));
  mark.position.z = 0.003;
  object.add(mark);

  return {
    object,
    needle: (mph) => { hand.rotation.z = dialAngle(Math.max(0, Math.min(TOP_SPEED + 2, mph))); },
    tab: (mph) => { mark.rotation.z = dialAngle(mph); },
    odometer(metres) {
      // In tenths of a mile on the last wheel, so it visibly turns at town speeds.
      const tenths = 481290 + metres / 16.0934;
      for (let i = 0; i < DIGITS; i++) {
        const unit = 10 ** (DIGITS - 1 - i), turn = tenths / unit;
        const whole = Math.floor(turn), rest = i === DIGITS - 1 ? turn - whole : Math.max(0, (turn - whole - (1 - 1 / unit)) * unit);
        wheels[i].offset.y = 1 - ((whole % 10) + rest + 1) / 11;
      }
    },
  };
}

function drawFace(): HTMLCanvasElement {
  const size = 1024, c = size / 2, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const back = g.createRadialGradient(c, c * 1.1, 40, c, c, c);
  back.addColorStop(0, '#142019');
  back.addColorStop(0.7, '#0c130f');
  back.addColorStop(1, '#070b09');
  g.fillStyle = back;
  g.fillRect(0, 0, size, size);
  g.translate(c, c);
  g.strokeStyle = g.fillStyle = PANEL;
  g.shadowColor = PANEL;
  g.lineCap = 'butt';
  for (let mph = 0; mph <= TOP_SPEED; mph += 2) {
    const a = -dialAngle(mph), ten = mph % 10 === 0;
    g.lineWidth = ten ? 11 : 4.5;
    g.globalAlpha = ten ? 1 : 0.62;
    g.shadowBlur = 12;
    g.beginPath();
    g.moveTo(Math.cos(a) * 482, Math.sin(a) * 482);
    g.lineTo(Math.cos(a) * (ten ? 432 : 454), Math.sin(a) * (ten ? 432 : 454));
    g.stroke();
  }
  g.globalAlpha = 1;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowBlur = 14;
  g.font = `700 98px ${FONT}`;
  for (let mph = 0; mph <= TOP_SPEED; mph += 10) {
    const a = -dialAngle(mph);
    g.fillText(String(mph), Math.cos(a) * 352, Math.sin(a) * 352 + 6);
  }
  g.font = `600 46px ${FONT}`;
  g.globalAlpha = 0.85;
  g.fillText('mph', 0, 118);
  g.globalAlpha = 1;
  g.shadowBlur = 0;
  g.fillStyle = '#020403';
  g.beginPath();
  g.roundRect(-186, 158, 372, 94, 8);
  g.fill();
  return canvas;
}

function drawDigits(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 11 * 76;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0a0e0c';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#c4d9c8';
  g.font = `600 58px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i <= 10; i++) g.fillText(String(i % 10), 24, i * 76 + 42);
  return canvas;
}
