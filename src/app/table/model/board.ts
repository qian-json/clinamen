/** The birch board the block stands on, with a speed knob, the road dial and a place for your car along the front. */
import {
  BufferGeometry, CanvasTexture, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, Shape as Outline, SRGBColorSpace,
  Vector2, Vector3,
} from 'three';
import { SURFACES } from '../../../core/sim';
import { INK, LACQUER } from '../paint';
import { drawPicture } from './pictures';
import { DECK, RIM, TABLE } from './stand';
import { THICK } from './surface';
import type { Block, Shape } from './view';
import { BOARD, makeWood } from './wood';

const TOP = -THICK;
/** The knob turns from 7 o'clock to 5 o'clock. Clockwise from the top, radians. */
const SWING = 2.4;

/** The numbers around the knob. It depends on whether people here think in miles or kilometres. */
export interface Scale {
  least: number;
  most: number;
  /** A number every so many, and a short tick every so many. */
  named: number;
  tick: number;
  unit: string;
}

/**
 * Where things are on the deck, measured from its middle and its back edge. `grown` is how much bigger than usual the
 * knob is, and `long` how long an ordinary car is. A phone on its side gets big ones, because fingers don't shrink.
 */
const PLACES: Record<Shape, { knob: [number, number]; grown: number; dial: [number, number]; apart: number; car: [number, number]; long: number; picture: number; type: number }> = {
  wide: { knob: [-48, 9.4], grown: 1, dial: [-2.5, 7.2], apart: 12.6, car: [46, 9], long: 17, picture: 4.2, type: 2.5 },
  tall: { knob: [-17.5, 26], grown: 1, dial: [0, 7], apart: 11.8, car: [13.5, 26.5], long: 18, picture: 4.5, type: 2.9 },
  short: { knob: [-46, 14.5], grown: 1.45, dial: [-0.5, 9.5], apart: 13.6, car: [48, 18], long: 22.5, picture: 5.1, type: 4 },
};

export interface Board {
  object: Group;
  setBlock(block: Block): void;
  setScale(scale: Scale): void;
  /** Turn the knob to a number on its scale, and show it on top. */
  setSpeed(value: number): void;
  /** Slide the ring toward a stop on the dial, 0 to 4. Parts of a stop are fine while it's being dragged. */
  setStop(stop: number): void;
  /** Move on by some seconds. True while the ring is still sliding. */
  step(seconds: number, jump: boolean): boolean;
  /** Where the controls are, in the board's own units. */
  readonly knob: Vector3;
  readonly car: Vector3;
  stop(index: number): Vector3;
  /** How big they are: from the middle of the knob and of the ring on the dial to their rims, and the length of an ordinary car. */
  readonly sizes: { knob: number; ring: number; apart: number; car: number };
  readonly width: number;
  readonly depth: number;
  /** Middle of the board, front to back, and where the table is. */
  readonly middle: number;
  readonly table: number;
  dispose(): void;
}

