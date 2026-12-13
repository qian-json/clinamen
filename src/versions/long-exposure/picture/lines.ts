/**
 * The lines of light. Each is drawn as light and nothing else: it adds to what's behind it, and the film
 * decides later how bright that looks. All positions sit in textures, two photographs at a time, so melting
 * one into the other or lifting time out of the picture costs the same as standing still.
 */
import {
  AdditiveBlending, BufferAttribute, DataTexture, FloatType, InstancedBufferGeometry, Mesh, NearestFilter, RGBAFormat, ShaderMaterial,
  Vector2, Vector4,
} from 'three';
import { SCREEN_LINE } from '../../../core/world/line';
import { F, STRIDE, type Drive, type Road } from '../../../core/sim';
import type { Exposure, Grid } from '../exposure/types';

/** What every line shares. The studio changes these, the shaders read them. */
export const makeLineUniforms = () => ({
  uMix: { value: 0 },
  /** 0 is the flat photograph, 1 the sculpture, and how many metres one second climbs. */
  uLift: { value: 0 },
  uClimb: { value: 7 },
  /** Higher up means acting later. Each line also keeps climbing a little as its own seconds pass. */
  uRise: { value: 0.04 },
  /** How many of the tries from each moment are ordinary drivers. The rest are perfect hands, and how strongly their lines take another colour. */
  uPeople: { value: 0 },
  uBand: { value: 0 },
  /** Light that arrives after this moment isn't in the picture yet. */
  uShutter: { value: 0 },
  /** In the sculpture, the car's own lights fade out above this moment. */
  uCeiling: { value: 10 },
  /** The cut through time, and how strongly what lies above it is dimmed. */
  uSlice: { value: 0 },
  uSliced: { value: 0 },
  /** The fan being looked at, counted in moments, and how strongly the others step back. */
  uFan: { value: 0 },
  uFocus: { value: 0 },
  /** Light of the lines that stay, the ones that don't, the drive itself, and the one you drove. */
  uLight: { value: [1, 1, 1, 0] },
  /** The fan that starts at the last chance, and extra light for the single line in it that stays. */
  uEdge: { value: -1 },
  uThread: { value: 0 },
  uScreen: { value: new Vector2(1, 1) },
  uRatio: { value: 1 },
  uSpillAt: { value: new Vector4(0, 0, 1, 1) },
  /** How strongly the lines light the ground. */
  uThrow: { value: 0.02 },
  uStride: { value: 1 },
});
export type LineUniforms = ReturnType<typeof makeLineUniforms>;

/** Colours of real lamps: a warm halogen headlight, a tail light, an indicator, and a cold modern headlight, which is always you. */
const HEAD = 'vec3(1.0, 0.74, 0.46)', TAIL = 'vec3(1.0, 0.075, 0.022)', BLINK = 'vec3(1.0, 0.4, 0.045)', COLD = 'vec3(0.42, 0.74, 1.0)';

const SHARED = /* glsl */ `
uniform sampler2D uA, uB;
uniform float uMix, uLift, uClimb, uShutter, uCeiling, uSlice, uSliced, uFan, uFocus, uRatio, uStride, uTries, uThrow, uRise, uEdge, uThread, uPeople, uBand;
uniform float uLight[4];
uniform vec2 uScreen;
uniform vec4 uSpillAt;
varying vec3 vLight;
varying float vSide, vClock, vOut;
vec4 at(int i, int row) {
  ivec2 p = ivec2(clamp(i, 0, POINTS), row);
  if (uMix <= 0.0) return texelFetch(uA, p, 0);
  if (uMix >= 1.0) return texelFetch(uB, p, 0);
  return mix(texelFetch(uA, p, 0), texelFetch(uB, p, 0), uMix);
}
vec3 place(vec4 p, float high, float when) {
  return vec3(p.x, high + uLift * uClimb * max(when, 0.0), -p.y);
}
${SCREEN_LINE}
`;

