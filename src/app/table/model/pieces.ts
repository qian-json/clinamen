/**
 * Extra road, for when the answer is farther back than the block reaches. Each piece is a slice of the
 * real road with its own birch base. They slide in along the road one after another, like toy track.
 */
import { BufferAttribute, BufferGeometry, Color, Group, Mesh, ShaderMaterial, type IUniform } from 'three';
import { spotAt, stepAside, type Block, type Laid } from './place';
import { sideMaterial, THICK, topMaterial } from './surface';
import { BOARD, makeWood } from './wood';

/** How far two pieces of snow reach into each other, so no light gets through, and bare wood along the sides. */
const LAP = 0.04;
const RIM = 1;
/** Seconds one piece takes to slide in, and how far along it is when the next one sets off. */
const SLIDE = 0.5;
const NEXT = 0.45;
/** Metres it slides. */
const TRAVEL = 34;
/** How far the shade on the table reaches past the wood. */
const SHADE = 9;

export interface Pieces {
  object: Group;
  setBlock(block: Block): void;
  /** Which should be there. With `jump` they're simply there. */
  lay(laid: Laid, jump: boolean): void;
  /** Move on by some seconds. True while something is still sliding. */
  step(seconds: number): boolean;
  /** How settled a piece is, 0 to 1. What stands on it pops up after it lands. */
  landed(index: number): number;
  /** How far a piece has moved away from the others. */
  shift(index: number): { x: number; y: number };
  setShade(colour: Color): void;
}

interface Piece {
  group: Group;
  /** Its shade on the table, which only shows once it has landed. */
  under: Mesh;
  /** 0 away, 1 in place, up to 2 once everything on it has popped up. */
  t: number;
  away: { x: number; z: number };
  /** Where it goes when it stands apart, and how far along that it is, 0 to 1. */
  aside: { x: number; y: number };
  off: number;
}

