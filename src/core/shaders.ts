import type { WebGLRenderer } from 'three';
import { pacer } from './pace';

/**
 * Reads what every made shader takes in, a few at a time. The first picture with a new shader would otherwise ask about
 * all of its inputs at once, which can take tens of milliseconds on a big one. Call it after `compileAsync` is done.
 */
export async function primeShaders(renderer: WebGLRenderer): Promise<void> {
  const pace = pacer();
  for (const program of renderer.info.programs ?? []) {
    await pace();
    program.getUniforms();
  }
}
