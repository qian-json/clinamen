/** The birch board the block stands on, with a speed knob and a glass thermometer along the front. */
import {
  CanvasTexture, Color, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, Shape,
  SphereGeometry, SRGBColorSpace, Vector2, Vector3, type WebGLRenderer,
} from 'three';
import { COLDEST, WARMEST } from '../play/weather';
import { INK, RED, SNOW } from '../palette';
import type { Block } from './place';
import { THICK } from './surface';
import { BOARD, makeWood } from './wood';

/** Board showing around the block, and the deeper strip in front for the controls. */
const RIM = 3.2;
const DECK = { wide: 14.5, tall: 24 } as const;
const TOP = -THICK;

export const SLOWEST = 10;
export const FASTEST = 45;
/** The knob turns from 7 o'clock to 5 o'clock. Clockwise from the top, radians. */
const SWING = 2.4;
const turnFor = (mph: number): number => ((mph - SLOWEST) / (FASTEST - SLOWEST)) * 2 * SWING - SWING;

export interface Tray {
  object: Group;
  setBlock(block: Block): void;
  setSpeed(mph: number): void;
  setTemperature(degrees: number): void;
  /** Print what's on the block at the edge of the board, in up to three short lines. */
  setName(name: string): void;
  /** Where the controls are, for pointing at them. All in the scene's own metres. */
  knob: Vector3;
  knobSize: number;
  /** Left and right ends of the part of the tube that has numbers. */
  cold: Vector3;
  warm: Vector3;
  width: number;
  depth: number;
  /** Middle of the board, front to back. */
  middle: number;
  table: number;
}

export function makeTray(renderer: WebGLRenderer): Tray {
  const object = new Group();
  const wood = makeWood();
  const board = new Mesh(undefined, wood);
  board.receiveShadow = true;

  const canvas = document.createElement('canvas');
  const print = new CanvasTexture(canvas);
  print.colorSpace = SRGBColorSpace;
  print.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const ink = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: print, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  ink.receiveShadow = true;

  const knob = makeKnob();
  const glass = makeThermometer();
  object.add(board, ink, knob.object, glass.object);
  object.traverse((o) => void (o.frustumCulled = false));

  let made = '';
  let face: Face | null = null;
  const label: Label = { name: '', x: 0, z: 0, size: 1.5 };
  const reprint = () => {
    if (!face) return;
    draw(canvas, face, label);
    print.dispose();
    print.needsUpdate = true;
  };

  const tray: Tray = {
    object,
    knob: new Vector3(), knobSize: 4, cold: new Vector3(), warm: new Vector3(), width: 0, depth: 0, middle: 0, table: TOP - BOARD,
    setBlock({ width: fullWidth, depth: fullDepth, shape, scale, x }) {
      // Made at toy size, then scaled up with the block.
      const [width, depth] = [fullWidth / scale, fullDepth / scale];
      const deck = DECK[shape];
      const [w, d] = [width + RIM * 2, depth + RIM + deck];
      const middle = (deck - RIM) / 2;
      const key = `${w} ${d} ${scale} ${shape === 'tall' && Math.sign(x)}`;
      if (key === made) return;
      made = key;
      object.scale.setScalar(scale);
      Object.assign(tray, { width: w * scale, depth: d * scale, middle: middle * scale, table: (TOP - BOARD) * scale });
      board.geometry.dispose();
      board.geometry = slab(w, d);
      board.position.set(0, TOP - BOARD, middle);

      tray.knobSize = 4.1;
      let [left, right] = [-width / 2 + 28, -width / 2 + 72];
      let glassAt = depth / 2 + deck * 0.53;
      if (shape === 'wide') {
        tray.knob.set(-width / 2 + 9, TOP, glassAt);
        Object.assign(label, { x: -width / 2 + 75.5, z: glassAt, size: 1.5 });
      } else {
        // On a phone the road comes in over one side of the board, so the controls share the other side.
        const edge = x > 0 ? -width / 2 - 1 : -width / 2 + 19;
        glassAt = depth / 2 + 6;
        [left, right] = [edge + 3, edge + 34];
        tray.knob.set(edge + 9, TOP, glassAt + 12);
        Object.assign(label, { x: edge + 19, z: glassAt + 12, size: 2.1 });
      }
      tray.cold.set(left + 3.4, TOP + 0.9, glassAt);
      tray.warm.set(right - 2, TOP + 0.9, glassAt);
      knob.object.position.copy(tray.knob);
      glass.place(left, right, tray);
      ink.position.set(0, TOP + 0.02, depth / 2 + deck / 2);
      ink.scale.set(w, 1, deck);
      face = { width: w, deck, edge: depth / 2, knob: tray.knob.clone(), cold: tray.cold.clone(), warm: tray.warm.clone(), bigger: shape === 'tall' ? 1.2 : 1 };
      reprint();
      for (const spot of [tray.knob, tray.cold, tray.warm]) spot.multiplyScalar(scale);
      tray.knobSize *= scale;
    },
    setName(next) {
      if (next === label.name) return;
      label.name = next;
      reprint();
    },
    setSpeed: (mph) => void (knob.cap.rotation.y = -turnFor(mph)),
    setTemperature: (degrees) => glass.fill((degrees - COLDEST) / (WARMEST - COLDEST)),
  };
  return tray;
}