export function makeBoard(anisotropy: number): Board {
  const object = new Group();
  const wood = makeWood();
  const slab: Mesh<BufferGeometry> = new Mesh(new BufferGeometry(), wood);
  slab.receiveShadow = true;

  const canvas = document.createElement('canvas');
  const print = picture(canvas, anisotropy);
  const ink = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: print, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  ink.receiveShadow = true;

  const lacquer = new MeshPhysicalMaterial({ color: LACQUER, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
  const dark = new MeshStandardMaterial({ color: INK, roughness: 0.6 });
  const cap = new Group();
  const turned = new Mesh(knobShape(), lacquer);
  const notch = new Mesh(new PlaneGeometry(0.5, 1.15).rotateX(-Math.PI / 2).translate(0, KNOB_TOP + 0.02, -2.85), dark);
  cap.add(turned, notch);
  const number = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  const reading = picture(number, anisotropy);
  const top = new Mesh(new PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: reading, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
  const ring = new Mesh(ringShape(), lacquer);
  for (const mesh of [turned, ring]) mesh.castShadow = mesh.receiveShadow = true;
  object.add(slab, ink, cap, top, ring);
  object.traverse((o) => void (o.frustumCulled = false));

  let shape: Shape | null = null;
  let scale: Scale = { least: 10, most: 75, named: 10, tick: 5, unit: 'mph' };
  let [value, shown] = [NaN, ''];
  let [wanted, at] = [0, 0];
  let edge = 0;
  const size = { width: 0, depth: 0, middle: 0 };
  const [knob, car] = [new Vector3(), new Vector3()];

  const turnFor = (v: number) => ((v - scale.least) / (scale.most - scale.least)) * 2 * SWING - SWING;
  const stop = (index: number): Vector3 => {
    const { dial, apart } = PLACES[shape ?? 'wide'];
    return new Vector3(dial[0] + (index - 2) * apart, TOP, edge + dial[1]);
  };
  /** The deck was printed once the typeface was here. Until then it's printed again every time it's asked. */
  let inked = false;
  function reprint(): void {
    if (!shape) return;
    inked = document.fonts?.check('700 20px "Overpass Variable"') ?? true;
    drawDeck(canvas, shape, size.width, scale, turnFor);
    // A picture of another size needs a new place on the graphics chip.
    print.dispose();
    print.needsUpdate = true;
  }

  const board: Board = {
    object, knob, car, stop,
    table: TABLE,
    get sizes() {
      const { grown, picture: r, apart, long } = PLACES[shape ?? 'wide'];
      return { knob: KNOB * grown, ring: (RING * r) / PICTURE, apart, car: long };
    },
    get width() {
      return size.width;
    },
    get depth() {
      return size.depth;
    },
    get middle() {
      return size.middle;
    },
    setBlock({ shape: next, width, depth }) {
      if (next === shape) return;
      shape = next;
      const deck = DECK[shape];
      Object.assign(size, { width: width + RIM * 2, depth: depth + RIM + deck, middle: (deck - RIM) / 2 });
      edge = depth / 2;
      slab.geometry.dispose();
      slab.geometry = plank(size.width, size.depth);
      slab.position.set(0, TOP - BOARD, size.middle);
      ink.position.set(0, TOP + 0.02, edge + deck / 2);
      ink.scale.set(size.width, 1, deck);
      const places = PLACES[shape];
      knob.set(places.knob[0], TOP, edge + places.knob[1]);
      car.set(places.car[0], TOP, edge + places.car[1]);
      cap.position.copy(knob);
      top.position.set(knob.x, TOP + KNOB_TOP * places.grown + 0.03, knob.z);
      for (const mesh of [cap, top]) mesh.scale.setScalar(places.grown);
      ring.scale.setScalar(places.picture / PICTURE);
      ring.position.copy(stop(at));
      reprint();
    },
    setScale(next) {
      // Every new curve asks again. Printing the same deck costs a picture's time, and sending it to the chip as much again.
      if (next === scale && inked) return;
      scale = next;
      shown = '';
      reprint();
    },
    setSpeed(next) {
      value = next;
      cap.rotation.y = -turnFor(value);
      const text = `${Math.round(value)}`;
      if (text === shown) return;
      shown = text;
      const pen = number.getContext('2d')!;
      pen.clearRect(0, 0, 256, 256);
      pen.fillStyle = INK;
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';
      pen.font = `800 ${text.length > 2 ? 134 : 168}px "Overpass Variable", sans-serif`;
      pen.fillText(text, 128, 140);
      reading.needsUpdate = true;
    },
    setStop: (next) => void (wanted = next),
    step(seconds, jump) {
      if (Math.abs(at - wanted) < 0.002) {
        if (at === wanted) return false;
        at = wanted;
      } else at = jump ? wanted : at + (wanted - at) * (1 - Math.exp(-seconds * 16));
      ring.position.copy(stop(at));
      return true;
    },
    dispose() {
      for (const mesh of [slab, ink, turned, notch, top, ring]) mesh.geometry.dispose();
      for (const material of [wood, ink.material, lacquer, dark, top.material]) material.dispose();
      print.dispose();
      reading.dispose();
    },
  };
  return board;
}

function picture(canvas: HTMLCanvasElement, anisotropy: number): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

function plank(width: number, depth: number): ExtrudeGeometry {
  const r = 3;
  const [x, y] = [width / 2, depth / 2];
  const outline = new Outline();
  outline.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  outline.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  outline.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  outline.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  const geometry = new ExtrudeGeometry(outline, { depth: BOARD - 0.3, bevelSize: 0.15, bevelThickness: 0.15, bevelOffset: -0.15, bevelSegments: 2, curveSegments: 10 });
  return geometry.translate(0, 0, 0.15).rotateX(-Math.PI / 2) as ExtrudeGeometry;
}

const [KNOB, KNOB_TOP] = [4.1, 2];
/** A turned knob with a flat top, and shallow flutes all the way round for fingers. */
function knobShape(): LatheGeometry {
  const side = [[0, KNOB_TOP], [3.3, KNOB_TOP], [3.6, 1.88], [3.74, 1.6], [3.86, 0.5], [KNOB, 0.2], [KNOB, 0]].map(([x, y]) => new Vector2(x, y));
  const shape = new LatheGeometry(side.reverse(), 200);
  const at = shape.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const high = at.getY(i);
    if (high < 0.4 || high > 1.7) continue;
    const k = 1 + 0.022 * Math.cos(Math.atan2(at.getX(i), at.getZ(i)) * 40);
    at.setXYZ(i, at.getX(i) * k, high, at.getZ(i) * k);
  }
  shape.computeVertexNormals();
  return shape;
}

/** The ring's rim, and the picture it was made for. */
const [RING, PICTURE] = [5.5, 4.2];
/** The ring that frames the road you picked. It fits around a picture. */
function ringShape(): LatheGeometry {
  const points: Vector2[] = [];
  const [inner, outer, high] = [4.35, RING, 1.15];
  points.push(new Vector2(inner, 0));
  for (let i = 0; i <= 10; i++) {
    const t = (i / 10) * Math.PI;
    points.push(new Vector2((inner + outer) / 2 - (Math.cos(t) * (outer - inner)) / 2, high - 0.5 + 0.5 * Math.sin(t)));
  }
  points.push(new Vector2(outer, 0));
  return new LatheGeometry(points.reverse(), 72);
}

/** Numbers, pictures and words printed on the wood. */
function drawDeck(canvas: HTMLCanvasElement, shape: Shape, width: number, scale: Scale, turnFor: (v: number) => number): void {
  const deck = DECK[shape];
  const fine = shape === 'tall' ? 30 : 26;
  canvas.width = Math.round(width * fine);
  canvas.height = Math.round(deck * fine);
  const pen = canvas.getContext('2d')!;
  pen.scale(fine, fine);
  pen.translate(width / 2, 0);
  const type = (size: number, weight = 700) => `${weight} ${size}px "Overpass Variable", sans-serif`;
  pen.fillStyle = pen.strokeStyle = INK;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.lineCap = 'round';

  const { knob: [kx, ky], grown, dial: [dx, dy], apart, picture: r, type: words } = PLACES[shape];
  for (let v = scale.least; v <= scale.most; v += scale.tick) {
    const big = v % scale.named === 0;
    const turn = turnFor(v);
    const spot = (far: number): [number, number] => [kx + Math.sin(turn) * far * grown, ky - Math.cos(turn) * far * grown];
    pen.lineWidth = (big ? 0.3 : 0.16) * grown;
    pen.beginPath();
    pen.moveTo(...spot(4.75));
    pen.lineTo(...spot(big ? 5.5 : 5.2));
    pen.stroke();
    if (!big) continue;
    pen.font = type(1.75 * grown, 700);
    const [x, y] = spot(7.05);
    pen.fillText(`${v}`, x, y + 0.12);
  }
  pen.font = type(1.9 * grown, 700);
  pen.fillText(scale.unit, kx, ky + 6.5 * grown);

  SURFACES.forEach(({ id, name }, i) => {
    const x = dx + (i - 2) * apart;
    drawPicture(pen, id, x, dy, r);
    pen.fillStyle = INK;
    pen.font = type(words, 700);
    // Clear of the ring, which stands up a little and hides what's right behind its rim.
    pen.fillText(name.toLowerCase(), x, dy + (RING * r) / PICTURE + 0.55 + words * 0.62);
  });
}
