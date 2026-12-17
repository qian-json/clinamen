import type { Camera, Object3D, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';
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

const drawn = (o: Object3D) => !!((o as { isMesh?: boolean }).isMesh || (o as { isPoints?: boolean }).isPoints || (o as { isLine?: boolean }).isLine || (o as { isSprite?: boolean }).isSprite);

/** What a scene is made of, in pieces of at most `most` things that are drawn: a group while it's small, or else what's in it. */
export function piecesOf(root: Object3D, most = 4): Object3D[] {
  const pieces: Object3D[] = [];
  const visit = (one: Object3D) => {
    let count = 0;
    one.traverse((o) => void (drawn(o) && count++));
    if (!count) return;
    if (count <= most || drawn(one)) pieces.push(one);
    else for (const child of one.children) visit(child);
  };
  visit(root);
  return pieces;
}

export interface Asking {
  /** The picture they'll be drawn into. The window's own, unless you say. */
  target?: WebGLRenderTarget | null;
  /** Runs round each ask, for things that have to be just so while it's asked. */
  around?: (ask: () => void, part: Object3D) => void;
  /** Stops asking once this is false. */
  wanted?: () => boolean;
}

/**
 * Asks for the shaders of these parts, as `world` lights them and `camera` sees them, a few at a time between pictures,
 * and resolves once they're all made. Asking for them all at once holds up a picture for each new shader, and for every
 * thing in the scene even when nothing is new.
 */
export async function compileInPieces(renderer: WebGLRenderer, parts: readonly Object3D[], camera: Camera, world: Scene, { target = null, around = (ask) => ask(), wanted = () => true }: Asking = {}): Promise<void> {
  const pace = pacer(), made: Promise<unknown>[] = [];
  for (const part of parts) {
    await pace();
    if (!wanted()) break;
    renderer.setRenderTarget(target);
    around(() => made.push(renderer.compileAsync(part, camera, world)), part);
    renderer.setRenderTarget(null);
  }
  await Promise.all(made);
}