function slab(width: number, depth: number): ExtrudeGeometry {
  const r = 3;
  const [x, y] = [width / 2, depth / 2];
  const shape = new Shape();
  shape.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  const geometry = new ExtrudeGeometry(shape, { depth: BOARD - 0.3, bevelSize: 0.15, bevelThickness: 0.15, bevelOffset: -0.15, bevelSegments: 2, curveSegments: 10 });
  return geometry.translate(0, 0, 0.15).rotateX(-Math.PI / 2) as ExtrudeGeometry;
}

/** A turned knob with a flat top and one line on it. */
function makeKnob() {
  const object = new Group();
  const cap = new Group();
  // Low enough that the numbers behind it still show.
  const side = [[0, 2], [2.95, 2], [3.25, 1.88], [3.38, 1.6], [3.5, 0.5], [3.75, 0.2], [3.75, 0]].map(([x, y]) => new Vector2(x, y));
  const turned = new LatheGeometry(side.reverse(), 200);
  const at = turned.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const high = at.getY(i);
    if (high < 0.4 || high > 1.7) continue;
    // Shallow flutes all the way round, for fingers.
    const k = 1 + 0.022 * Math.cos(Math.atan2(at.getX(i), at.getZ(i)) * 40);
    at.setXYZ(i, at.getX(i) * k, high, at.getZ(i) * k);
  }
  turned.computeVertexNormals();
  const body = new Mesh(turned, new MeshPhysicalMaterial({ color: SNOW, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 }));
  const line = new Mesh(new PlaneGeometry(0.42, 2.1).rotateX(-Math.PI / 2).translate(0, 2.02, -1.75), new MeshStandardMaterial({ color: INK, roughness: 0.6 }));
  cap.add(body, line);
  body.castShadow = body.receiveShadow = true;
  object.add(cap);
  return { object, cap };
}

const BULB = 1.75;
const TUBE = 0.8;