export function makePieces(own: Record<string, IUniform>): Pieces {
  const object = new Group();
  const [top, side, wood] = [topMaterial(own, true), sideMaterial(own, true), makeWood()];
  const uColour = { value: new Color() };
  const shade = new ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uColour },
    vertexShader: /* glsl */ `attribute vec2 edge; varying vec2 vEdge; void main() { vEdge = edge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec3 uColour; varying vec2 vEdge;
      void main() {
        float a = min(smoothstep(0.0, 1.0, vEdge.x), smoothstep(0.0, 1.0, vEdge.y));
        gl_FragColor = linearToOutputTexel(vec4(uColour, 0.42 * a));
      }`,
  });
  let pieces: Piece[] = [];
  let laid: Laid = { joined: 0, apart: false };
  let built = '';

  const coming = (i: number) => i < laid.joined + (laid.apart ? 1 : 0);
  const offFor = (i: number) => (laid.apart && i === laid.joined ? 1 : 0);

  function pose({ group, under, t, away, aside, off }: Piece): void {
    const k = Math.min(1, t);
    const left = (1 - k) ** 3;
    group.visible = t > 0;
    under.visible = t >= 1;
    group.position.set(away.x * left + aside.x * off, 7 * left, away.z * left - aside.y * off);
  }

  return {
    object,
    setBlock(block) {
      const far = spotAt(block, block.entry - block.most * block.piece);
      const key = [block.x, block.y, block.entry, block.scale, block.other, block.most, far.x, far.y].map((v) => v.toFixed(2)).join();
      if (key === built) return;
      built = key;
      for (const { group } of pieces) group.traverse((part) => void (part instanceof Mesh && part.geometry.dispose()));
      object.clear();
      pieces = Array.from({ length: block.most }, (_, i) => {
        const [from, to] = [block.entry - (i + 1) * block.piece, block.entry - i * block.piece];
        const group = new Group();
        const under = new Mesh(shadeUnder(block, from, to), shade);
        under.renderOrder = -9;
        const snow = [new Mesh(sheet(block, from - LAP, to + LAP), top), new Mesh(walls(block, from - LAP, to, 0), side)];
        const base = new Mesh(plank(block, from, to), wood);
        for (const mesh of [...snow, base]) mesh.receiveShadow = true;
        group.add(under, ...snow, base);
        for (const part of group.children) part.frustumCulled = false;
        object.add(group);
        const { psi } = spotAt(block, from);
        const piece: Piece = { group, under, t: 0, away: { x: -Math.cos(psi) * TRAVEL, z: Math.sin(psi) * TRAVEL }, aside: stepAside(block, i), off: 0 };
        pose(piece);
        return piece;
      });
      laid = { joined: 0, apart: false };
    },
    lay(next, jump) {
      laid = next;
      pieces.forEach((piece, i) => {
        if (jump) piece.t = coming(i) ? 2 : 0;
        if (jump || piece.t === 0) piece.off = offFor(i);
        pose(piece);
      });
    },
    step(seconds) {
      let moving = false;
      pieces.forEach((piece, i) => {
        const near = offFor(i);
        // One that's leaving stays where it is until it's gone.
        if (coming(i) && piece.off !== near) {
          piece.off = near > piece.off ? Math.min(near, piece.off + seconds / SLIDE) : Math.max(near, piece.off - seconds / SLIDE);
          pose(piece);
          moving = true;
        }
        // In order on the way in, and the far one first on the way out.
        const clear = coming(i) ? i === 0 || pieces[i - 1].t >= NEXT : i === pieces.length - 1 || pieces[i + 1].t <= 1 - NEXT;
        const goal = coming(i) ? 2 : 0;
        if (piece.t === goal || !clear) return void (moving ||= piece.t !== goal);
        piece.t = coming(i) ? Math.min(2, piece.t + seconds / SLIDE) : Math.max(0, Math.min(1, piece.t) - seconds / (SLIDE * 0.7));
        pose(piece);
        moving = true;
      });
      return moving;
    },
    landed: (index) => Math.max(0, (pieces[index]?.t ?? 0) - 1),
    shift(index) {
      const { aside, off } = pieces[index] ?? { aside: { x: 0, y: 0 }, off: 0 };
      return { x: aside.x * off, y: aside.y * off };
    },
    setShade: (colour) => void uColour.value.copy(colour),
  };
}

/** A strip of corners along the road: every `step` metres, at each of these distances across it. */
function ribbon(block: Block, from: number, to: number, step: number, across: readonly number[], each: (x: number, y: number, s: number, n: number, psi: number) => void): number {
  const rows = Math.max(1, Math.round((to - from) / step));
  for (let i = 0; i <= rows; i++) {
    const s = from + ((to - from) * i) / rows;
    const a = spotAt(block, Math.floor(s));
    // Between two points of the road, carry on straight.
    const rest = s - Math.floor(s);
    const [x, y] = [a.x + Math.cos(a.psi) * rest, a.y + Math.sin(a.psi) * rest];
    for (const n of across) each(x - n * Math.sin(a.psi), y + n * Math.cos(a.psi), s, n, a.psi);
  }
  return rows;
}

function grid(rows: number, columns: number, index: number[] = [], first = 0): number[] {
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < columns - 1; j++) {
      const a = first + i * columns + j;
      index.push(a, a + columns, a + 1, a + 1, a + columns, a + columns + 1);
    }
  }
  return index;
}

function finish(parts: { position: [number[], number]; normal?: [number[], number] } & Record<string, [number[], number]>, index: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  faceOut(parts.position[0], parts.normal?.[0], index);
  for (const [name, [numbers, size]] of Object.entries(parts)) geometry.setAttribute(name, new BufferAttribute(new Float32Array(numbers), size));
  geometry.setIndex(index);
  return geometry;
}

/** Turn every triangle to face the way its normal points, or up. */
function faceOut(at: number[], normal: number[] | undefined, index: number[]): void {
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const [ux, uy, uz, vx, vy, vz] = [at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2], at[c] - at[a], at[c + 1] - at[a + 1], at[c + 2] - at[a + 2]];
    const [nx, ny, nz] = normal ? normal.slice(a, a + 3) : [0, 1, 0];
    const out = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
    if (out < 0) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  }
}

