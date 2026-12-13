import { CylinderGeometry, Group, HalfFloatType, LinearFilter, Mesh, PerspectiveCamera, PlaneGeometry, ShaderMaterial, WebGLRenderTarget, type Scene, type WebGLRenderer } from 'three';
import { inCar, type Layout } from './layout';
import { plate } from './shapes';
import { NEARER, type Stuff } from './stuff';

/** The rear-view mirror: a real second picture of the road behind, seen through the back window. */
export interface Mirror {
  object: Group;
  /** Draws what's behind. `x`, `height`, `z` is your head and `heading` where the car points. */
  look(renderer: WebGLRenderer, scene: Scene, x: number, height: number, z: number, heading: number): void;
  /** Gets everything the mirror could ever show ready to draw, so nothing stutters when it first appears. */
  warm(renderer: WebGLRenderer, scene: Scene): void;
  dispose(): void;
}

export function makeMirror(layout: Layout, stuff: Stuff): Mirror {
  const { mirror, focal } = layout;
  const perPixel = mirror.depth / focal, w = mirror.size * perPixel, h = mirror.height * perPixel;
  const object = new Group();
  object.position.set(...inCar(layout, mirror.x, mirror.y, mirror.depth));
  object.rotation.set(0.04, -0.16, 0);

  const sharp = Math.min(devicePixelRatio, 2);
  const target = new WebGLRenderTarget(Math.round(mirror.size * sharp), Math.round(mirror.height * sharp), { type: HalfFloatType, minFilter: LinearFilter });
  // Starts behind the car, or flakes in its own cabin would show up as big pink smears.
  const eye = new PerspectiveCamera(11.5, mirror.size / mirror.height, 5, 900);
  const glass = new ShaderMaterial({
    uniforms: { uBehind: { value: target.texture } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); ${NEARER} }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBehind;
      varying vec2 vUv;
      float box(vec2 p, vec2 half_, float r) { vec2 q = abs(p) - half_ + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      void main() {
        // A mirror swaps left and right.
        vec3 c = texture2D(uBehind, vec2(1.0 - vUv.x, vUv.y)).rgb * 1.5;
        vec2 p = (vUv - 0.5) * vec2(${(w / h).toFixed(3)}, 1.0);
        // The back window: wider at the bottom, with two headrests standing in it.
        float frame = box(p - vec2(0.0, 0.02), vec2(1.42 - p.y * 0.35, 0.4), 0.16);
        float rest = min(box(p - vec2(-0.78, -0.5), vec2(0.2, 0.22), 0.1), box(p - vec2(0.78, -0.5), vec2(0.2, 0.22), 0.1));
        float clear_ = smoothstep(0.03, -0.03, frame) * smoothstep(-0.02, 0.03, rest);
        c = mix(vec3(0.0035, 0.0045, 0.006), c, clear_);
        // Fine heater lines across the glass.
        float wire = smoothstep(0.012, 0.004, abs(fract((p.y + 0.5) * 7.0) - 0.5) / 7.0);
        c *= 1.0 - 0.22 * wire * clear_;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const shell = new Mesh(plate(w * 1.06, h * 1.2, h * 0.36, 0.014), stuff.plastic);
  shell.position.z = -0.016;
  const pane = new Mesh(new PlaneGeometry(w, h), glass);
  const stem = new Mesh(new CylinderGeometry(0.006, 0.009, 0.14, 16).translate(0, 0.07 + h * 0.4, -0.03), stuff.plastic);
  stem.rotation.x = -0.35;
  object.add(shell, pane, stem);

  return {
    object,
    look(renderer, scene, x, height, z, heading) {
      eye.position.set(x - Math.cos(heading) * 1.6, height + 0.1, z + Math.sin(heading) * 1.6);
      eye.rotation.set(0, heading + Math.PI / 2, 0);
      renderer.setRenderTarget(target);
      renderer.render(scene, eye);
      renderer.setRenderTarget(null);
    },
    warm(renderer, scene) {
      renderer.setRenderTarget(target);
      void renderer.compileAsync(scene, eye);
      renderer.setRenderTarget(null);
    },
    dispose() {
      target.dispose();
      glass.dispose();
    },
  };
}
