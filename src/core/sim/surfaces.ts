/**
 * The five roads you can drive on, and what each one does to the tyres. README.md lists the tests behind every number
 * and says which ones are our own estimates.
 */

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
  { id: 'gravel', name: 'Gravel', grip: 0.5, least: 0.4, most: 0.6 },
  { id: 'snow', name: 'Snow', grip: 0.28, least: 0.2, most: 0.35 },
  { id: 'ice', name: 'Ice', grip: 0.12, least: 0.06, most: 0.18 },
];

export const surface = (id: SurfaceId): Surface => SURFACES.find((one) => one.id === id)!;

/** Grip next to all-season tyres with good tread. Worn means about 4/32 inch (3 mm) left. */
const TYRES: Record<TyreId, Record<SurfaceId, number>> = {
  allSeason: { dry: 1, rain: 1, gravel: 1, snow: 1, ice: 1 },
  winter: { dry: 0.93, rain: 0.95, gravel: 1, snow: 1.3, ice: 1.4 },
  worn: { dry: 1, rain: 0.7, gravel: 0.95, snow: 0.85, ice: 0.9 },
};

/** Grip these tyres get on this road. */
export const gripOn = (id: SurfaceId, tyres: TyreId): number => surface(id).grip * TYRES[tyres][id];

/** Ice isn't measured much slicker than this, so nothing plans for it. */
const SLICKEST = 0.05;

/**
 * The grip to plan for when today turns out worse than usual for this road: the surface's own `least`, in
 * proportion for other tyres. Without a surface it goes by the grip, since slippery roads vary more than dry ones.
 */
export function worstGrip(grip: number, id?: SurfaceId): number {
  const { least, grip: usual } = id ? surface(id) : { least: Math.min(0.875, 0.434 + 0.551 * grip), grip: 1 };
  return Math.max(Math.min(grip, SLICKEST), (grip * least) / usual);
}

/** The grip a setup should be planned for. */
export const leastGrip = ({ grip, surface: id, least }: { grip: number; surface?: SurfaceId; least?: number }): number =>
  least ?? worstGrip(grip, id);
