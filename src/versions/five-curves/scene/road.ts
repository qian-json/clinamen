import { BufferAttribute, BufferGeometry, Mesh, Vector2, Vector4 } from 'three';
import { inkIndex, type Ink } from './inks';
import type { Line } from './line';
import type { Shade } from './shade';

/** Sideways distances from the middle of your lane, left positive, in metres. */
export const RIGHT = -2.6, LEFT = 6.4;
const BANK = 0.75;

/** Cross-section from right to left: snow bank, shoulder, your lane, the other lane, shoulder, snow bank. */
const SECTION: [out: number, up: number][] = [
  [RIGHT - 7, -0.5], [RIGHT - 4.2, 0.3], [RIGHT - 2.2, BANK], [RIGHT - 1.3, BANK * 0.9], [RIGHT - 0.35, 0.12], [RIGHT, 0],
  [LEFT, 0], [LEFT + 0.35, 0.12], [LEFT + 1.3, BANK * 0.9], [LEFT + 2.2, BANK], [LEFT + 4.2, 0.3], [LEFT + 7, -0.5],
];

/** A spot painted across your lane: a bar, then stripes as far as nobody can be sure. */
export interface Mark { from: number; until: number; ink: Ink; shown: number }
/** What is painted on the road: the mark a press was aimed at, the miss from there to you, and another mark to compare. */
export interface Paint {
  aim: Mark;
  you: number;
  /** How far the band of the miss has grown from the mark towards you, 0 to 1. */
  grow: number;
  other?: Mark;
  /** A thin broken line where the curve starts. */
  bend?: { at: number; shown: number };
}
/** The numbers behind the marks, for whatever else has to know where there's paint. */
export interface Painted { uMarks: { value: Vector4[] }; uMiss: { value: Vector2 }; uGrip: { value: number } }

/** A solid bar along the road, for comparing distances: from one spot to another, `grown` of the way. */
export interface Bar { from: number; to: number; ink: Ink; grown: number }
const MOST_BARS = 3;
/** Sideways room for bars that lie next to each other, both lanes together. */
const BARS: [right: number, left: number] = [-1.9, 5.9];

/** Where the middle of bar `k` of `count` is, sideways. One bar alone keeps to your lane. */
export function barMiddle(k: number, count: number): number {
  return count === 1 ? 0 : BARS[0] + ((k + 0.5) * (BARS[1] - BARS[0])) / count;
}

