import {
  HalfFloatType, LinearMipmapLinearFilter, PerspectiveCamera, Vector3, WebGLRenderTarget, type Matrix4, type Scene, type Texture,
  type WebGLRenderer,
} from 'three';

/** Things on this layer show up in the road. */
export const MIRROR_LAYER = 2;

/**
 * What glare ice and wet asphalt reflect: the trees, the sky and the car, drawn once more from below the road at
 * a fraction of the size. Smaller copies of the picture stand in for rougher ice, and for wet stone.
 */
export interface Mirror {
  texture: Texture;
  target: WebGLRenderTarget;
  /** `at` is a point on the road. `rise` is how much the road climbs per metre there, in x and z. */
  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, at: Vector3, rise: { x: number; z: number }, matrix: Matrix4): void;
  dispose(): void;
}

export function makeMirror(): Mirror {
  const target = new WebGLRenderTarget(64, 64, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const below = new PerspectiveCamera();
  below.layers.set(MIRROR_LAYER);
  const look = new Vector3(), up = new Vector3(), v = new Vector3(), size = { x: 0, y: 0 };
  const flip = (p: Vector3, at: Vector3, up: Vector3) => p.addScaledVector(up, -2 * v.subVectors(p, at).dot(up));

  return {
    texture: target.texture,
    target,
    render(renderer, scene, camera, at, rise, matrix) {
      up.set(-rise.x, 1, -rise.z).normalize();
      const full = renderer.domElement;
      const w = Math.min(1024, Math.round(full.width * 0.36)), h = Math.round((w * full.height) / full.width);
      if (size.x !== w || size.y !== h) {
        target.setSize(w, h);
        size.x = w;
        size.y = h;
      }
      camera.getWorldDirection(look).add(camera.position);
      below.position.copy(camera.position);
      flip(below.position, at, up);
      below.up.set(0, 1, 0);
      flip(look, at, up);
      below.lookAt(look);
      below.projectionMatrix.copy(camera.projectionMatrix);
      below.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      below.updateMatrixWorld();
      renderer.setRenderTarget(target);
      renderer.render(scene, below);
      renderer.setRenderTarget(null);
      matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(below.projectionMatrix).multiply(below.matrixWorldInverse);
    },
    dispose: () => target.dispose(),
  };
}
