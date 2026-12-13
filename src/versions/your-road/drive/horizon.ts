/**
 * The real mountains behind the road. The road itself is drawn flat, because that's how the cars are
 * worked out, but the land around it rises where it really does, on the side where it really is.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, ShaderMaterial, Vector3 } from 'three';
import { metresPerUnit, TILE_UNITS, toUnits, type LatLon } from '../../../core/road/geo';
import { loadHeights, SIDE } from '../map/heights';

/** The land around a curve: height above the sea in metres and how wooded it is from 0 to 1, at a spot in map units. */
export interface Land {
  height(x: number, y: number): number | null;
  woods(x: number, y: number): number;
}

/** Spokes and rings of the mesh, and where it begins and ends, in metres from the curve. */
const [SPOKES, RINGS] = matchMedia('(pointer: coarse)').matches ? [480, 70] : [840, 104];
const [NEAR, FAR] = [420, 15_000];
/** The stage sees 6 km. Land farther than this is drawn closer and smaller, so it looks exactly the same. */
const TRUE = 2200;
const REACH = 3200;

interface Spot { x: number; y: number }

export interface Horizon {
  readonly mesh: Mesh;
  /**
   * `middle` is where the curve's middle sits in the simulation's metres, `from` is where the drawn road begins, and
   * `sun` points at the sun in three.js space.
   */
  build(land: Land, at: LatLon, middle: Spot, from: Spot, sun: Vector3): void;
  hide(): void;
}

export function createHorizon(): Horizon {
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { uSun: { value: new Vector3() } },
    vertexShader: /* glsl */ `
      attribute vec3 land;
      attribute vec3 slope;
      varying vec3 vLand, vSlope, vAt;
      void main() {
        vLand = land;
        vSlope = slope;
        vAt = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      varying vec3 vLand, vSlope, vAt;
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
        for (int i = 0; i < 6; i++) {
          sum += noise(p) * size * (1.0 - smoothstep(0.5, 1.6, away * exp2(float(i)) / 90000.0));
          p = turn * p * 2.07 + 11.0;
          size *= 0.5;
        }
        return sum;
      }
      void main() {
        // Where this really is, however close it's drawn.
        vec2 world = vAt.xz * vLand.z;
        float away = vLand.x;
        vec3 plain = normalize(vSlope * vec3(1.3, 1.0, 1.3));
        float steep = 1.0 - plain.y;
        // Steep ground is broken ground. Meadows stay smooth.
        float rough = smoothstep(0.01, 0.14, steep);
        float e = 2.5 + away * 0.0016;
        float here = crags(world, away);
        vec2 lean = vec2(crags(world + vec2(e, 0.0), away) - here, crags(world + vec2(0.0, e), away) - here) / e;
        vec3 n = normalize(plain - vec3(lean.x, 0.0, lean.y) * (6.0 + 30.0 * rough));
        float grain = noise(world / 23.0);
        float lit = max(0.0, dot(n, uSun)) / uSun.y;
        // The same snow, shade and spruce as on the map.
        vec3 shade = mix(vec3(0.5, 0.61, 0.79), vec3(0.74, 0.81, 0.91), clamp(lit * 0.7 + 0.2, 0.0, 1.0));
        vec3 colour = lit < 1.0 ? mix(shade, vec3(0.9, 0.93, 0.965), smoothstep(0.1, 1.0, lit)) : mix(vec3(0.9, 0.93, 0.965), vec3(1.0, 0.985, 0.95), smoothstep(1.0, 1.9, lit));
        float rock = smoothstep(0.2, 0.3, 1.0 - n.y + (here - 1.0) * 0.6 + (grain - 0.5) * 0.14);
        colour = mix(colour, mix(vec3(0.3, 0.37, 0.49), vec3(0.57, 0.56, 0.57), clamp(lit * 0.8, 0.0, 1.0)), rock * rough * 0.78);
        float woods = smoothstep(0.42, 0.55, vLand.y + (grain - 0.5) * 0.45);
        float trees = 0.62 + 0.38 * noise(world / 7.0);
        colour = mix(colour, mix(vec3(0.16, 0.25, 0.32), vec3(0.4, 0.5, 0.54), clamp(lit * 0.7, 0.0, 1.0)) * trees, woods * 0.88);
        // Cold air turns far things pale blue.
        float haze = 1.0 - exp(-away / 11000.0) * (1.0 - 0.34 * exp(-max(0.0, vAt.y) / 70.0));
        colour = mix(colour, vec3(0.76, 0.86, 0.955), haze);
        gl_FragColor = vec4(colour, 1.0);
      }`,
  });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.visible = false;

  return {
    mesh,
    build(land, at, middle, from, sun) {
      const home = toUnits(at);
      const unit = metresPerUnit(at.lat);
      const level = land.height(home.x, home.y);
      if (level === null) return;
      const back = { x: from.x - middle.x, y: from.y - middle.y };
      const count = SPOKES * RINGS;
      const [position, about, slope] = [new Float32Array(count * 3), new Float32Array(count * 3), new Float32Array(count * 3)];
      const rises = new Float32Array(count);
      const radius = Array.from({ length: RINGS }, (_, j) => NEAR * (FAR / NEAR) ** (j / (RINGS - 1)));
      const turn = Array.from({ length: SPOKES }, (_, i) => [Math.cos((i / SPOKES) * 2 * Math.PI), Math.sin((i / SPOKES) * 2 * Math.PI)]);
      for (let j = 0; j < RINGS; j++) {
        const r = radius[j];
        for (let i = 0; i < SPOKES; i++) {
          const [east, north] = [turn[i][0] * r, turn[i][1] * r];
          // Near the road, all of it, the land eases down to the flat the cars drive on.
          const along = Math.max(0, Math.min(1, (east * back.x + north * back.y) / (back.x ** 2 + back.y ** 2)));
          const away = Math.hypot(east - back.x * along, north - back.y * along);
          const part = Math.min(1, Math.max(0, (away - NEAR) / 650));
          const eased = part * part * (3 - 2 * part);
          const [x, y] = [home.x + east / unit, home.y - north / unit];
          const k = j * SPOKES + i;
          rises[k] = ((land.height(x, y) ?? level) - level) * eased - 14 * (1 - eased);
          const drawn = r < TRUE ? r : TRUE + (1 - Math.exp((TRUE - r) / 4500)) * REACH;
          position.set([middle.x + (east * drawn) / r, (rises[k] * drawn) / r, -(middle.y + (north * drawn) / r)], k * 3);
          about.set([r, r > 700 ? land.woods(x, y) : 0, r / drawn], k * 3);
        }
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
          slope.set([-east / long, 1 / long, north / long], k * 3);
        }
      }
      const index = new Uint32Array(SPOKES * (RINGS - 1) * 6);
      let next = 0;
      for (let j = 0; j < RINGS - 1; j++) {
        for (let i = 0; i < SPOKES; i++) {
          const [a, b] = [j * SPOKES + i, j * SPOKES + ((i + 1) % SPOKES)];
          index.set([a, b, a + SPOKES, b, b + SPOKES, a + SPOKES], next);
          next += 6;
        }
      }
      mesh.geometry.dispose();
      mesh.geometry = new BufferGeometry();
      mesh.geometry.setAttribute('position', new BufferAttribute(position, 3));
      mesh.geometry.setAttribute('land', new BufferAttribute(about, 3));
      mesh.geometry.setAttribute('slope', new BufferAttribute(slope, 3));
      mesh.geometry.setIndex(new BufferAttribute(index, 1));
      material.uniforms.uSun.value.copy(sun).normalize();
      mesh.visible = true;
    },
    hide() {
      mesh.visible = false;
    },
  };
}

