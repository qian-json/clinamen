import { Color, Vector3 } from 'three';
import type { SurfaceId } from '../sim/surfaces';

/**
 * Sky, light and weather as plain data. Write your own by spreading one of these:
 * `{ ...looks.blueHour, fog: 0.004 }`. Colours are ordinary sRGB hex. Angles are degrees, measured
 * from the road's direction where the curve starts, positive to the left.
 */
export interface Look {
  zenith: string;
  sky: string;
  horizon: string;
  /** The bright part of the horizon: colour, strength, where it is, how tightly it gathers and how low it stays. */
  glow: string;
  glowStrength: number;
  glowAt: number;
  glowTight: number;
  glowLow: number;
  /** Sun, moon, or the brightest patch of sky. */
  key: string;
  keyStrength: number;
  keyAt: number;
  keyHeight: number;
  /** Width of the soft edge on shadows, in metres. */
  keySoft: number;
  /** Light from the whole sky, and what the snow throws back up. */
  ambient: string;
  ambientStrength: number;
  /** Haze thickness per metre. 0.001 is a clear day, 0.02 a blizzard. */
  fog: number;
  fogColor: string;
  /** 0 takes the haze colour from the sky behind it, 1 uses `fogColor` alone. */
  fogOwn: number;
  stars: number;
  /** Thin cloud, high up. */
  clouds: number;
  /** Big clouds: how much of the sky they cover, and how dark they are underneath. 0 to 1. */
  heaps: number;
  heapsDark: number;
  /** Falling snow, 0 to 1. */
  snowfall: number;
  /** Falling rain, 0 to 1. */
  rain: number;
  /** Ice crystals that flash on the snow and in the air, 0 to 1. */
  glitter: number;
  /** Wind in m/s, and loose snow streaming over the road, 0 to 1. */
  wind: number;
  drift: number;
  headlights: number;
  /** House windows and porch. */
  windows: number;
  /** How much the light trails darken the ground they lie on. Needed in daylight, where white on white would vanish. */
  trailShade: number;
  exposure: number;
}

const blueHour: Look = {
  zenith: '#0f2a5c', sky: '#2f5c9c', horizon: '#8097bd',
  glow: '#ff9a5a', glowStrength: 0.85, glowAt: 24, glowTight: 5, glowLow: 15,
  key: '#8fb6ff', keyStrength: 0.34, keyAt: 60, keyHeight: 52, keySoft: 1.6,
  ambient: '#5f8fe0', ambientStrength: 0.62,
  fog: 0.0016, fogColor: '#6d86b4', fogOwn: 0.25,
  stars: 0.12, clouds: 0.5, heaps: 0, heapsDark: 0, snowfall: 0, rain: 0, glitter: 0, wind: 1.2, drift: 0.25,
  headlights: 0.5, windows: 1, trailShade: 0.25, exposure: 1,
};

const night: Look = {
  zenith: '#03060f', sky: '#070d1c', horizon: '#141c30',
  glow: '#3a3350', glowStrength: 0.16, glowAt: 30, glowTight: 3, glowLow: 9,
  key: '#9db8ea', keyStrength: 0.07, keyAt: 75, keyHeight: 48, keySoft: 0.7,
  ambient: '#4a68a8', ambientStrength: 0.1,
  fog: 0.0026, fogColor: '#0d1424', fogOwn: 0.4,
  stars: 1, clouds: 0.25, heaps: 0, heapsDark: 0, snowfall: 0.12, rain: 0, glitter: 0, wind: 1.5, drift: 0.35,
  headlights: 1.3, windows: 1, trailShade: 0, exposure: 1.1,
};

const snowfall: Look = {
  zenith: '#5d6b80', sky: '#74839a', horizon: '#8c99ad',
  glow: '#c9c3c0', glowStrength: 0.12, glowAt: 20, glowTight: 2, glowLow: 4,
  key: '#dfe8f5', keyStrength: 0.12, keyAt: 40, keyHeight: 70, keySoft: 3,
  ambient: '#a9bddb', ambientStrength: 0.66,
  fog: 0.0125, fogColor: '#8f9db2', fogOwn: 0.75,
  stars: 0, clouds: 0, heaps: 0, heapsDark: 0, snowfall: 1, rain: 0, glitter: 0, wind: 3.2, drift: 0.8,
  headlights: 0.24, windows: 1, trailShade: 0.45, exposure: 0.95,
};

const clearDay: Look = {
  zenith: '#1d58a8', sky: '#4f92da', horizon: '#bcd6ee',
  glow: '#ffe3b8', glowStrength: 0.5, glowAt: 62, glowTight: 5, glowLow: 5,
  key: '#ffe2b4', keyStrength: 2.5, keyAt: 62, keyHeight: 15, keySoft: 0.28,
  ambient: '#7fb0f4', ambientStrength: 0.62,
  fog: 0.00075, fogColor: '#b9d2ea', fogOwn: 0.3,
  stars: 0, clouds: 0.8, heaps: 0, heapsDark: 0, snowfall: 0, rain: 0, glitter: 0, wind: 1, drift: 0,
  headlights: 0, windows: 0.1, trailShade: 0.85, exposure: 0.78,
};

export const looks = { blueHour, night, snowfall, clearDay };
export type LookName = keyof typeof looks;

/** A clear late-summer morning with a low, warm sun. */
const dry: Look = {
  ...clearDay,
  zenith: '#1f5fb0', sky: '#5a9fe0', horizon: '#cfe4f2',
  glow: '#ffe6bd', glowStrength: 0.42, glowAt: 66, glowTight: 4, glowLow: 5,
  key: '#ffdfa8', keyStrength: 3.3, keyAt: 66, keyHeight: 24, keySoft: 0.25,
  ambient: '#93bdf0', ambientStrength: 0.62,
  fog: 0.0007, fogColor: '#c5dcec', fogOwn: 0.35,
  clouds: 0.25, heaps: 0.5, heapsDark: 0.1, exposure: 0.9,
};

