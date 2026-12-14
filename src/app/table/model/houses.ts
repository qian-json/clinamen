/** The real buildings around the curve, as little toy houses. They come late or never, so nothing else waits for them. */
import {
  BufferAttribute, BufferGeometry, Color, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, Object3D, type Group, type IUniform,
} from 'three';
import type { Footprint, SideStreet } from './around';
import { beside, type Cut } from './cut';
import { grow, sizeAt, type Growing } from './grow';
import { SLIM } from './field';
import { groundHeight } from './land';
import { dice } from './random';
import { SEASON_GLSL, type Season } from './season';
import { pastEdge, roomMade, type Block, type View } from './view';

const MOST = 260;
/** Bigger than this in square metres and it has a flat roof. */
const FLAT = 420;
const WALLS = ['#c8bda6', '#b05a45', '#7f9fb5', '#d9c088', '#93a98c', '#c98a62', '#e3e2da', '#5f7f99'].map((c) => new Color(c));
const ROOFS = ['#4b4f55', '#6d4a3d', '#3f5560', '#7a5a45'].map((c) => new Color(c));
/** Seconds for the last one to follow the first when they all come at once. */
const SPREAD = 0.6;

interface House extends Growing {
  x: number;
  y: number;
  n: number;
  out: { x: number; y: number };
  turn: number;
  long: number;
  wide: number;
  tall: number;
  flat: boolean;
  /** It stands between you and the road. */
  front: boolean;
  /** It gives way to a more important neighbour once it's drawn this much bigger than the land. */
  crowded: number;
  wait: number;
}

export interface Houses {
  build(block: Block, cut: Cut, buildings: readonly Footprint[], streets: readonly SideStreet[]): void;
  /** Is this spot, in real metres, inside somebody's house or garden? */
  covers(x: number, y: number): boolean;
  place(view: View, season: Season): void;
  /** True while some are still popping up. */
  step(seconds: number): boolean;
  dispose(): void;
}

