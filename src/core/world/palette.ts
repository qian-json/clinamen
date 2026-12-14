/** The colours the five roads share, so the map, the table and the drive look like one place. Ordinary sRGB hex. */
import type { SurfaceId } from '../sim/surfaces';

export interface Palette {
  /** Open ground, and the same ground where it's worn or in shade. */
  ground: string;
  groundDark: string;
  /** Leaves and needles. */
  trees: string;
  treesDark: string;
  road: string;
  roadWorn: string;
  water: string;
  /** Sky near the horizon, for haze and for the page behind the table. */
  sky: string;
}

export const palette: Record<SurfaceId, Palette> = {
  dry: { ground: '#8fae55', groundDark: '#5f8040', trees: '#4c7a3a', treesDark: '#2f5230', road: '#6f7377', roadWorn: '#8a8d8f', water: '#5aa3c9', sky: '#bcd9ee' },
  rain: { ground: '#6d8f58', groundDark: '#466446', trees: '#355f3c', treesDark: '#22402d', road: '#2d3238', roadWorn: '#3b4249', water: '#5d7c8c', sky: '#a3b0b8' },
  gravel: { ground: '#c6ab68', groundDark: '#94824c', trees: '#7c8446', treesDark: '#555f36', road: '#c2a67c', roadWorn: '#a88a62', water: '#6f9fae', sky: '#f1d6a8' },
  snow: { ground: '#eef2f8', groundDark: '#b9c6de', trees: '#53707c', treesDark: '#33495a', road: '#d3dbe6', roadWorn: '#8e9aab', water: '#9fbfd8', sky: '#d9b9cf' },
  ice: { ground: '#e6edf7', groundDark: '#a9bcdc', trees: '#4a6676', treesDark: '#2d4356', road: '#3f5872', roadWorn: '#2c4159', water: '#8fb7d6', sky: '#b7cdea' },
};
