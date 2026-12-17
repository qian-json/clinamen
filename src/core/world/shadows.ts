import {
  Color, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Material, Mesh, OrthographicCamera, PlaneGeometry, RGFormat, Scene,
  ShaderMaterial, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget, type Object3D, type WebGLRenderer,
} from 'three';
import { compileInPieces } from '../shaders';
import type { Shade } from './shade';

/**
 * Shadows of everything that stands still, seen from the sun and kept until the camera has moved
 * on. The ground is always the last thing a sunbeam meets, so it's enough to know what covers it and
 * how high up that is: no depth comparison, no flicker, and edges that soften with height.
 */
export interface Shadows {
  /** Give a mesh a plain material to be drawn with from the sun's side. */
  cast(mesh: Mesh, material: Material): void;
  forget(mesh: Mesh): void;
  /**
   * Redraw if the spot of interest moved or the light turned. `reach` is how many metres around it matter.
   * `turning` while the light is on its way somewhere: then only every few pictures, because this is a lot of work.
   */
  update(renderer: WebGLRenderer, focus: Vector3, reach: number, sun: Vector3, soft: number, turning: boolean): void;
  /** Builds the shaders of everything that casts a shadow, without holding up the page. */
  compile(renderer: WebGLRenderer): Promise<unknown>;
  /** Redraw next time no matter what. */
  stale(): void;
  dispose(): void;
}

/** Meshes on this layer are the ones the sun's camera sees. */
const SUN_LAYER = 1;
export const TALLEST = 24;
/** Pictures between two shadows while the light turns. */
const EVERY = 7;

/** What casters write: covered, and how high above the ground. */
export const CAST = /* glsl */ `gl_FragColor = vec4(1.0, clamp(height / ${TALLEST.toFixed(1)}, 0.0, 1.0), 0.0, 1.0);`;

export function makeShadows(shade: Shade, world: Scene, size: number): Shadows {
  const sharp = new WebGLRenderTarget(size, size, { format: RGFormat, type: UnsignedByteType });
  const options = { format: RGFormat, type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter };
  // Softened at half size: a quarter of the work, and it only ever gets blurrier from here.
  const half = new WebGLRenderTarget(size / 2, size / 2, options);
  const done = new WebGLRenderTarget(size / 2, size / 2, { ...options, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 3000);
  camera.layers.set(SUN_LAYER);
  const casters = new Map<Mesh, Material>();

  const blur = new ShaderMaterial({
    uniforms: { uFrom: { value: null }, uStep: { value: new Vector2() } },
    depthTest: false,
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 at; uniform sampler2D uFrom; uniform vec2 uStep;
      void main() {
        vec2 sum = vec2(0.0); float all = 0.0;
        for (int i = -6; i <= 6; i++) {
          float x = float(i), k = exp(-x * x * 0.07);
          sum += texture2D(uFrom, at + uStep * x).rg * k; all += k;
        }
        gl_FragColor = vec4(sum / all, 0.0, 1.0);
      }`,
  });
  const flat = new Scene(), square = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new Mesh(new PlaneGeometry(2, 2), blur);
  quad.frustumCulled = false;
  flat.add(quad);

  const lastFocus = new Vector3(Infinity), lastSun = new Vector3(), centre = new Vector3(), black = new Color(0), before = new Color();
  let lastSoft = -1, lastReach = 0, since = 0;

  return {
    cast(mesh, material) {
      casters.set(mesh, material);
      mesh.layers.enable(SUN_LAYER);
      lastSoft = -1;
    },
    forget(mesh) {
      casters.delete(mesh);
    },
    stale() { lastSoft = -1; },
    compile(renderer) {
      // One at a time, each in the clothes it wears for the sun only while it's asked, because pictures are drawn in between.
      const standing = [...casters.keys()].filter((mesh) => {
        let top: Object3D = mesh;
        while (top.parent) top = top.parent;
        return top === world;
      });
      return compileInPieces(renderer, standing, camera, world, {
        target: sharp,
        around(ask, part) {
          const mesh = part as Mesh, before = mesh.material;
          mesh.material = casters.get(mesh) ?? before;
          ask();
          mesh.material = before;
        },
      });
    },
    update(renderer, focus, wanted, sun, soft, turning) {
      // In steps, so a rising camera doesn't redraw it every frame.
      const reach = 120 * 2 ** Math.max(0, Math.round(Math.log2(wanted / 120) * 2) / 2);
      const turned = lastSun.distanceToSquared(sun) > 1e-5 || Math.abs(soft - lastSoft) > 0.02;
      if (turning && lastSoft >= 0 && ++since < EVERY) return;
      if (!turned && reach === lastReach && lastFocus.distanceToSquared(focus) < (reach * 0.2) ** 2) return;
      since = 0;
      lastReach = reach;
      lastFocus.copy(focus);
      lastSun.copy(sun);
      lastSoft = soft;

      // Low sun squashes the ground in its view, so the picture can be squashed too and stay sharp.
      const tall = reach * Math.max(0.12, sun.y) + TALLEST;
      camera.left = -reach;
      camera.right = reach;
      camera.top = tall;
      camera.bottom = -tall;
      camera.up.set(0, 1, 0);
      camera.position.copy(centre.copy(focus)).addScaledVector(sun, 1500);
      camera.lookAt(centre);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      shade.uniforms.uShadowMatrix.value
        .makeScale(0.5, 0.5, 0.5).setPosition(0.5, 0.5, 0.5)
        .multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      const texel = (4 * reach) / size;
      shade.uniforms.uShadowShape.value.set(soft / texel, TALLEST);

      const own = new Map<Mesh, Material | Material[]>();
      for (const [mesh, material] of casters) {
        own.set(mesh, mesh.material);
        mesh.material = material;
      }
      renderer.getClearColor(before);
      const alpha = renderer.getClearAlpha();
      renderer.setClearColor(black, 0);
      renderer.setRenderTarget(sharp);
      renderer.clear();
      renderer.render(world, camera);
      for (const [mesh, material] of own) mesh.material = material;

      const stretch = reach / tall;
      for (const [from, to, x, y] of [[sharp, half, 1, 0], [half, done, 0, stretch]] as const) {
        blur.uniforms.uFrom.value = from.texture;
        blur.uniforms.uStep.value.set((x * 0.7) / size, (y * 0.7) / size);
        renderer.setRenderTarget(to);
        renderer.render(flat, square);
      }
      renderer.setRenderTarget(null);
      renderer.setClearColor(before, alpha);
      shade.uniforms.uShadowMap.value = done.texture;
      shade.uniforms.uShadowOn.value = 1;
    },
    dispose() {
      sharp.dispose(); half.dispose(); done.dispose(); blur.dispose(); quad.geometry.dispose();
    },
  };
}