const VERTEX = /* glsl */ `${SHARED}
#ifdef YOURS
  #define LAMPS uLight[3]
#else
  #define LAMPS uLight[2]
#endif
float when(vec4 p, vec4 about) {
#ifdef DRIVE
  return p.z;
#else
  return about.z + (p.z - about.z) * uRise;
#endif
}
void main() {
  int i = int(position.x), row = gl_InstanceID * int(uStride);
  vec4 here = at(i, row), before = at(i - (i > 0 ? 1 : 0), row), after = at(min(i + 1, POINTS - 1), row), about = at(POINTS, row);
  float along = position.x / float(POINTS - 1);
  vSide = position.y;
  vClock = here.z;

#ifdef DRIVE
#ifdef YOURS
  float high = 0.8, thick = 0.1;
  vec3 colour = ${COLD};
#else
  // Tail lights in the first two rows, headlights in the other two.
  float high = row < 2 ? 0.86 : 0.66, thick = 0.075;
  vec3 colour = row < 2 ? ${TAIL} : ${HEAD};
#endif
  vOut = 0.0;
  float light = here.w * about.x * LAMPS;
  bool off = LAMPS <= 0.0005;
  light *= smoothstep(0.0, 0.1, along);
  light *= mix(1.0, 0.16, uSliced * step(uSlice, here.z));
#else
  float high = 0.64, thick = 0.013;
  float lost = about.y;
  float fan = floor(float(row) / uTries);
  bool skilled = float(row) - fan * uTries >= uPeople;
  vec3 stays = mix(${HEAD}, ${BLINK}, skilled ? uBand : 0.0);
  vec3 colour = mix(stays, ${TAIL}, smoothstep(0.35, 0.65, lost));
  float light = about.x * mix(uLight[0], uLight[1], lost);
  bool off = light <= 0.0005;
  vOut = lost * here.w;
  light *= mix(1.0, 1.7, vOut);
  // In the sculpture a moment with many ways left glows, and the last few are single threads. The flat photo takes them all alike.
  light *= mix(1.0, lost < 0.5 ? 0.9 + 1.5 * about.w * about.w : (fan > uEdge ? 1.0 : 0.2), uLift) * (0.7 + 0.6 * fract(float(row) * 0.7548777));
  // The slower a light moves, the longer it burns on each bit of film.
  light *= min(2.8, 16.0 / (length(after.xy - before.xy) / max(after.z - before.z, 0.01) + 3.5));
  light *= smoothstep(0.0, 0.05, along) * (1.0 - smoothstep(0.82, 1.0, along));
  float away = abs(fan - uFan);
  light *= mix(1.0, max(0.085, 4.0 * max(0.0, 1.0 - away)), uFocus);
  // Fans that start above the cut haven't happened yet.
  light *= mix(1.0, 0.14, uSliced * smoothstep(0.0, 1.0, fan - uFan));
  if (fan == uEdge) light *= 1.0 + uThread * (1.0 - smoothstep(0.0, 0.5, lost));
#endif
#ifdef DRIVE
  // The sculpture needs a top. The flat photograph keeps every line.
  light *= mix(1.0, 1.0 - smoothstep(uCeiling - 1.4, uCeiling, here.z), uLift);
#endif
#ifndef YOURS
  light *= 1.0 - smoothstep(uShutter - 0.15, uShutter, here.z);
#endif

#ifdef SPILL
  vec3 p = place(here, 0.0, when(here, about));
  vec2 a = before.xy, b = after.xy, d = b - a;
  float l = length(d);
  vec2 side = l > 1e-3 ? vec2(-d.y, d.x) / l : vec2(0.0, 1.0);
  vec2 q = vec2(here.x, -here.y) + vec2(side.x, -side.y) * position.y * 1.5;
  gl_Position = vec4((q - uSpillAt.xy) / uSpillAt.zw * 2.0 - 1.0, 0.0, 1.0);
  vLight = colour * light * uThrow * exp(-p.y * 0.16);
#else
  mat4 m = projectionMatrix * viewMatrix;
  vec4 c = m * vec4(place(here, high, when(here, about)), 1.0), p0 = m * vec4(place(before, high, when(before, about)), 1.0), p1 = m * vec4(place(after, high, when(after, about)), 1.0);
  vec2 side = sideways(p0, c, p1, uScreen * 0.5);
  // A real streak is thinner than a pixel from far off. Draw it a pixel and a bit wide, and give back most of the light that adds.
  float real = thick * projectionMatrix[1][1] * uScreen.y * 0.5 / max(c.w, 0.5);
  float least = 0.62 * uRatio, wide = max(real, least);
  light *= pow(real / wide, 0.62);
  // Very close to the lens a streak would blind the picture.
  light *= smoothstep(0.6, 7.0, c.w);
  c.xy += side * position.y * (wide * 1.9) / (uScreen * 0.5) * c.w;
  gl_Position = c;
  vLight = colour * light;
#endif
  // The whole line or none of it. One corner sent away by itself would drag a smear of light across the picture.
  if (off) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vLight;
varying float vSide, vClock, vOut;
void main() {
#ifdef SPILL
  gl_FragColor = vec4(vLight * max(0.0, 1.0 - vSide * vSide), 1.0);
#else
  float across = exp(-vSide * vSide * 4.2) - 0.015;
  // Off the road a line breaks into dashes, the way a flickering tail light does in a real long exposure.
  float gap = smoothstep(0.13, 0.19, abs(fract(vClock * 5.0) - 0.5) + 0.2 * (1.0 - vOut));
  gl_FragColor = vec4(vLight * max(across, 0.0) * mix(1.0, gap, vOut), 1.0);
#endif
}`;

