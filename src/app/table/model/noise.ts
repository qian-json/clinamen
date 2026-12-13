/**
 * Soft random speckle for the snow, the ice and the cut sides. It's read from one small picture instead of
 * being worked out for every pixel, which is what keeps a screen full of snow quick to draw.
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, type IUniform } from 'three';

const SIZE = 256;

function speckle(): DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  let seed = 7;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    data[i] = seed >>> 24;
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export const noiseUniform: IUniform = { value: speckle() };

export const NOISE_GLSL = /* glsl */ `
uniform sampler2D uNoise;
/** Four different speckles at once, about one unit across each. */
vec4 grains(vec2 p) { return texture2D(uNoise, p / ${SIZE.toFixed(1)}); }
/** One speckle with rounder blobs, for when they're big enough to see. */
float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 step_ = p / ${SIZE.toFixed(1)};
  return textureGrad(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${SIZE.toFixed(1)}, dFdx(step_), dFdy(step_)).r;
}`;
