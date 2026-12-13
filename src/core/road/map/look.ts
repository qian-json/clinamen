/** Colours and type for the map. Everything a version needs to make it its own. */
export interface MapLook {
  land: string;
  water: string;
  wood: string;
  /** Ordinary streets, bigger roads, and the thin line around both. */
  road: string;
  bigRoad: string;
  roadEdge: string;
  /** Roads too thin to have an edge, when you're zoomed out. */
  thinRoad: string;
  text: string;
  /** Painted behind letters so they stay readable over roads. */
  halo: string;
  /** The road under the mouse. */
  hover: string;
  /** The road you picked. */
  route: string;
  /** Curves on it, and the one that's chosen. */
  curve: string;
  chosen: string;
  /** Any CSS font family list. */
  font: string;
}

export const SNOW_MAP: MapLook = {
  land: '#e9edf0', water: '#b9cfdd', wood: '#dbe4e2',
  road: '#ffffff', bigRoad: '#ffffff', roadEdge: '#b4c0c9', thinRoad: '#b4c0c9',
  text: '#33424d', halo: '#eef2f4',
  hover: '#8aa0b0', route: '#1d2b36', curve: '#f5a582', chosen: '#d9480f',
  font: 'system-ui, sans-serif',
};

export const NIGHT_MAP: MapLook = {
  land: '#18222c', water: '#0e161e', wood: '#1b2a2e',
  road: '#3d4d5b', bigRoad: '#5a6d7d', roadEdge: '#111a22', thinRoad: '#41525f',
  text: '#c3d0da', halo: '#18222c',
  hover: '#8ea3b4', route: '#f3f6f8', curve: '#b98a5c', chosen: '#ffa94d',
  font: 'system-ui, sans-serif',
};