/** How many trees belong around a curve, from 0 to 1, going by the woods on the map within shouting distance. */
export function woodsAround(land: Land, at: LatLon): number {
  const home = toUnits(at);
  const unit = metresPerUnit(at.lat);
  let sum = 0;
  for (let i = 0; i < 24; i++) {
    const [turn, away] = [i * 2.4, 60 + (i % 4) * 60];
    sum += land.woods(home.x + (Math.cos(turn) * away) / unit, home.y + (Math.sin(turn) * away) / unit);
  }
  return 0.1 + (sum / 24) * 0.65;
}

/** Level of the squares to fetch, about 10 km to a side in the US. */
const ZOOM = 11;

/** The land around a curve that isn't on the map right now: four squares of heights. Null when they can't be had. */
export async function fetchLand(at: LatLon): Promise<Land | null> {
  const size = TILE_UNITS * 2 ** (14 - ZOOM);
  const home = toUnits(at);
  const [column, row] = [Math.round(home.x / size) - 1, Math.round(home.y / size) - 1];
  const squares = await Promise.all([0, 1, 2, 3].map((i) => loadHeights(ZOOM, column + (i & 1), row + (i >> 1)).catch(() => null)));
  if (squares.some((square) => !square)) return null;
  return {
    height(x, y) {
      const [u, v] = [Math.max(0, Math.min(1.9999, x / size - column)) * SIDE, Math.max(0, Math.min(1.9999, y / size - row)) * SIDE];
      const heights = squares[Math.floor(u / SIDE) + Math.floor(v / SIDE) * 2]!;
      const [i, j] = [Math.min(SIDE - 2, Math.floor(u % SIDE)), Math.min(SIDE - 2, Math.floor(v % SIDE))];
      const [fx, fy] = [Math.min(1, (u % SIDE) - i), Math.min(1, (v % SIDE) - j)];
      const k = j * SIDE + i;
      return (heights[k] * (1 - fx) + heights[k + 1] * fx) * (1 - fy) + (heights[k + SIDE] * (1 - fx) + heights[k + SIDE + 1] * fx) * fy;
    },
    // Nobody asked for the woods. Most hills below the snow line have some.
    woods: (x, y) => 0.45 + 0.35 * Math.sin(x / 900 + Math.sin(y / 700)),
  };
}
