/** Lamp segments read their brightness from a tiny texture, so all the lamps are one draw. */
import { Color, DataTexture, DataUtils, HalfFloatType, MeshStandardMaterial, NearestFilter, SRGBColorSpace } from 'three';
import { fill, pixel, strip } from './materials';
import { LAMPS } from './swatches';
import type { Lamp } from './types';
import { KINDS } from './unpack';

interface Bulb {
  /** Colour when off and when lit. */
  off: number;
  lit: number;
  /** Brightness at full power. */
  power: number;
}
const BULBS: Record<Lamp, Bulb> = {
  head: { off: 0x30353b, lit: 0xfff8ee, power: 9 },
  day: { off: 0x6a7076, lit: 0xf4f8ff, power: 4 },
  tail: { off: 0x5c0206, lit: 0xff0200, power: 0.6 },
  brake: { off: 0x5c0206, lit: 0xff0200, power: 1.15 },
  reverse: { off: 0x54565a, lit: 0xfff6e8, power: 6 },
  left: { off: 0x5a2a0c, lit: 0xff6a08, power: 4 },
  right: { off: 0x5a2a0c, lit: 0xff6a08, power: 4 },
};

export function lampMaterial() {
  const glow = new DataTexture(new Uint16Array(KINDS * 4), KINDS, 1, undefined, HalfFloatType), c = new Color();
  glow.magFilter = glow.minFilter = NearestFilter;
  const material = new MeshStandardMaterial({
    map: strip(fill(LAMPS.map((name) => pixel(BULBS[name].off))), SRGBColorSpace),
    emissiveMap: glow, emissive: 0xffffff, roughness: 0.35, metalness: 0, envMapIntensity: 0.5,
  });
  return {
    material,
    /** Brightness of one lamp, 0 to 1. */
    set(name: Lamp, level: number) {
      const { lit, power } = BULBS[name], data = glow.image.data as unknown as Uint16Array, i = LAMPS.indexOf(name) * 4;
      c.set(lit).multiplyScalar(power * level);
      data.set([c.r, c.g, c.b, 1].map((v) => DataUtils.toHalfFloat(v)), i);
      glow.needsUpdate = true;
    },
  };
}