function makeThermometer() {
  const object = new Group();
  const glass = new MeshPhysicalMaterial({ color: 0xdff1fb, roughness: 0.03, transparent: true, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false });
  glass.onBeforeCompile = (shader) => {
    // Clear in the middle and whiter toward the rim, where you look through more of it. Highlights stay solid.
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
      float gleam = max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b));
      diffuseColor.a = clamp(0.07 + 0.5 * rim + gleam * 1.3, 0.0, 1.0);
      #include <opaque_fragment>`);
  };
  const spirit = new MeshPhysicalMaterial({ color: new Color(RED), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  const long = new CylinderGeometry(1, 1, 1, 24).rotateZ(Math.PI / 2).translate(0.5, 0, 0);
  const round = new SphereGeometry(1, 28, 18);
  const tube = new Mesh(long, glass);
  const end = new Mesh(round, glass);
  const bulb = new Mesh(round, glass);
  const pool = new Mesh(round, spirit);
  const column = new Mesh(long, spirit);
  object.add(column, pool, tube, end, bulb);
  for (const mesh of [tube, bulb]) mesh.castShadow = true;
  bulb.scale.setScalar(BULB);
  pool.scale.setScalar(BULB * 0.8);
  end.scale.setScalar(TUBE);
  let [from, to, start] = [0, 1, 0];
  let full = 0;
  const pour = () => column.scale.set(Math.max(0.01, from + (to - from) * full - start), TUBE * 0.52, TUBE * 0.52);
  return {
    object,
    place(left: number, right: number, tray: Tray) {
      object.position.set(0, TOP + 1, tray.cold.z);
      start = left;
      [from, to] = [tray.cold.x, tray.warm.x];
      for (const mesh of [bulb, pool]) mesh.position.set(left, 0.35, 0);
      for (const mesh of [tube, column]) mesh.position.set(left, 0, 0);
      tube.scale.set(right - left, TUBE, TUBE);
      end.position.set(right, 0, 0);
      pour();
    },
    fill(share: number) {
      full = share;
      pour();
    },
  };
}

/** Where everything on the board's front edge is, at toy size. */
interface Face {
  width: number;
  deck: number;
  edge: number;
  knob: Vector3;
  cold: Vector3;
  warm: Vector3;
  bigger: number;
}
interface Label {
  name: string;
  x: number;
  z: number;
  size: number;
}

/** Numbers and words printed on the board. */
function draw(canvas: HTMLCanvasElement, { width, deck, edge, knob, cold, warm, bigger }: Face, label: Label): void {
  const scale = 2048 / width;
  canvas.width = 2048;
  canvas.height = Math.round(deck * scale);
  const pen = canvas.getContext('2d')!;
  const at = (x: number, z: number): [number, number] => [(x + width / 2) * scale, (z - edge) * scale];
  const type = (size: number, weight = 700) => `${weight} ${size * bigger * scale}px "Overpass Variable", sans-serif`;
  pen.fillStyle = pen.strokeStyle = INK;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.lineCap = 'round';

  for (let mph = SLOWEST; mph <= FASTEST; mph += 1) {
    const big = mph % 10 === 0;
    const half = mph % 5 === 0;
    const turn = turnFor(mph);
    const spot = (r: number) => at(knob.x + Math.sin(turn) * r, knob.z - Math.cos(turn) * r);
    pen.lineWidth = scale * (big ? 0.28 : 0.13);
    pen.beginPath();
    pen.moveTo(...spot(4.35));
    pen.lineTo(...spot(big ? 5.1 : half ? 4.9 : 4.7));
    pen.stroke();
    if (!big) continue;
    pen.font = type(1.7, 800);
    const [x, y] = spot(6.8);
    pen.fillText(String(mph), x, y + 0.1 * scale);
  }
  pen.font = type(1.35, 650);
  pen.fillText('mph', ...at(knob.x, knob.z + 5.4));

  const along = (degrees: number) => cold.x + ((degrees - COLDEST) / (WARMEST - COLDEST)) * (warm.x - cold.x);
  const tight = warm.x - cold.x < 34;
  for (let degrees = COLDEST; degrees <= WARMEST; degrees += 2) {
    const named = tight ? degrees === 0 || degrees === 16 || degrees === 32 || degrees === 50 : (degrees % 10 === 0 && degrees !== 30) || degrees === 32;
    pen.lineWidth = scale * (named ? 0.26 : 0.12);
    pen.beginPath();
    pen.moveTo(...at(along(degrees), cold.z + 1.4));
    pen.lineTo(...at(along(degrees), cold.z + (named ? 2.4 : 2)));
    pen.stroke();
    if (!named) continue;
    pen.font = type(1.6, degrees === 32 ? 900 : 700);
    pen.fillText(`${degrees}°`, ...at(along(degrees) + 0.2, cold.z + 3.7));
  }
  pen.font = type(1.5, 650);
  for (const [word, from, to] of [['ice', COLDEST, 32], ['wet', 36, 42], ['dry', 45, 50]] as const) {
    pen.fillText(word, ...at(along((from + to) / 2), cold.z - 2.7));
    if (to - from < 20) continue;
    pen.lineWidth = scale * 0.12;
    const room = 2.4;
    for (const [a, b] of [[along(from), along((from + to) / 2) - room], [along((from + to) / 2) + room, along(to)]]) {
      pen.beginPath();
      pen.moveTo(...at(a, cold.z - 2.6));
      pen.lineTo(...at(b, cold.z - 2.6));
      pen.stroke();
    }
  }

  // The name, like the title plate on an architect's model.
  pen.textAlign = 'left';
  const lines: string[] = [];
  for (const word of label.name.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= 13) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  const { size } = label;
  pen.font = `800 ${size * scale}px "Overpass Variable", sans-serif`;
  lines.slice(0, 4).forEach((line, i) => pen.fillText(line, ...at(label.x, label.z + (i - (Math.min(4, lines.length) - 1) / 2) * size * 1.15)));
}
