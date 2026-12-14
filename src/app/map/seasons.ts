/**
 * The five seasons of the map. Ground, woods, roads and water come from the shared palette, and what only land seen
 * from far above needs is added here: light and shade, rock, fields, towns and the sky.
 */
import { Vector2, type IUniform } from 'three';
import { paletteAt } from '../../core/world/palette';
import type { Climate } from '../../core/world/climate';
import { SURFACES, type SurfaceId } from '../../core/sim/surfaces';

/** One season. Colours are ordinary sRGB hex. The four lights are multiplied with whatever they fall on, so 1 changes nothing. */
interface Look {
  /** A second colour of open ground, for patches, and ground above the trees. */
  patch: string;
  high: string;
  rock: string;
  /** Leaves and needles with the sun on them. */
  leaf: string;
  /** Out in the open water, and along its edge. */
  deep: string;
  shallow: string;
  /** Fields, and the ground between houses. */
  field: string;
  town: string;
  /** Right overhead, and the glow around the sun. The sky at the horizon is the palette's. */
  top: string;
  glow: string;
  /** Light in deep shade, in open shade, on level ground in the sun, and on slopes facing it. */
  shadeDeep: Rgb;
  shade: Rgb;
  level: Rgb;
  bright: Rgb;
  /** How strong the sun is, how much the ground varies, and how soon the haze begins (in distances to the middle of the view). */
  sun: number;
  vary: number;
  haze: number;
  /** Snow cover, whether broad trees have their leaves, and windows with a light on. All 0 to 1. */
  snow: number;
  leafy: number;
  lamps: number;
}
type Rgb = readonly [number, number, number];

const LOOKS: Record<SurfaceId, Look> = {
  dry: {
    patch: '#b9b962', high: '#a5a068', rock: '#a39a8c', leaf: '#7da24c', deep: '#2f7ba8', shallow: '#78b9cf', field: '#c9bd6b', town: '#b9b79d', top: '#5fa5da', glow: '#fff4d6',
    shadeDeep: [0.36, 0.46, 0.56], shade: [0.56, 0.67, 0.72], level: [0.93, 0.93, 0.92], bright: [1.14, 1.09, 0.98],
    sun: 1, vary: 1, haze: 1.5, snow: 0, leafy: 1, lamps: 0,
  },
  rain: {
    patch: '#7f9a57', high: '#7d8466', rock: '#70757a', leaf: '#4f7a48', deep: '#4b6878', shallow: '#7b98a3', field: '#8e9059', town: '#82897f', top: '#7f8d97', glow: '#c9d3d8',
    shadeDeep: [0.46, 0.53, 0.6], shade: [0.76, 0.83, 0.88], level: [0.9, 0.95, 0.97], bright: [0.98, 1.02, 1.02],
    sun: 0.3, vary: 0.85, haze: 1.1, snow: 0, leafy: 1, lamps: 0.5,
  },
  gravel: {
    patch: '#b9b06c', high: '#c2b083', rock: '#a89c8c', leaf: '#a9a152', deep: '#4f8699', shallow: '#a5c0b8', field: '#dfc071', town: '#c5b08c', top: '#8fb4cf', glow: '#ffd98f',
    shadeDeep: [0.42, 0.4, 0.5], shade: [0.64, 0.62, 0.68], level: [0.96, 0.92, 0.84], bright: [1.16, 1.06, 0.88],
    sun: 1, vary: 1, haze: 1.35, snow: 0, leafy: 1, lamps: 0,
  },
  snow: {
    patch: '#f6eff3', high: '#f3f2f8', rock: '#7d7f92', leaf: '#8d9fa9', deep: '#86a6c6', shallow: '#c3d3e4', field: '#f4f1f4', town: '#dfe2ec', top: '#8d9fc9', glow: '#ffd9d2',
    shadeDeep: [0.5, 0.56, 0.77], shade: [0.7, 0.74, 0.89], level: [0.95, 0.94, 0.98], bright: [1.08, 1.02, 0.99],
    sun: 0.9, vary: 0.14, haze: 1.35, snow: 1, leafy: 0, lamps: 1,
  },
  ice: {
    patch: '#f4f7fb', high: '#eef3fa', rock: '#7c8698', leaf: '#7d99a3', deep: '#7faccd', shallow: '#b5d3e8', field: '#eef3fa', town: '#d9e3ef', top: '#6f9ad6', glow: '#ffe1e0',
    shadeDeep: [0.5, 0.63, 0.83], shade: [0.74, 0.83, 0.95], level: [1.0, 1.0, 1.0], bright: [1.1, 1.06, 1.0],
    sun: 1, vary: 0.1, haze: 1.6, snow: 1, leafy: 0, lamps: 0.7,
  },
};

/** What dry country changes on top of the palette's own desert. Snow covers it all. */
const DESERT: Partial<Record<SurfaceId, Partial<Look>>> = {
  dry: { patch: '#dcc79d', high: '#b8a27c', rock: '#b08f70', leaf: '#939462', field: '#b9b25f', town: '#cbb999' },
  rain: { patch: '#b4a083', high: '#96846a', rock: '#7f7064', leaf: '#767a52', field: '#8f8a5a', town: '#978a78' },
  gravel: { patch: '#dfc596', high: '#c4a77c', rock: '#b5947a', leaf: '#a39a5c', field: '#cdb468', town: '#cfb48c' },
};

