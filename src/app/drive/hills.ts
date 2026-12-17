/**
 * The real hills and mountains behind the road, in the same season and light as the road itself. Land close to the road is
 * the stage's own.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, type Scene, type ShaderMaterial } from 'three';
import { metresPerUnit, TILE_UNITS, toUnits, type LatLon } from '../../core/road/geo';
import { overdue, type Work } from '../../core/world/pieces';
import { END } from '../../core/world/shade';
import { DEEPEST, loadHeights, SIDE } from '../map/heights';
import { stageLight } from './light';

/** Height above the sea in metres, at a spot in map units. */
export type Land = (x: number, y: number) => number;

/** `sharp` is true when it's good enough for the slopes right beside the road. */
export interface RealLand {
  height: Land;
  sharp: boolean;
}

/** Spokes and rings of the mesh, and where it begins and ends, in metres from the curve. */
const FINE = { spokes: 840, rings: 104 }, COARSE = { spokes: 480, rings: 70 };
const [NEAR, FAR] = [420, 15_000];
/** Where the stage's own land has the real shape, this comes up from under it here, in metres from the road. That one ends at 900. */
const MEET = { from: 600, over: 250 } as const;
/** The stage sees 6 km. Land farther than this is drawn closer and smaller, so it looks exactly the same. */
const TRUE = 2200;
const REACH = 3200;

interface Spot { x: number; y: number; z: number }

export interface Hills {
  /**
   * `middle` is where the curve's middle sits in the simulation's metres, `along` some spots on the whole drawn road.
   * `pines` is the share of conifers in the woods. `met` is true when the stage's own land has the real shape too, so the two meet.
   * It's done a ring at a time, and the old hills stay until the new ones are all there. */
  build(land: Land, at: LatLon, pines: number, middle: Spot, along: readonly Spot[], met: boolean): Work;
  clear(): void;
}

