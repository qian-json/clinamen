/** The few materials this screen is made of. The same colours are in style.css. */
import { Color, type IUniform } from 'three';
import { palette, paletteAt, type Palette } from '../../core/world/palette';
import { SURFACES, type SurfaceId } from '../../core/sim';

export const INK = '#14212b';
export const LACQUER = '#f6fafd';
export const BIRCH = '#e3c79a';
export const YELLOW = '#f7b500';
/** The distance taken apart: noticing, slowing down and room for a worse day, in the order you'd drive them. */
export const PARTS = ['#6fbbe2', YELLOW, '#2f8f7f'] as const;
/** The same red car everywhere. */
export const CAR = '#d01512';

export const order = (id: SurfaceId): number => SURFACES.findIndex((one) => one.id === id);

/** One palette colour for all five roads, in the order of the dial, for a shader to pick from. */
export const five = (key: keyof Palette): IUniform<Color[]> => ({ value: SURFACES.map(({ id }) => new Color(palette[id][key])) });

/** The same colours where the land is this dry, 0 to 1. */
export const dry = ({ value }: IUniform<Color[]>, key: keyof Palette, share: number): void =>
  SURFACES.forEach(({ id }, i) => value[i].set(paletteAt(id, share)[key]));