/** Heavy soft cloud, the lamps on, and everything a little darker. */
const rain: Look = {
  zenith: '#4d5b69', sky: '#6f7f8c', horizon: '#b3bfc6',
  glow: '#f3ead6', glowStrength: 0.3, glowAt: 24, glowTight: 2.5, glowLow: 5,
  key: '#dde6ee', keyStrength: 0.16, keyAt: 40, keyHeight: 64, keySoft: 4,
  ambient: '#c0cbd2', ambientStrength: 0.92,
  fog: 0.0027, fogColor: '#97a4ac', fogOwn: 0.45,
  stars: 0, clouds: 0, heaps: 1, heapsDark: 0.75, snowfall: 0, rain: 1, glitter: 0, wind: 3.4, drift: 0,
  headlights: 0.95, windows: 1.2, trailShade: 0.3, exposure: 1,
};

/** The last golden hour of the day. */
const gravel: Look = {
  zenith: '#4d79ad', sky: '#a3b6c4', horizon: '#ffd79c',
  glow: '#ffa757', glowStrength: 0.75, glowAt: 34, glowTight: 4, glowLow: 6,
  key: '#ffc283', keyStrength: 3.5, keyAt: 44, keyHeight: 15, keySoft: 0.4,
  ambient: '#b4b9d6', ambientStrength: 0.52,
  fog: 0.0017, fogColor: '#eec38a', fogOwn: 0.35,
  stars: 0, clouds: 0.75, heaps: 0.12, heapsDark: 0.2, snowfall: 0, rain: 0, glitter: 0, wind: 1.8, drift: 0,
  headlights: 0, windows: 0.5, trailShade: 0.6, exposure: 0.92,
};

/** Dusk with pink in it, and snow coming down. */
const snow: Look = {
  ...blueHour,
  zenith: '#1d3266', sky: '#4f69a6', horizon: '#b592b4',
  glow: '#ff8a70', glowStrength: 0.8, glowAt: 24, glowTight: 4, glowLow: 9,
  key: '#a9bdf2', keyStrength: 0.36, ambient: '#7c97da', ambientStrength: 0.55,
  fog: 0.003, fogColor: '#7f88b8', fogOwn: 0.5,
  stars: 0, clouds: 0.7, snowfall: 0.85, drift: 0.45, wind: 1.8, headlights: 0.85, exposure: 0.98,
};

/** A very clear, cold, still blue hour with a pink edge. */
const ice: Look = {
  ...blueHour,
  zenith: '#0b2458', sky: '#2c5ca2', horizon: '#a08fbe',
  glow: '#ff8478', glowStrength: 0.95, glowTight: 4, glowLow: 14,
  fog: 0.0011, stars: 0.3, clouds: 0.3, snowfall: 0, glitter: 1, drift: 0, wind: 0.3,
};

/** The sky and light each road goes with. */
export const days: Record<SurfaceId, Look> = { dry, rain, gravel, snow, ice };

/** A look turned into linear colours and numbers that can be blended. */
export class Light {
  zenith = new Color(); sky = new Color(); horizon = new Color(); glow = new Color();
  key = new Color(); ambient = new Color(); fogColor = new Color();
  glowDir = new Vector3(); keyDir = new Vector3();
  n = { glowTight: 0, glowLow: 0, keySoft: 0, fog: 0, fogOwn: 0, stars: 0, clouds: 0, heaps: 0, heapsDark: 0, snowfall: 0, rain: 0, glitter: 0, wind: 0, drift: 0, headlights: 0, windows: 0, trailShade: 0, exposure: 0 };

  /** `heading` is the direction of the road, in radians, that the look's angles are measured from. */
  set(look: Look, heading: number): this {
    this.zenith.set(look.zenith);
    this.sky.set(look.sky);
    this.horizon.set(look.horizon);
    this.glow.set(look.glow).multiplyScalar(look.glowStrength);
    this.key.set(look.key).multiplyScalar(look.keyStrength);
    this.ambient.set(look.ambient).multiplyScalar(look.ambientStrength);
    this.fogColor.set(look.fogColor);
    direction(this.glowDir, heading, look.glowAt, 0);
    direction(this.keyDir, heading, look.keyAt, look.keyHeight);
    for (const k in this.n) this.n[k as keyof Light['n']] = look[k as keyof Light['n']];
    return this;
  }

  blend(a: Light, b: Light, t: number): this {
    this.zenith.lerpColors(a.zenith, b.zenith, t);
    this.sky.lerpColors(a.sky, b.sky, t);
    this.horizon.lerpColors(a.horizon, b.horizon, t);
    this.glow.lerpColors(a.glow, b.glow, t);
    this.key.lerpColors(a.key, b.key, t);
    this.ambient.lerpColors(a.ambient, b.ambient, t);
    this.fogColor.lerpColors(a.fogColor, b.fogColor, t);
    this.glowDir.lerpVectors(a.glowDir, b.glowDir, t).normalize();
    this.keyDir.lerpVectors(a.keyDir, b.keyDir, t).normalize();
    for (const k in this.n) {
      const key = k as keyof Light['n'];
      this.n[key] = a.n[key] + (b.n[key] - a.n[key]) * t;
    }
    return this;
  }

  copy(a: Light): this {
    return this.blend(a, a, 0);
  }
}

function direction(out: Vector3, heading: number, at: number, height: number) {
  const a = heading + (at * Math.PI) / 180, h = (height * Math.PI) / 180;
  out.set(Math.cos(a) * Math.cos(h), Math.sin(h), -Math.sin(a) * Math.cos(h));
}
