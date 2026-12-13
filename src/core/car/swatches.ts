/** Surface kinds used by everything on the car that is not paint, glass or light. */
interface Surface {
  color: number;
  rough: number;
  metal: number;
  /** How strongly it mirrors its surroundings. 1 is what the material would do by itself. */
  shine: number;
}

export const SWATCHES = {
  plastic: { color: 0x121416, rough: 0.8, metal: 0, shine: 0.4 },
  /** Window frames and pillars. */
  trim: { color: 0x050607, rough: 0.6, metal: 0, shine: 0.1 },
  gloss: { color: 0x050608, rough: 0.12, metal: 0, shine: 0.4 },
  gap: { color: 0x020203, rough: 0.9, metal: 0, shine: 0.3 },
  under: { color: 0x08090a, rough: 0.95, metal: 0, shine: 0.4 },
  tyre: { color: 0x0f1012, rough: 0.85, metal: 0, shine: 0.8 },
  alloy: { color: 0xc6cacf, rough: 0.3, metal: 0.72, shine: 1 },
  alloyDark: { color: 0x34373b, rough: 0.4, metal: 0.7, shine: 1 },
  disc: { color: 0xb4b7ba, rough: 0.42, metal: 0.35, shine: 1 },
  caliper: { color: 0x7b7f84, rough: 0.45, metal: 0.4, shine: 1 },
  chrome: { color: 0xd8dce0, rough: 0.1, metal: 1, shine: 1 },
  satin: { color: 0x868a8f, rough: 0.38, metal: 0.8, shine: 1 },
  plate: { color: 0xdfe2e4, rough: 0.5, metal: 0, shine: 1 },
  ink: { color: 0x1d2b4a, rough: 0.6, metal: 0, shine: 1 },
  seat: { color: 0x2b2d31, rough: 0.85, metal: 0, shine: 0.6 },
  cabin: { color: 0x101114, rough: 0.9, metal: 0, shine: 0.5 },
  lining: { color: 0x3b3d40, rough: 0.95, metal: 0, shine: 0.5 },
  housing: { color: 0x101214, rough: 0.3, metal: 0.4, shine: 0.7 },
  red: { color: 0x4d0408, rough: 0.3, metal: 0, shine: 0.6 },
  mirror: { color: 0xc4ccd4, rough: 0.02, metal: 1, shine: 1 },
} satisfies Record<string, Surface>;

export type Swatch = keyof typeof SWATCHES;
const names = Object.keys(SWATCHES) as Swatch[];
export const swatchIndex = (s: Swatch) => names.indexOf(s);

/** Lamp segments that can be lit one by one. */
export const LAMPS = ['head', 'day', 'tail', 'brake', 'reverse', 'left', 'right'] as const;
