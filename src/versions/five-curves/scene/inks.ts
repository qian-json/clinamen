/**
 * A poster is printed in a handful of flat inks. Every surface names the ink it has in the light and the
 * one it has in the shade, and nothing in between exists.
 */
export const INKS = [
  'snow', 'snowShade', 'road', 'roadShade', 'shine', 'line', 'tree', 'treeShade', 'paint', 'paintShade', 'dark', 'pale', 'band', 'chance', 'hands', 'stone', 'stoneShade', 'tries',
] as const;
export type Ink = (typeof INKS)[number];
export const inkIndex = (ink: Ink): number => INKS.indexOf(ink);

/** What stands between the sky and the road. */
export type Backdrop = 'peaks' | 'lake' | 'storm' | 'city' | 'coast';

export interface PosterColours {
  inks: Record<Ink, string>;
  /** The same inks inside the headlights. Only a night poster needs them. */
  litInks?: Partial<Record<Ink, string>>;
  /** What the road turns into when a snow poster freezes over. */
  frozen?: { road: string; roadShade: string; shine: string };
  sky: string;
  /** Rings of this colour gather around the sun. */
  glow: string;
  sun: string;
  /** Where the sun is: degrees left of the road, share of the sky's height, and its size as a share of it. */
  sunAt: number;
  sunHigh: number;
  sunSize: number;
  /** The giant type, and the ridges from far to near: lit and shaded. */
  type: string;
  ridges: [lit: string, shade: string][];
  /** Open water, where there is some. */
  water?: string;
  /** Things far away step towards this colour. */
  haze: string;
  hazeBy: number;
  snowfall: number;
  headlights: number;
  /** Direction and height of the light on the ground, degrees. */
  lightAt: number;
  lightHigh: number;
  /** The paper strip and its button. */
  paper: string;
  text: string;
  button: string;
  buttonText: string;
}

export interface Poster {
  backdrop: Backdrop;
  colours: PosterColours;
  seed: number;
  /** 0 is open land, 1 is thick forest. */
  trees: number;
}

const morning: PosterColours = {
  inks: {
    snow: '#fffdf4', snowShade: '#5b8fe8', road: '#2a55b8', roadShade: '#1c3f96', shine: '#8fb7f5', line: '#ffc21a', tree: '#1f7a5c', treeShade: '#0f2f5f',
    paint: '#e8321f', paintShade: '#9c1526', dark: '#0d1f4a', pale: '#fffdf4', band: '#e8321f', chance: '#fffdf4', hands: '#ffc21a', stone: '#f4d9a8', stoneShade: '#3f63b5', tries: '#fffdf4',
  },
  sky: '#ffc21a', glow: '#ffe89a', sun: '#fffdf4', sunAt: 14, sunHigh: 0.62, sunSize: 0.17,
  type: '#123a9c', ridges: [['#ffe9a6', '#f0a21c'], ['#fffdf4', '#4a7fdc']],
  haze: '#cfe0fb', hazeBy: 0.0011, snowfall: 0, headlights: 0, lightAt: 62, lightHigh: 24,
  paper: '#fffdf4', text: '#0d1f4a', button: '#e8321f', buttonText: '#ffffff',
};

const sundown: PosterColours = {
  inks: {
    snow: '#ffe1d2', snowShade: '#a44f86', road: '#4b2a66', roadShade: '#35194f', shine: '#ff8f6b', line: '#ffd9a0', tree: '#7a2a5c', treeShade: '#33164a',
    paint: '#fff4e2', paintShade: '#c98aa0', dark: '#250f3a', pale: '#ffe1d2', band: '#ffd23d', chance: '#fff4e2', hands: '#55e6c8', stone: '#ffb98f', stoneShade: '#7a2a5c', tries: '#ff9d78',
  },
  sky: '#f4512c', glow: '#ffb13d', sun: '#ffe9b0', sunAt: -12, sunHigh: 0.1, sunSize: 0.36,
  type: '#33104a', ridges: [['#c9365a', '#a52a58'], ['#8c2a62', '#6b1f58']], water: '#7b2768',
  haze: '#f7a98e', hazeBy: 0.001, snowfall: 0, headlights: 0, lightAt: -38, lightHigh: 20,
  paper: '#fff1e4', text: '#2b0f3d', button: '#2b0f3d', buttonText: '#fff1e4',
};

