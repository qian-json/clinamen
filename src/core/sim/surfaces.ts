/** The five roads you can drive on, and what each one does to the tyres. */

export type SurfaceId = 'dry' | 'rain' | 'gravel' | 'snow' | 'ice';
export type TyreId = 'allSeason' | 'winter' | 'worn';

export interface Surface {
  id: SurfaceId;
  name: string;
  /** Usual grip on ordinary all-season tyres, and the least and most a day like that can give. */
  grip: number;
  least: number;
  most: number;
}

/** In the order the dial shows them, most grip first. */
export const SURFACES: readonly Surface[] = [
  { id: 'dry', name: 'Dry', grip: 0.8, least: 0.7, most: 0.9 },
  { id: 'rain', name: 'Rain', grip: 0.55, least: 0.4, most: 0.65 },
  { id: 'gravel', name: 'Gravel', grip: 0.45, least: 0.35, most: 0.55 },
  { id: 'snow', name: 'Snow', grip: 0.28, least: 0.2, most: 0.35 },
  { id: 'ice', name: 'Ice', grip: 0.12, least: 0.06, most: 0.18 },
];

export const surface = (id: SurfaceId): Surface => SURFACES.find((one) => one.id === id)!;

const TYRES: Record<TyreId, Record<SurfaceId, number>> = {
  allSeason: { dry: 1, rain: 1, gravel: 1, snow: 1, ice: 1 },
  winter: { dry: 0.93, rain: 0.95, gravel: 1, snow: 1.3, ice: 1.3 },
  worn: { dry: 1, rain: 0.75, gravel: 0.9, snow: 0.75, ice: 0.9 },
};

/** Grip these tyres get on this road. */
export const gripOn = (id: SurfaceId, tyres: TyreId): number => surface(id).grip * TYRES[tyres][id];