export function makeRoad(line: Line, shade: Shade, from: number, to: number, mirrored: boolean) {
  const rows = Math.ceil(to - from) + 1, wide = SECTION.length;
  const places = new Float32Array(rows * wide * 3), road = new Float32Array(rows * wide * 2), index: number[] = [];
  const spot = { x: 0, y: 0, psi: 0 };
  for (let r = 0, k = 0; r < rows; r++) {
    const s = from + r;
    for (let c = 0; c < wide; c++, k++) {
      const [out, up] = SECTION[c], n = mirrored ? -SECTION[wide - 1 - c][0] : out;
      line.at(s, n, spot);
      // Ploughed snow is never even.
      const lump = up > 0.2 ? Math.sin(s * 0.31 + c) * 0.1 + Math.sin(s * 0.83 + c * 2) * 0.07 : 0;
      places.set([spot.x, (mirrored ? SECTION[wide - 1 - c][1] : up) + lump, -spot.y], k * 3);
      road.set([s, n], k * 2);
      if (r < rows - 1 && c < wide - 1) index.push(k, k + wide, k + 1, k + 1, k + wide, k + wide + 1);
    }
  }
  const shape = new BufferGeometry().setAttribute('position', new BufferAttribute(places, 3)).setAttribute('aRoad', new BufferAttribute(road, 2)).setIndex(index);
  shape.computeVertexNormals();

  const own = {
    uGrip: { value: 0.12 },
    uSide: { value: mirrored ? -1 : 1 },
    uLanes: { value: 0 },
    /** Two marks: bar, end of the unsure part, how much is there, and the ink. The first is what the miss is measured from. */
    uMarks: { value: [new Vector4(), new Vector4()] },
    /** You, and how far the band has grown. */
    uMiss: { value: new Vector2() },
    /** Where the curve starts, and how much of that line is there. */
    uBend: { value: new Vector2() },
    /** Along the road from and to, then sideways middle and half width. */
    uBars: { value: Array.from({ length: MOST_BARS }, () => new Vector4()) },
    /** How far each has grown, and its ink. */
    uBarLook: { value: Array.from({ length: MOST_BARS }, () => new Vector2()) },
  };
  const i = (name: Parameters<typeof inkIndex>[0]) => inkIndex(name);
  const material = shade.material({
    own,
    vertex: /* glsl */ `attribute vec2 aRoad; varying vec3 vAt, vFace; varying vec2 vRoad;
      void main() { vAt = position; vFace = normal; vRoad = aRoad; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragment: /* glsl */ `
      varying vec3 vAt, vFace;
      varying vec2 vRoad;
      uniform float uGrip, uSide, uLanes;
      uniform vec4 uMarks[2];
      uniform vec2 uMiss, uBend;
      uniform vec4 uBars[${MOST_BARS}];
      uniform vec2 uBarLook[${MOST_BARS}];

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float within(float a, float b, float v) { return edge(a, v) * (1.0 - edge(b, v)); }
      vec3 ink(int lit, int dim, float sun) { return printed(lit, dim, sun, vAt); }
      /** Painted marks keep nearly all their colour, however far off. */
      vec3 loud(int k) { return mix(uInk[k], printed(k, k, 1.0, vAt), 0.25); }

      void main() {
        float s = vRoad.x, n = vRoad.y * uSide;
        float facing = dot(normalize(vFace), uSun) / uSun.y, sun = sunReaches(vAt);
        vec3 snow = ink(${i('snow')}, ${i('snowShade')}, sun * edge(0.62, facing));
        if (n < ${(RIGHT - 0.3).toFixed(2)} || n > ${(LEFT + 0.3).toFixed(2)}) { gl_FragColor = vec4(snow, 1.0); return; }

        // Snow creeps in from the sides. The other lane was never cleared.
        float ragged = noise(vec2(s * 0.45, 3.0)) * 0.5 + noise(vec2(s * 1.7, 9.0)) * 0.18;
        float right = edge(${(RIGHT + 0.1).toFixed(2)} + ragged * 0.7, n);
        float left = 1.0 - edge(2.62 - ragged * 0.7, n);
        float mine = right * left;

        // Dry road is bare, packed snow has two worn tracks, ice is bare and shines.
        float packed = smoothstep(0.17, 0.24, uGrip) * (1.0 - smoothstep(0.5, 0.7, uGrip));
        float track = 1.0 - edge(0.36 + ragged * 0.22, abs(abs(n) - 0.79));
        float crust = edge(0.5, noise(vec2(s * 0.5, n * 1.6 + 20.0)) + (packed - 0.5) * 1.4);
        float bare = mix(1.0, track, crust * step(0.01, packed));
        vec3 top = ink(${i('road')}, ${i('roadShade')}, sun);
        float ice = 1.0 - smoothstep(0.14, 0.24, uGrip);
        if (ice > 0.0) {
          // Long hard glints that slide along with the eye, as a reflection does.
          vec2 toEye = cameraPosition.xz - vAt.xz;
          float drift = length(toEye) * 0.32;
          float a = noise(vec2(s * 0.085 + drift * 0.03, n * 0.9 + s * 0.06));
          float b = noise(vec2(s * 0.21 + 40.0, n * 2.4 - s * 0.09));
          top = mix(top, ink(${i('shine')}, ${i('road')}, sun), (edge(1.02 - ice * 0.36, a) + edge(1.06 - ice * 0.28, b) * (1.0 - edge(0.6, a))) * step(0.01, ice));
        }
        vec3 c = mix(snow, top, mine * bare);

        float shown = mine * mix(1.0, 0.0, smoothstep(0.1, 0.6, packed));
        float worn = edge(0.3, noise(vec2(s * 0.9, n * 4.0)));
        float dash = uLanes > 0.5 ? step(fract(s / 12.0), 0.28) : 1.0;
        c = mix(c, ink(${i('pale')}, ${i('shine')}, sun), within(-1.86, -1.7, n) * shown * worn);
        c = mix(c, ink(${i('line')}, ${i('line')}, sun), within(1.72, 1.88, n) * dash * shown * worn);

        // The other lane: two faint tracks in untouched snow.
        float other = within(3.0, 6.1, n) * (1.0 - edge(0.2 + ragged * 0.18, abs(abs(n - 4.5) - 0.79)));
        c = mix(c, ink(${i('snowShade')}, ${i('snowShade')}, sun), other);

        float lane = within(-1.8, 1.8, vRoad.y);
        // The band is the miss itself: from the mark if you were early, from the end of the unsure part if you were late.
        float start = uMarks[0].x, sure = uMarks[0].y, end = uMiss.x, root = end > sure ? sure : start;
        if (end > start && end <= sure) root = end;
        float reach = root + (end - root) * uMiss.y;
        c = mix(c, loud(${i('band')}), lane * within(min(root, reach), max(root, reach), s) * step(0.001, uMiss.y));
        // Seen from far off, a bar never gets thinner than a few pixels.
        float pixel = fwidth(s), thick = max(0.9, pixel * 4.0), thin = max(0.28, pixel * 1.8);
        c = mix(c, loud(${i('chance')}), within(uBend.x - thin, uBend.x, s) * step(abs(n - 2.0), 4.2 * uBend.y) * step(0.35, fract(n * 0.8)) * step(0.001, uBend.y));
        for (int k = 1; k >= 0; k--) {
          vec4 mark = uMarks[k];
          int paint = int(mark.w + 0.5);
          float stripes = lane * within(mark.x, mark.y, s) * step(0.5, mark.z) * edge(0.5, fract((s + vRoad.y) * 0.55));
          float bar = within(mark.x - thick, mark.x, s) * step(abs(vRoad.y), 2.5 * mark.z);
          c = mix(c, loud(paint), max(stripes, bar) * step(0.001, mark.z));
        }

        for (int k = 0; k < ${MOST_BARS}; k++) {
          float tip = mix(uBars[k].x, uBars[k].y, uBarLook[k].x), low = min(uBars[k].x, tip), high = max(uBars[k].x, tip);
          if (uBarLook[k].x <= 0.0) continue;
          float rim = max(0.22, pixel * 1.5), aside = abs(n - uBars[k].z);
          c = mix(c, loud(${i('dark')}), within(low - rim, high + rim, s) * (1.0 - edge(uBars[k].w, aside)));
          int paint = int(uBarLook[k].y + 0.5);
          c = mix(c, loud(paint), within(low, high, s) * (1.0 - edge(uBars[k].w - 0.2, aside)));
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    painted: { uMarks: own.uMarks, uMiss: own.uMiss, uGrip: own.uGrip } satisfies Painted,
    set grip(value: number) { own.uGrip.value = value; },
    set dashed(value: boolean) { own.uLanes.value = value ? 1 : 0; },
    /** Wipes the road clean when called with nothing. */
    paint(p?: Paint) {
      [p?.aim, p?.other].forEach((mark, k) => {
        if (mark) own.uMarks.value[k].set(mark.from, mark.until, mark.shown, inkIndex(mark.ink));
        else own.uMarks.value[k].set(0, 0, 0, 0);
      });
      own.uMiss.value.set(p?.you ?? 0, p?.grow ?? 0);
      own.uBend.value.set(p?.bend?.at ?? 0, p?.bend?.shown ?? 0);
    },
    bars(list: Bar[]) {
      own.uBars.value.forEach((v, k) => {
        const bar = list[k], half = list.length === 1 ? 1.7 : (BARS[1] - BARS[0]) / list.length / 2 - 0.12;
        v.set(bar?.from ?? 0, bar?.to ?? 0, barMiddle(k, list.length), half);
        own.uBarLook.value[k].set(bar?.grown ?? 0, bar ? inkIndex(bar.ink) : 0);
      });
    },
    dispose() {
      shape.dispose();
      material.dispose();
    },
  };
}
export type RoadPiece = ReturnType<typeof makeRoad>;