const VERTEX = /* glsl */ `
  attribute vec3 slope;
  attribute vec2 land;
  varying vec3 vSlope, vPos;
  varying vec2 vLand;
  void main() {
    vLand = land;
    vSlope = slope;
    vPos = position;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
  }`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uGrass, uGrassDark, uNeedle, uNeedleDark, uLeaf, uLeafDark;
  uniform float uPines, uDry;
  varying vec3 vSlope, vPos;
  varying vec2 vLand;
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  /** Ridges and gullies, from buttresses down to boulders. Each size runs a different way, so no pattern shows. */
  float crags(vec2 p, float away) {
    float sum = 0.0, size = 1.0;
    mat2 turn = mat2(0.8, -0.6, 0.6, 0.8);
    p /= 260.0;
    for (int i = 0; i < 5; i++) {
      sum += noise(p) * size * (1.0 - smoothstep(0.5, 1.6, away * exp2(float(i)) / 90000.0));
      p = turn * p * 2.07 + 11.0;
      size *= 0.5;
    }
    return sum;
  }
  void main() {
    // Where this really is, however close it's drawn.
    vec2 world = vPos.xz * vLand.y;
    float away = vLand.x;
    vec3 plain = normalize(vSlope * vec3(1.3, 1.0, 1.3));
    // Steep ground is broken ground. Meadows stay smooth.
    float rough = smoothstep(0.01, 0.14, 1.0 - plain.y), e = 2.5 + away * 0.0016, here = crags(world, away);
    vec2 lean = vec2(crags(world + vec2(e, 0.0), away) - here, crags(world + vec2(0.0, e), away) - here) / e;
    vec3 n = normalize(plain - vec3(lean.x, 0.0, lean.y) * (6.0 + 30.0 * rough));
    float grain = noise(world / 23.0);
    vec3 open = mix(mix(uGrassDark, uGrass, 0.35 + 0.65 * grain), vec3(0.84, 0.88, 0.93), uWinter);
    float rock = smoothstep(0.2, 0.3, 1.0 - n.y + (here - 1.0) * 0.6 + (grain - 0.5) * 0.14) * rough;
    vec3 albedo = mix(open, mix(vec3(0.3, 0.29, 0.27), vec3(0.2, 0.23, 0.28), uWinter), rock * 0.8);
    // Nobody asked the map where the woods are. Most hills have some, and less of it up high.
    // At the edges they thin out tree by tree.
    float thick = smoothstep(0.34, 0.62, noise(world / 640.0) * 0.6 + noise(world / 210.0) * 0.4 + 0.06 - max(0.0, vPos.y - 260.0) * 0.0009);
    float woods = smoothstep(-0.14, 0.14, thick * 1.3 - 0.12 - uDry * 0.9 - (noise(world / 11.0) * 0.6 + noise(world / 5.0) * 0.4));
    float crowns = noise(world / 9.0) * 0.5 + noise(world / 4.0) * 0.5;
    vec3 needles = mix(uNeedleDark * 0.7, uNeedle, smoothstep(0.25, 0.7, crowns)), leaves = mix(uLeafDark * 0.75, uLeaf, smoothstep(0.25, 0.7, crowns));
    vec3 trees = mix(leaves, needles, smoothstep(0.0, 0.5, uPines + (noise(world / 60.0) - 0.5) * 0.5)) * mix(1.0, 1.25, uWinter);
    albedo = mix(albedo, trees, woods * 0.9);
    vec3 c = albedo * (skyLight(n) + uKey * max(0.0, dot(n, uKeyDir)));
    // As hazy as the stage's own land where that ends, and then fading slower than fog this thick would have it, or
    // nobody would ever see a mountain.
    vec3 d = vPos - cameraPosition;
    float clear = (1.0 - hazeAmount(cameraPosition + d * min(1.0, 650.0 / length(d)))) * exp(-max(0.0, away - 650.0) * uFog.x * 0.1);
    d = normalize(d);
    gl_FragColor = finish(mix(c, hazeColor(d), 1.0 - clear), 1.0);
    ${END}
  }`;

export function createHills(scene: Scene, low: boolean): Hills {
  let mesh: Mesh<BufferGeometry, ShaderMaterial> | null = null;
  const { spokes: SPOKES, rings: RINGS } = low ? COARSE : FINE;
  const clear = (): void => {
    mesh?.geometry.dispose();
    mesh?.material.dispose();
    mesh?.removeFromParent();
    mesh = null;
  };
  return {
    clear,
    *build(land, at, pines, middle, along, met) {
      const home = toUnits(at), unit = metresPerUnit(at.lat), level = land(home.x, home.y);
      const count = SPOKES * RINGS;
      const [position, about, slope] = [new Float32Array(count * 3), new Float32Array(count * 2), new Float32Array(count * 3)];
      const rises = new Float32Array(count);
      const radius = Array.from({ length: RINGS }, (_, j) => NEAR * (FAR / NEAR) ** (j / (RINGS - 1)));
      const turn = Array.from({ length: SPOKES }, (_, i) => [Math.cos((i / SPOKES) * 2 * Math.PI), Math.sin((i / SPOKES) * 2 * Math.PI)]);
      for (let j = 0; j < RINGS; j++) {
        const r = radius[j];
        for (let i = 0; i < SPOKES; i++) {
          if (overdue()) yield;
          const [east, north] = [turn[i][0] * r, turn[i][1] * r];
          // Near the road, all of it, the land goes under the stage's own.
          let [least, lies] = [Infinity, 0];
          for (const spot of along) {
            const gap = (middle.x + east - spot.x) ** 2 + (middle.y + north - spot.y) ** 2;
            if (gap < least) [least, lies] = [gap, spot.z];
          }
          const away = Math.sqrt(least);
          const part = Math.min(1, Math.max(0, met ? (away - MEET.from) / MEET.over : (away - NEAR) / 650));
          const eased = part * part * (3 - 2 * part);
          const [x, y] = [home.x + east / unit, home.y - north / unit];
          const k = j * SPOKES + i;
          rises[k] = met ? middle.z + land(x, y) - level - 1.5 - 14 * (1 - eased) : middle.z + (land(x, y) - level) * eased + (lies - middle.z - 14) * (1 - eased);
          const drawn = r < TRUE ? r : TRUE + (1 - Math.exp((TRUE - r) / 4500)) * REACH;
          [position[k * 3], position[k * 3 + 1], position[k * 3 + 2]] = [middle.x + (east * drawn) / r, (rises[k] * drawn) / r, -(middle.y + (north * drawn) / r)];
          [about[k * 2], about[k * 2 + 1]] = [r, r / drawn];
        }
        yield;
      }
      for (let j = 0; j < RINGS; j++) {
        const [a, b] = [Math.max(0, j - 1), Math.min(RINGS - 1, j + 1)];
        for (let i = 0; i < SPOKES; i++) {
          const k = j * SPOKES + i;
          const out = (rises[b * SPOKES + i] - rises[a * SPOKES + i]) / (radius[b] - radius[a]);
          const round = (rises[j * SPOKES + ((i + 1) % SPOKES)] - rises[j * SPOKES + ((i + SPOKES - 1) % SPOKES)]) / ((4 * Math.PI * radius[j]) / SPOKES);
          const [c, s] = turn[i];
          const [east, north] = [out * c - round * s, out * s + round * c];
          const long = Math.hypot(east, north, 1);
          [slope[k * 3], slope[k * 3 + 1], slope[k * 3 + 2]] = [-east / long, 1 / long, north / long];
        }
        if (j % 8 === 7) yield;
      }
      const index = new Uint32Array(SPOKES * (RINGS - 1) * 6);
      let next = 0;
      for (let j = 0; j < RINGS - 1; j++) {
        for (let i = 0; i < SPOKES; i++) {
          const [a, b] = [j * SPOKES + i, j * SPOKES + ((i + 1) % SPOKES)];
          [index[next], index[next + 1], index[next + 2], index[next + 3], index[next + 4], index[next + 5]] = [a, b, a + SPOKES, b, b + SPOKES, a + SPOKES];
          next += 6;
        }
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(position, 3));
      g.setAttribute('land', new BufferAttribute(about, 2));
      g.setAttribute('slope', new BufferAttribute(slope, 3));
      g.setIndex(new BufferAttribute(index, 1));
      clear();
      mesh = new Mesh(g, stageLight(scene, low).material({ side: DoubleSide, own: { uPines: { value: pines } }, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
      mesh.frustumCulled = false;
      scene.add(mesh);
    },
  };
}

/** Levels of the squares to fetch: far ones are about 15 km to a side in the US, and sharp ones a quarter of that. */
const WIDE = 11;
/** How much of a sharp square's side it takes to go from one to the other at the edge, so there's no step. */
const SEAM = 0.15;

/** Four squares of heights around a spot, and how far inside them another spot lies, as a share of a square's side. */
async function squaresAround(at: LatLon, zoom: number): Promise<{ height: Land; inside: Land } | null> {
  const size = TILE_UNITS * 2 ** (14 - zoom), home = toUnits(at);
  const column = Math.round(home.x / size) - 1, row = Math.round(home.y / size) - 1;
  const squares = await Promise.all([0, 1, 2, 3].map((i) => loadHeights(zoom, column + (i & 1), row + (i >> 1)).catch(() => null)));
  if (squares.some((square) => !square)) return null;
  // The sample after a square's last one is the next square's first. Without that there's a step between them.
  const sample = (i: number, j: number): number => {
    const a = Math.min(2 * SIDE - 1, i), b = Math.min(2 * SIDE - 1, j);
    return squares[(a >= SIDE ? 1 : 0) + (b >= SIDE ? 2 : 0)]![(b % SIDE) * SIDE + (a % SIDE)];
  };
  return {
    inside: (x, y) => 1 - Math.max(Math.abs(x / size - column - 1), Math.abs(y / size - row - 1)),
    height(x, y) {
      // A height belongs to the middle of its pixel, as it does for the road.
      const u = Math.max(0, Math.min(2 * SIDE - 1, (x / size - column) * SIDE - 0.5)), v = Math.max(0, Math.min(2 * SIDE - 1, (y / size - row) * SIDE - 0.5));
      const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
      return (sample(i, j) * (1 - fx) + sample(i + 1, j) * fx) * (1 - fy) + (sample(i, j + 1) * (1 - fx) + sample(i + 1, j + 1) * fx) * fy;
    },
  };
}

/** The land around a curve, sharp close by. Null when it can't be had. */
export async function fetchLand(at: LatLon): Promise<RealLand | null> {
  const [wide, sharp] = await Promise.all([squaresAround(at, WIDE), squaresAround(at, DEEPEST)]);
  if (!wide) return null;
  if (!sharp) return { height: wide.height, sharp: false };
  return {
    sharp: true,
    height(x, y) {
      const part = Math.max(0, Math.min(1, sharp.inside(x, y) / SEAM));
      return part === 0 ? wide.height(x, y) : part === 1 ? sharp.height(x, y) : wide.height(x, y) * (1 - part) + sharp.height(x, y) * part;
    },
  };
}
