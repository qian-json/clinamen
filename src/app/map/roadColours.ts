/** What a road looks like from above in each season: its face, big road to small, and the edge that lifts it off the land. */
import type { SurfaceId } from '../../core/sim/surfaces';
import type { RoadKind } from '../../core/road/tiles';

type Shades = Record<RoadKind, string> & { edge: string };

export const ROADS: Record<SurfaceId, Shades> = {
  dry: { motorway: '#4f5a66', trunk: '#565f69', primary: '#5d646b', secondary: '#6a7074', tertiary: '#757b7d', minor: '#8c9190', service: '#a5a89f', edge: '#f1efdf' },
  rain: { motorway: '#20272f', trunk: '#242b33', primary: '#282f37', secondary: '#303840', tertiary: '#38414a', minor: '#4a545c', service: '#626d72', edge: '#a9b8b4' },
  gravel: { motorway: '#7d6849', trunk: '#846e4d', primary: '#8b7452', secondary: '#957d59', tertiary: '#9d8560', minor: '#ab9370', service: '#b9a380', edge: '#fbeccb' },
  snow: { motorway: '#4c566f', trunk: '#535d75', primary: '#5c667d', secondary: '#6b758b', tertiary: '#7a8398', minor: '#929bad', service: '#acb3c2', edge: '#fdfbfd' },
  ice: { motorway: '#2f4058', trunk: '#333f50', primary: '#3a4b61', secondary: '#4b5d73', tertiary: '#5b6d82', minor: '#7d8ea2', service: '#9fabb9', edge: '#fbfdff' },
};

/** The road someone picked: bolder than the rest, with a yellow line down the middle. Gravel has none. */
export const PICKED: Record<SurfaceId, { edge: string; face: string; line: string }> = {
  dry: { edge: '#fffdf0', face: '#3d444b', line: '#ffd23e' },
  rain: { edge: '#d3dedd', face: '#161b21', line: '#e8b92c' },
  gravel: { edge: '#fff6dd', face: '#8a6c43', line: '#a88a62' },
  snow: { edge: '#ffffff', face: '#37415a', line: '#f0c34a' },
  ice: { edge: '#ffffff', face: '#1f2f45', line: '#ffc400' },
};
/** Where to slow down. The table paints it the same. */
export const SLOW = '#ffb000';
/** Where slowing down is too late. */
export const LATE = '#d5231c';