const storm: PosterColours = {
  inks: {
    snow: '#f3fbf5', snowShade: '#b4d8ca', road: '#d3e9df', roadShade: '#a9cfc0', shine: '#ffffff', line: '#8fbfae', tree: '#1c6b57', treeShade: '#0c4238',
    paint: '#ff6a1a', paintShade: '#b93a0c', dark: '#0a2e28', pale: '#f3fbf5', band: '#0c4238', chance: '#ff3d7f', hands: '#ff8a1f', stone: '#8fbfae', stoneShade: '#5d998a', tries: '#0c4238',
  },
  frozen: { road: '#2b8571', roadShade: '#1c6b57', shine: '#a6dccb' },
  sky: '#bfe0d2', glow: '#d9efe4', sun: '#eef9f2', sunAt: 10, sunHigh: 0.66, sunSize: 0.15,
  type: '#0c4238', ridges: [['#b1d7c8', '#a3cdbd'], ['#96c5b3', '#80b5a2']],
  haze: '#cbe6da', hazeBy: 0.0052, snowfall: 1, headlights: 0, lightAt: 50, lightHigh: 38,
  paper: '#f3fbf5', text: '#0a2e28', button: '#ff6a1a', buttonText: '#0a2e28',
};

const city: PosterColours = {
  inks: {
    snow: '#f2ead8', snowShade: '#6f9c9a', road: '#1d4a56', roadShade: '#123641', shine: '#7fc0bd', line: '#f2ead8', tree: '#1f6a66', treeShade: '#123641',
    paint: '#ffc400', paintShade: '#c47a00', dark: '#0b2730', pale: '#f2ead8', band: '#ff4b2b', chance: '#f2ead8', hands: '#ffc400', stone: '#d98a5a', stoneShade: '#8f4034', tries: '#f2ead8',
  },
  sky: '#0b7a7b', glow: '#4fb3a8', sun: '#ffb04a', sunAt: -22, sunHigh: 0.66, sunSize: 0.16,
  type: '#f2ead8', ridges: [['#2a9893', '#0a6669'], ['#f2703d', '#8f2f3a']],
  haze: '#8fc4bb', hazeBy: 0.0013, snowfall: 0, headlights: 0, lightAt: 48, lightHigh: 27,
  paper: '#f2ead8', text: '#0b2730', button: '#ffc400', buttonText: '#0b2730',
};

const night: PosterColours = {
  inks: {
    snow: '#2c3f8f', snowShade: '#1a2767', road: '#0e1746', roadShade: '#0a1036', shine: '#3d55ad', line: '#5f74c4', tree: '#131d55', treeShade: '#0a1036',
    paint: '#b3202f', paintShade: '#5e1035', dark: '#060a26', pale: '#8ea0e0', band: '#ff4438', chance: '#ffffff', hands: '#ffe48a', stone: '#3d55ad', stoneShade: '#1a2767', tries: '#c3cdf5',
  },
  litInks: {
    snow: '#ffe48a', snowShade: '#d79a2a', road: '#4a4a86', roadShade: '#33346b', shine: '#fff3c4', line: '#fff3c4', tree: '#d79a2a', treeShade: '#5c4a5e', paint: '#ff4438', paintShade: '#b3202f', dark: '#14194a', pale: '#ffffff',
  },
  sky: '#0c1440', glow: '#16205c', sun: '#fff3c4', sunAt: -20, sunHigh: 0.74, sunSize: 0.1,
  type: '#ffe48a', ridges: [['#18235f', '#131c50'], ['#101848', '#0b1138']], water: '#0f1a52',
  haze: '#16205c', hazeBy: 0.0012, snowfall: 0.12, headlights: 1, lightAt: 55, lightHigh: 34,
  paper: '#0a1036', text: '#fff3c4', button: '#ffe48a', buttonText: '#0a1036',
};

export const colours = { morning, sundown, storm, city, night };