const spread = (from: number, to: number, step: number): number[] => {
  const steps = Math.round((to - from) / step);
  return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
};

function sheet(block: Block, from: number, to: number): BufferGeometry {
  const [at, normal, road, way]: number[][] = [[], [], [], []];
  const across = spread(...block.reach, 0.5);
  const rows = ribbon(block, from, to, 1, across, (x, y, s, n, psi) => {
    at.push(x, 0, -y);
    normal.push(0, 1, 0);
    road.push(n, s - block.road.curve.start);
    way.push(Math.cos(psi), Math.sin(psi));
  });
  return finish({ position: [at, 3], normal: [normal, 3], road: [road, 2], way: [way, 2] }, grid(rows, across.length));
}

/** The four upright sides. Height runs from 0 at the bottom to 1 at the top. */
function walls(block: Block, from: number, to: number, rim: number): BufferGeometry {
  const [at, normal, road, way]: number[][] = [[], [], [], []];
  const index: number[] = [];
  const [right, left] = [block.reach[0] - rim, block.reach[1] + rim];
  const add = (x: number, y: number, s: number, n: number, psi: number, out: [number, number]) => {
    for (const up of [0, 1]) {
      at.push(x, up, -y);
      normal.push(out[0], 0, -out[1]);
      road.push(n, s - block.road.curve.start);
      way.push(Math.cos(psi), Math.sin(psi));
    }
  };
  for (const n of [right, left]) {
    const first = at.length / 3;
    const facing = n === left ? 1 : -1;
    const rows = ribbon(block, from, to, 1, [n], (x, y, s, _, psi) => add(x, y, s, n, psi, [-Math.sin(psi) * facing, Math.cos(psi) * facing]));
    grid(rows, 2, index, first);
  }
  for (const s of [from, to]) {
    const first = at.length / 3;
    const facing = s === to ? 1 : -1;
    const across = spread(right, left, 0.5);
    ribbon(block, s, s, 1, across, (x, y, _, n, psi) => add(x, y, s, n, psi, [Math.cos(psi) * facing, Math.sin(psi) * facing]));
    grid(across.length - 1, 2, index, first);
  }
  return finish({ position: [at, 3], normal: [normal, 3], road: [road, 2], way: [way, 2] }, index);
}

/** The birch under it, a little wider than the snow. */
function plank(block: Block, from: number, to: number): BufferGeometry {
  const [high, low] = [-THICK * block.scale, -(THICK + BOARD) * block.scale];
  const sides = walls(block, from, to, RIM * block.scale);
  const at = sides.getAttribute('position');
  for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) ? high : low);
  const positions = Array.from(at.array);
  const normals = Array.from(sides.getAttribute('normal').array);
  const index = Array.from(sides.getIndex()!.array);
  const first = positions.length / 3;
  const edge = RIM * block.scale;
  const rows = ribbon(block, from, to, 1, [block.reach[0] - edge, block.reach[1] + edge], (x, y) => {
    positions.push(x, high, -y);
    normals.push(0, 1, 0);
  });
  return finish({ position: [positions, 3], normal: [normals, 3] }, grid(rows, 2, index, first));
}

/** A soft patch of shade on the table, pushed over the way the light falls. */
function shadeUnder(block: Block, from: number, to: number): BufferGeometry {
  const [at, edge]: number[][] = [[], []];
  const [right, left] = [block.reach[0] - SHADE, block.reach[1] + SHADE];
  const level = -(THICK + BOARD) * block.scale + 0.02;
  const rows = ribbon(block, Math.max(0, from - SHADE), to, SHADE / 3, [right, right + 2 * SHADE, left - 2 * SHADE, left], (x, y, s, n) => {
    at.push(x + 3, level, -y + 3);
    edge.push(n === right || n === left ? 0 : 1, (s - from + SHADE) / (2 * SHADE));
  });
  return finish({ position: [at, 3], edge: [edge, 2] }, grid(rows, 4));
}