/** A strip of `points` pairs, repeated once per line. */
function strip(points: number, rows: number): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  const position = new Float32Array(points * 6), index: number[] = [];
  for (let i = 0; i < points; i++) {
    position.set([i, -1, 0, i, 1, 0], i * 6);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.instanceCount = rows;
  return geometry;
}

export function lineTexture(data: Float32Array, points: number): DataTexture {
  const width = points + 1, texture = new DataTexture(data, width, data.length / 4 / width, RGBAFormat, FloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export interface Lines {
  /** For the picture itself, and the same lines seen from straight above to light the ground. */
  mesh: Mesh;
  spill: Mesh;
  show(from: DataTexture, to: DataTexture): void;
}

export interface LinesOptions {
  points: number;
  rows: number;
  /** How many lines share a moment. Leave it out for the lights of a car. */
  tries?: number;
  /** True for the line of the person who took over. */
  yours?: boolean;
  /** Only every so many lines light the ground. That's plenty, and much cheaper. */
  spillEvery?: number;
}

export function makeLines(shared: LineUniforms, { points, rows, tries = 0, yours = false, spillEvery = 1 }: LinesOptions): Lines {
  const uA = { value: null as DataTexture | null }, uB = { value: null as DataTexture | null };
  const material = (kind: object, stride: number) => new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    defines: { POINTS: points, ...(tries ? {} : { DRIVE: '' }), ...(yours ? { YOURS: '' } : {}), ...kind },
    uniforms: { ...shared, uA, uB, uTries: { value: Math.max(1, tries) }, uStride: { value: stride } },
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: 2,
  });
  const mesh = new Mesh(strip(points, rows), material({}, 1));
  const spill = new Mesh(strip(points, Math.floor(rows / spillEvery)), material({ SPILL: '' }, spillEvery));
  mesh.frustumCulled = spill.frustumCulled = false;
  mesh.renderOrder = 20;
  return {
    mesh, spill,
    show(from, to) {
      uA.value = from;
      uB.value = to;
    },
  };
}

export const gridRows = ({ moments, tries }: Grid): number => moments * tries;
export const exposureTexture = ({ lines, grid }: Exposure): DataTexture => lineTexture(lines, grid.points);

export const DRIVE_POINTS = 220;
/** Seconds of steady driving drawn before the story starts, so the lights come from somewhere. */
const LEAD = 5;
const LAMP = { tail: -2.3, head: 2.05, out: 0.68 };

