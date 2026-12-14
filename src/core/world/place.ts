import { Color, Vector4 } from 'three';
import type { SurfaceId } from '../sim/surfaces';
import { palette } from './palette';

/**
 * What a road and the land beside it are made of, as plain data. The sky and the light are in looks.ts.
 * Going from one place to another only slides these numbers: snow melts in patches, grass and leaves
 * grow, puddles fill.
 */
export interface Place {
  /** 1 is deep snow on everything. 0 is bare ground, with leaves on the trees. */
  winter: number;
  /** 1 is a soaked road with puddles. */
  wet: number;
  /** 1 is a gravel road, 0 is asphalt. */
  gravel: number;
  grass: string;
  grassDark: string;
  /** Spruces, and then everything with leaves. */
  needle: string;
  needleDark: string;
  leaf: string;
  leafDark: string;
  /** What flies up from the road. */
  dust: string;
  /** How it flies: seconds it lasts, metres it grows to, how thick it is, and how much the wind carries it. */
  puff: readonly [number, number, number, number];
}

const winter: Place = {
  winter: 1, wet: 0, gravel: 0,
  grass: '#8f8a63', grassDark: '#5c5840',
  // Dark, so the snow on the boughs stands out.
  needle: '#4b5f48', needleDark: '#25332c', leaf: '#8a8a50', leafDark: '#55582f',
  dust: '#f3f7fb', puff: [1.9, 0.91, 1, 0],
};

const shared = (id: SurfaceId) => ({
  grass: palette[id].ground, grassDark: palette[id].groundDark, needle: palette[id].trees, needleDark: palette[id].treesDark,
});

export const places: Record<SurfaceId, Place> = {
  dry: { winter: 0, wet: 0, gravel: 0, ...shared('dry'), leaf: '#6c9440', leafDark: '#375c2c', dust: '#c9c7c4', puff: [1.6, 1.8, 0.3, 0.5] },
  rain: { winter: 0, wet: 1, gravel: 0, ...shared('rain'), leaf: '#5f8a46', leafDark: '#2d5030', dust: '#dfe6ea', puff: [1.05, 1.5, 0.5, 0.5] },
  gravel: { winter: 0, wet: 0, gravel: 1, ...shared('gravel'), leaf: '#a39d4c', leafDark: '#666a35', dust: palette.gravel.road, puff: [4.2, 3.6, 1, 1] },
  snow: winter,
  ice: winter,
};

const COLOURS = ['grass', 'grassDark', 'needle', 'needleDark', 'leaf', 'leafDark', 'dust'] as const;
const NUMBERS = ['winter', 'wet', 'gravel'] as const;

/** A place turned into linear colours and numbers that can be blended. */
export class Cover {
  winter = 1;
  wet = 0;
  gravel = 0;
  grass = new Color(); grassDark = new Color(); needle = new Color(); needleDark = new Color();
  leaf = new Color(); leafDark = new Color(); dust = new Color();
  puff = new Vector4();

  set(place: Place): this {
    for (const k of COLOURS) this[k].set(place[k]);
    for (const k of NUMBERS) this[k] = place[k];
    this.puff.set(...place.puff);
    return this;
  }

  blend(a: Cover, b: Cover, t: number): this {
    for (const k of COLOURS) this[k].lerpColors(a[k], b[k], t);
    for (const k of NUMBERS) this[k] = a[k] + (b[k] - a[k]) * t;
    this.puff.lerpVectors(a.puff, b.puff, t);
    return this;
  }

  copy(a: Cover): this {
    return this.blend(a, a, 0);
  }
}