export function makeHouses(parent: Group, season: Season): Houses {
  const paint = new MeshStandardMaterial({ roughness: 0.78, flatShading: true });
  const own: Record<string, IUniform> = season.uniforms;
  paint.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float part; attribute vec3 wall, roof;\nvarying vec3 vWall, vRoof; varying float vPart, vChange, vSnowy;\n${SEASON_GLSL}`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vec2 stands = vec2(instanceMatrix[3].x, -instanceMatrix[3].z);
        vChange = changeAt(stands, 0.0);
        vSnowy = snowyAt(stands);
        vPart = part; vWall = wall; vRoof = roof;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWall, vRoof; varying float vPart, vChange, vSnowy;\n${SEASON_GLSL}
        /** How dark the day is: windows light up in rain, snow and the blue hour. */
        float duskOf(float id) { return id < 0.5 ? 0.0 : id < 1.5 ? 0.8 : id < 2.5 ? 0.35 : 1.0; }`)
      .replace('#include <color_fragment>', /* glsl */ `
        bool glass = vPart > 2.5, trim = vPart > 1.5 && !glass, roofed = vPart > 0.5 && vPart < 1.5;
        float dusk = mix(duskOf(uChange.x), duskOf(uChange.y), vChange);
        diffuseColor.rgb = glass ? mix(vec3(0.05, 0.08, 0.11), vec3(0.95, 0.60, 0.22), dusk) : trim ? vec3(0.06, 0.08, 0.10) : roofed ? mix(vRoof, vec3(0.91, 0.94, 0.98), vSnowy) : vWall;`)
      .replace('#include <emissivemap_fragment>', 'if (glass) totalEmissiveRadiance += vec3(0.95, 0.52, 0.14) * dusk * 0.7;');
  };
  const kinds = [gabled(), flatTopped()].map((shape) => {
    for (const name of ['wall', 'roof']) shape.setAttribute(name, new InstancedBufferAttribute(new Float32Array(MOST * 3), 3));
    const mesh = new InstancedMesh(shape, paint, MOST);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    parent.add(mesh);
    return mesh;
  });

  let houses: House[] = [];
  let block: Block;
  let other = 1;
  let age = 0;
  const spot = new Object3D();

  return {
    build(next, cut, buildings, streets) {
      [block, other, age] = [next, cut.other, 0];
      const found = buildings.filter(({ area }) => area > 24).map(({ corners, area }) => {
        const box = boxAround(corners);
        const { n, out } = beside(cut, box.x, box.y);
        const roll = dice(Math.round(box.x * 7 + box.y * 13))();
        const tall = area < 60 ? 2.6 : area < FLAT ? 4 + roll * 1.2 : 6 + roll * 4;
        const front = block.shape === 'wide' && out.y < -0.5;
        return { ...box, n, out, front, tall: front ? Math.min(tall, 3) : tall, flat: area > FLAT, crowded: Infinity, wait: 0, area, up: 0, wanted: false };
      });
      // The ones by the road matter most, and big ones more than sheds.
      found.sort((a, b) => Math.abs(a.n) - 2 * Math.sqrt(a.area) - Math.abs(b.n) + 2 * Math.sqrt(b.area));
      const kept: House[] = [];
      for (const house of found) {
        if (kept.length >= MOST) break;
        // How much bigger it can be drawn before it touches the road, a street or a neighbour.
        house.crowded = (Math.abs(house.n) - 6) / reachOf(house, house.out.x, house.out.y);
        for (const { line } of streets) {
          for (const p of line) {
            const far = Math.hypot(p.x - house.x, p.y - house.y);
            if (far < 40) house.crowded = Math.min(house.crowded, Math.max(0, far - p.half * SLIM) / reachOf(house, (p.x - house.x) / (far || 1), (p.y - house.y) / (far || 1)));
          }
        }
        for (const near of kept) house.crowded = Math.min(house.crowded, touching(house, near));
        house.wait = (kept.length / MOST) * SPREAD;
        if (house.crowded > 0.9) kept.push(house);
      }
      houses = kept;
    },
    covers: (x, y) => houses.some((one) => Math.hypot(one.x - x, one.y - y) < 5 + Math.hypot(one.long, one.wide) * 0.6),
    place(view, now) {
      const counts = [0, 0];
      // Toy houses are drawn bigger than the land under them, about as much as the road is.
      const bigger = Math.max(1, (view.lane / view.zoom) ** 0.85);
      for (const house of houses) {
        const { x, y, n, out, turn, long, wide, tall, flat, front, crowded, wait } = house;
        const room = roomMade(view, n, other);
        const [bx, by] = [x * view.zoom + view.x + out.x * room, y * view.zoom + view.y + out.y * room];
        const size = view.zoom * bigger;
        const half = (Math.hypot(long, wide) / 2) * size;
        const edge = Math.min(block.width / 2 - Math.abs(bx), block.depth / 2 - Math.abs(by)) - half;
        // Seen from above at this angle, a house hides the ground behind it for a bit more than its own height.
        const hides = front && pastEdge(view, n, other) - reachOf(house, out.x, out.y) * size < tall * (flat ? 1.5 : 2.2) * size;
        house.wanted = age > wait && bigger < crowded * 1.12 && edge > 0.8 && half > 0.7 && !hides;
        if (!house.up || edge < 0) continue;
        const grown = sizeAt(house.up);
        const kind = flat ? 1 : 0;
        const i = counts[kind]++;
        const past = pastEdge(view, n, other);
        spot.position.set(bx, groundHeight(view, x, y, past, now.snowy(bx, by) > 0.5) - 0.15, -by);
        spot.rotation.y = turn;
        spot.scale.set(long, tall * 1.15, wide).multiplyScalar(size * grown);
        spot.updateMatrix();
        kinds[kind].setMatrixAt(i, spot.matrix);
        const pick = dice(Math.round(x * 31 + y * 17));
        for (const [name, list] of [['wall', WALLS], ['roof', ROOFS]] as const) list[Math.floor(pick() * list.length)].toArray(kinds[kind].geometry.getAttribute(name).array, i * 3);
      }
      kinds.forEach((mesh, k) => {
        mesh.count = counts[k];
        mesh.instanceMatrix.needsUpdate = true;
        for (const name of ['wall', 'roof']) mesh.geometry.getAttribute(name).needsUpdate = true;
      });
    },
    step(seconds) {
      const coming = houses.length > 0 && age < SPREAD;
      age += seconds;
      return grow(houses, seconds) || coming;
    },
    dispose() {
      for (const mesh of kinds) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      paint.dispose();
    },
  };
}

/** How far a house reaches from its middle in some direction. */
const reachOf = ({ turn, long, wide }: House, x: number, y: number): number =>
  (Math.abs(x * Math.cos(turn) + y * Math.sin(turn)) * long + Math.abs(y * Math.cos(turn) - x * Math.sin(turn)) * wide) / 2;

/** How many times bigger two houses could be before they touch. The best of the four ways their walls face is the true one. */
function touching(a: House, b: House): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  let most = 0;
  for (const turn of [a.turn, a.turn + Math.PI / 2, b.turn, b.turn + Math.PI / 2]) {
    const [x, y] = [Math.cos(turn), Math.sin(turn)];
    most = Math.max(most, Math.abs(dx * x + dy * y) / (reachOf(a, x, y) + reachOf(b, x, y)));
  }
  return most;
}

/** The smallest box around an outline, lined up with its longest wall. */
function boxAround(corners: Footprint['corners']): Pick<House, 'x' | 'y' | 'turn' | 'long' | 'wide'> {
  let [turn, longest] = [0, 0];
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    if (long > longest) [longest, turn] = [long, Math.atan2(b.y - a.y, b.x - a.x)];
  });
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [us, vs] = [corners.map((p) => p.x * c + p.y * s), corners.map((p) => p.y * c - p.x * s)];
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
  const across = u1 - u0 >= v1 - v0;
  return { x: u * c - v * s, y: u * s + v * c, turn: across ? turn : turn + Math.PI / 2, long: Math.max(u1 - u0, v1 - v0), wide: Math.min(u1 - u0, v1 - v0) };
}