/** The car's own four lamps along a whole drive. */
export function driveTexture(drive: Drive, road: Road): DataTexture {
  const size = (DRIVE_POINTS + 1) * 4, data = new Float32Array(size * 4), d = drive.data;
  const end = (drive.frames - 1) * drive.dt, first = d[F.s], pace = d[F.u];
  for (let i = 0; i < DRIVE_POINTS; i++) {
    const t = -LEAD + ((end + LEAD) * i) / (DRIVE_POINTS - 1);
    let x: number, y: number, psi: number, brake = 0, moving = 1;
    if (t < 0) {
      // Back along the road, and straight on where the road we have runs out.
      const s = first + t * pace, at = Math.max(0, s) / road.ds, a = Math.min(Math.floor(at), road.n - 2), f = at - a;
      psi = road.psi[a];
      const past = Math.min(0, s);
      x = road.x[a] + (road.x[a + 1] - road.x[a]) * f + Math.cos(psi) * past;
      y = road.y[a] + (road.y[a + 1] - road.y[a]) * f + Math.sin(psi) * past;
    } else {
      const f = Math.min(t / drive.dt, drive.frames - 1), a = Math.floor(f), b = Math.min(a + 1, drive.frames - 1), mix = f - a;
      const read = (field: number) => d[a * STRIDE + field] + (d[b * STRIDE + field] - d[a * STRIDE + field]) * mix;
      x = read(F.x);
      y = read(F.y);
      psi = read(F.psi);
      brake = Math.min(1, read(F.brake) * 4);
      moving = Math.min(1, Math.hypot(read(F.u), read(F.v)) / 3);
    }
    const c = Math.cos(psi), q = Math.sin(psi);
    for (let row = 0; row < 4; row++) {
      const along = row < 2 ? LAMP.tail : LAMP.head, out = row % 2 ? -LAMP.out : LAMP.out;
      // A lamp that stands still burns a hole in the film, so it's held back as the car comes to rest.
      const light = (row < 2 ? 0.75 + 1.6 * brake : 0.5) * (0.25 + 0.75 * moving);
      data.set([x + c * along - q * out, y + q * along + c * out, t, light], row * size + i * 4);
    }
  }
  for (let row = 0; row < 4; row++) data.set([1, 0, 0, end], row * size + DRIVE_POINTS * 4);
  return lineTexture(data, DRIVE_POINTS);
}

/** A texture for the line you drive yourself. It's written over and over as you go. */
export const yourTexture = (): DataTexture => lineTexture(new Float32Array((DRIVE_POINTS + 1) * 4 * 2), DRIVE_POINTS);

/** The same for a drive of your own: two lines, one behind each back corner. */
export function writeYours(texture: DataTexture, drive: Drive, began: number): void {
  const size = (DRIVE_POINTS + 1) * 4, data = texture.image.data as Float32Array, d = drive.data, end = (drive.frames - 1) * drive.dt;
  for (let i = 0; i < DRIVE_POINTS; i++) {
    const t = (end * i) / (DRIVE_POINTS - 1), f = Math.min(t / drive.dt, drive.frames - 1), a = Math.floor(f), b = Math.min(a + 1, drive.frames - 1);
    const read = (field: number): number => d[a * STRIDE + field] + (d[b * STRIDE + field] - d[a * STRIDE + field]) * (f - a);
    const x = read(F.x), y = read(F.y), c = Math.cos(read(F.psi)), q = Math.sin(read(F.psi));
    for (let row = 0; row < 2; row++) {
      const out = row ? -LAMP.out : LAMP.out;
      data.set([x + c * LAMP.tail - q * out, y + q * LAMP.tail + c * out, began + t, 1], row * size + i * 4);
    }
  }
  for (let row = 0; row < 2; row++) data.set([1, 0, began, began + end], row * size + DRIVE_POINTS * 4);
  texture.needsUpdate = true;
}