export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const COLOURS = ['ground', 'groundDark', 'patch', 'high', 'rock', 'trees', 'leaf', 'deep', 'shallow', 'field', 'town', 'sky', 'top', 'glow'] as const;
const LIGHTS = ['shadeDeep', 'shade', 'level', 'bright'] as const;
const NAMES = [...COLOURS, ...LIGHTS];
const EACH = NAMES.length + 2;

/** All five seasons as the shader wants them, for one climate. */
function numbersFor({ dry, pines }: Pick<Climate, 'dry' | 'pines'>): number[] {
  return SURFACES.flatMap(({ id }) => {
    const base = paletteAt(id, dry);
    const look = { ...base, ...LOOKS[id], trees: base.treesDark };
    const desert = DESERT[id] ?? {};
    const colour = (name: (typeof COLOURS)[number]): Rgb => {
      const [usual, dried] = [rgb(look[name]), rgb((desert as Record<string, string>)[name] ?? look[name])];
      return usual.map((value, i) => value + (dried[i] - value) * dry) as unknown as Rgb;
    };
    return [...COLOURS.map(colour), ...LIGHTS.map((name) => look[name]), [look.sun, look.vary, look.haze], [look.snow, look.leafy * (1 - pines), look.lamps]].flat();
  });
}

/** Seconds for the weather to come down the picture. */
const SECONDS = 0.95;
/** Half the height of its soft edge, as a share of the picture. */
const SOFT = 0.2;

/** For any shader: how far the new season has come at this pixel, 0 to 1. */
export const changeGlsl = /* glsl */ `
  /** From and to, as places on the dial, and how far down the picture the new one has come. */
  uniform vec3 uChange;
  uniform vec2 uPaper;
  float changeHere() {
    vec2 at = gl_FragCoord.xy / uPaper;
    return smoothstep(-${SOFT}, ${SOFT}, uChange.z - (1.0 - at.y) - 0.07 * sin(at.x * 5.0 + 1.0) - 0.03 * sin(at.x * 13.0));
  }`;

/** `look(GROUND)` is a colour of the season at this pixel. Call `season()` first. */
export const seasonGlsl = /* glsl */ `
  ${changeGlsl}
  uniform vec3 uLook[${EACH * SURFACES.length}];
  ${NAMES.map((name, i) => `const int ${name.replace(/[A-Z]/g, '_$&').toUpperCase()} = ${i};`).join(' ')}
  const int MOOD = ${NAMES.length}, EXTRA = ${NAMES.length + 1};
  float gChange;
  void season() { gChange = changeHere(); }
  vec3 look(int name) { return mix(uLook[int(uChange.x) * ${EACH} + name], uLook[int(uChange.y) * ${EACH} + name], gChange); }`;

export interface Seasons {
  readonly uniforms: Record<string, IUniform>;
  /** What's on most of the map. */
  readonly now: SurfaceId;
  set(id: SurfaceId, jump: boolean): void;
  /** What grows here. Dry country is sand where it's grass elsewhere. */
  settle(climate: Pick<Climate, 'dry' | 'pines'>): void;
  /** Size of the picture in real pixels. */
  resize(width: number, height: number): void;
  /** True while something is still changing. */
  step(seconds: number): boolean;
}

const order = (id: SurfaceId) => SURFACES.findIndex((one) => one.id === id);
const [START, END] = [-SOFT - 0.1, 1 + SOFT + 0.1];

export function createSeasons(first: SurfaceId): Seasons {
  // From, to, and how far it has come.
  const change = [order(first), order(first), END];
  const paper = new Vector2(1, 1);
  const numbers = numbersFor({ dry: 0, pines: 0.5 });
  let part = 1;
  let next: number | null = null;
  const begin = (to: number) => {
    [change[0], change[1], change[2]] = [change[1], to, START];
    [part, next] = [0, null];
  };

  return {
    uniforms: { uLook: { value: numbers }, uChange: { value: change }, uPaper: { value: paper } },
    get now() {
      return SURFACES[next ?? change[1]].id;
    },
    settle: (climate) => void numbersFor(climate).forEach((value, i) => (numbers[i] = value)),
    set(id, jump) {
      const to = order(id);
      if (jump) {
        [change[0], change[1], change[2]] = [to, to, END];
        [part, next] = [1, null];
      } else if (part < 1) next = to === change[1] ? null : to;
      else if (to !== change[1]) begin(to);
    },
    resize: (width, height) => void paper.set(width, height),
    step(seconds) {
      if (part >= 1) return false;
      // With another one waiting, this one hurries past.
      part = Math.min(1, part + (seconds / SECONDS) * (next === null ? 1 : 3));
      change[2] = START + (END - START) * part;
      if (part >= 1 && next !== null) begin(next);
      return true;
    },
  };
}