/** Flat faces, each with a number for what it's made of: 0 wall, 1 roof, 2 trim, 3 glass. */
class Faces {
  private readonly at: number[] = [];
  private readonly part: number[] = [];

  face(part: number, ...corners: [number, number, number][]): this {
    for (let i = 1; i < corners.length - 1; i++) {
      for (const k of [0, i, i + 1]) {
        this.at.push(...corners[k]);
        this.part.push(part);
      }
    }
    return this;
  }
  /** A box from one corner to the other, without its floor. */
  box(part: number, [x0, y0, z0]: [number, number, number], [x1, y1, z1]: [number, number, number]): this {
    return this.face(part, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]).face(part, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0])
      .face(part, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]).face(part, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0])
      .face(part, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
  }
  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.at), 3));
    geometry.setAttribute('part', new BufferAttribute(new Float32Array(this.part), 1));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** One unit long and wide, with walls one unit high. The ridge runs along it. */
function gabled(): BufferGeometry {
  const faces = new Faces();
  const [wall, ridge, over, lip] = [1, 1.62, 0.07, 0.07];
  const low = wall - (over * (ridge - wall)) / 0.5;
  faces.face(0, [-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, wall, 0.5], [-0.5, wall, 0.5]).face(0, [0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, wall, -0.5], [0.5, wall, -0.5]);
  faces.face(0, [0.5, 0, 0.5], [0.5, 0, -0.5], [0.5, wall, -0.5], [0.5, ridge, 0], [0.5, wall, 0.5]).face(0, [-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, wall, 0.5], [-0.5, ridge, 0], [-0.5, wall, -0.5]);
  const [a, b, z] = [-0.5 - over, 0.5 + over, 0.5 + over];
  faces.face(1, [a, low + lip, z], [b, low + lip, z], [b, ridge + lip, 0], [a, ridge + lip, 0]).face(1, [b, low + lip, -z], [a, low + lip, -z], [a, ridge + lip, 0], [b, ridge + lip, 0]);
  for (const side of [1, -1]) {
    const run = (points: [number, number, number][]) => faces.face(1, ...(side > 0 ? points : points.reverse()));
    run([[a, low, z * side], [b, low, z * side], [b, low + lip, z * side], [a, low + lip, z * side]]);
    run([[b, low, z * side], [b, ridge, 0], [b, ridge + lip, 0], [b, low + lip, z * side]]);
    run([[a, ridge, 0], [a, low, z * side], [a, low + lip, z * side], [a, ridge + lip, 0]]);
  }
  // Three windows and a door on each long side, one window in each end.
  for (const side of [1, -1]) {
    const z0 = 0.505 * side;
    const pane = (part: number, x: number, w: number, y0: number, y1: number, proud: number) => {
      const [p, q, deep] = [(x - w) * side, (x + w) * side, z0 + proud * side];
      faces.face(part, [p, y0, deep], [q, y0, deep], [q, y1, deep], [p, y1, deep]);
    };
    for (const x of [-0.33, 0.02, 0.36]) {
      pane(2, x, 0.085, 0.36, 0.8, 0);
      pane(3, x, 0.06, 0.41, 0.75, 0.006);
    }
    pane(2, -0.155, 0.055, 0, 0.66, 0);
    const x0 = 0.505 * side;
    const end = (part: number, w: number, y0: number, y1: number, proud: number) =>
      faces.face(part, [x0 + proud * side, y0, w * side], [x0 + proud * side, y0, -w * side], [x0 + proud * side, y1, -w * side], [x0 + proud * side, y1, w * side]);
    end(2, 0.14, 0.4, 0.86, 0);
    end(3, 0.1, 0.45, 0.81, 0.006);
  }
  return faces.box(2, [0.2, 1.1, -0.28], [0.29, 1.86, -0.14]).build();
}

/** Shops, schools and barns: a flat roof with a low edge, and two rows of windows. */
function flatTopped(): BufferGeometry {
  const faces = new Faces().box(0, [-0.5, 0, -0.5], [0.5, 1, 0.5]).box(1, [-0.515, 0.97, -0.515], [0.515, 1.06, 0.515]).box(2, [0.12, 1.06, -0.2], [0.28, 1.2, 0.02]);
  for (const side of [1, -1]) {
    const deep = 0.506 * side;
    for (const up of [0.2, 0.6]) {
      for (let i = 0; i < 7; i++) {
        const x = (-0.42 + i * 0.14) * side;
        const w = 0.045 * side;
        faces.face(3, [x - w, up, deep], [x + w, up, deep], [x + w, up + 0.22, deep], [x - w, up + 0.22, deep]);
        if (i % 2) continue;
        faces.face(3, [deep, up, -x + w], [deep, up, -x - w], [deep, up + 0.22, -x - w], [deep, up + 0.22, -x + w]);
      }
    }
  }
  return faces.build();
}
