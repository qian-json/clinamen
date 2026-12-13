import type { WebGLRenderer } from 'three';

export type Detail = 'high' | 'low';

/** A guess at what this machine can draw, from the name of its graphics chip. */
export function guessDetail(renderer: WebGLRenderer): Detail {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low';
  if (/apple (m\d|a1[4-9])|apple gpu|nvidia|geforce|rtx|radeon rx|iris.*xe|arc/i.test(name)) return 'high';
  if (/intel|mali|adreno [2-6]|powervr|uhd|hd graphics/i.test(name)) return 'low';
  return (navigator.hardwareConcurrency ?? 4) >= 8 ? 'high' : 'low';
}
