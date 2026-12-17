/**
 * The macro lens. Draws the scene once, sharp, then mixes in two soft copies wherever something is nearer
 * or farther than the spot in focus. That shallow focus is most of what makes it look small. The paper
 * behind the model stays see-through, so the page shows.
 */
import {
  DepthTexture, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, SRGBColorSpace, ShaderMaterial,
  UnsignedByteType, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget, type PerspectiveCamera, type Scene, type WebGLRenderer,
} from 'three';
import { compileInPieces, piecesOf, primeShaders } from '../../../core/shaders';

export interface Lens {
  /** Metres from the camera that are sharp, metres either side that stay nearly so, and how strong the blur gets, 0 to 1. */
  focus: number;
  range: number;
  blur: number;
  resize(width: number, height: number): void;
  /** Gives back the big pictures, one for each call. `resize` brings them back. */
  shrink(): (() => void)[];
  draw(scene: Scene, camera: PerspectiveCamera): void;
  /** Get everything in the scene ready to draw, also what isn't showing yet, so it doesn't stutter when it appears. */
  warm(scene: Scene, camera: PerspectiveCamera): Promise<void>;
  dispose(): void;
}

const VERTEX = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** The softness comes up over this many times the sharp part, but never over more metres than this. */
const [RAMP, LONGEST] = [2.6, 70];

/** 0 in focus, 1 as soft as it gets, for one reading of the depth picture. */
const OFF_FOCUS = /* glsl */ `float offFocus(float z) {
  float far = uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x));
  return clamp((abs(far - uFocus.x) - uFocus.y) / uFocus.z, 0.0, 1.0);
}`;

/** Pixels across one spot of the halo picture, and how far each of its five steps goes, as a share of the height. */
const GATHER = 4;
const REACH = 0.0035;

export function makeLens(renderer: WebGLRenderer): Lens {
  const sharp = new WebGLRenderTarget(4, 4, { samples: 4, type: UnsignedByteType, colorSpace: SRGBColorSpace, depthTexture: new DepthTexture(4, 4, UnsignedIntType) });
  const small = () => new WebGLRenderTarget(4, 4, { type: HalfFloatType, colorSpace: LinearSRGBColorSpace, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  const [a, b, c, d, halo, spare] = [small(), small(), small(), small(), small(), small()];
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const sheet = new Mesh(new PlaneGeometry(2, 2));
  sheet.frustumCulled = false;

  const soften = new ShaderMaterial({
    blending: NoBlending, depthTest: false, depthWrite: false,
    uniforms: { uFrom: { value: null }, uStep: { value: new Vector2() } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `uniform sampler2D uFrom; uniform vec2 uStep; varying vec2 vUv;
      void main() {
        vec4 sum = texture2D(uFrom, vUv) * 0.227;
        sum += (texture2D(uFrom, vUv + uStep * 1.385) + texture2D(uFrom, vUv - uStep * 1.385)) * 0.316;
        sum += (texture2D(uFrom, vUv + uStep * 3.231) + texture2D(uFrom, vUv - uStep * 3.231)) * 0.0703;
        gl_FragColor = sum;
      }`,
  });
  // How far out of focus the model is around each spot, spread a little past its own edges. Bare paper reads
  // this, so a soft tree fades out over the paper instead of stopping at its old sharp outline. First every
  // reading of the depth picture is gathered, so no thin branch is missed, then it's spread sideways and up.
  const gather = new ShaderMaterial({
    blending: NoBlending, depthTest: false, depthWrite: false,
    uniforms: { uDepth: { value: sharp.depthTexture }, uNearFar: { value: new Vector2() }, uFocus: { value: new Vector3() } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `uniform sampler2D uDepth; uniform vec2 uNearFar; uniform vec3 uFocus;
      ${OFF_FOCUS}
      void main() {
        float most = 0.0;
        ivec2 corner = ivec2(gl_FragCoord.xy) * ${GATHER};
        for (int i = 0; i < ${GATHER}; i++) for (int j = 0; j < ${GATHER}; j++) {
          float z = texelFetch(uDepth, corner + ivec2(i, j), 0).r;
          if (z < 1.0) most = max(most, offFocus(z));
        }
        gl_FragColor = vec4(most, 0.0, 0.0, 1.0);
      }`,
  });
  const widen = new ShaderMaterial({
    blending: NoBlending, depthTest: false, depthWrite: false,
    uniforms: { uFrom: { value: null }, uStep: { value: new Vector2() } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `uniform sampler2D uFrom; uniform vec2 uStep; varying vec2 vUv;
      void main() {
        float most = 0.0;
        for (int i = -5; i <= 5; i++) most = max(most, texture2D(uFrom, vUv + uStep * float(i)).r);
        gl_FragColor = vec4(most, 0.0, 0.0, 1.0);
      }`,
  });
  const join = new ShaderMaterial({
    blending: NoBlending, depthTest: false, depthWrite: false,
    uniforms: {
      uSharp: { value: sharp.texture }, uHalo: { value: halo.texture }, uDepth: { value: sharp.depthTexture }, uSoft: { value: b.texture }, uSofter: { value: d.texture },
      uNearFar: { value: new Vector2() }, uFocus: { value: new Vector3() }, uBlur: { value: 0 },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `uniform sampler2D uSharp, uDepth, uSoft, uSofter, uHalo; uniform vec2 uNearFar; uniform vec3 uFocus; uniform float uBlur; varying vec2 vUv;
      ${OFF_FOCUS}
      void main() {
        float z = texture2D(uDepth, vUv).r;
        float off = uBlur * (z >= 1.0 ? texture2D(uHalo, vUv).r : offFocus(z));
        vec4 colour = mix(texture2D(uSharp, vUv), texture2D(uSoft, vUv), smoothstep(0.02, 0.45, off));
        colour = mix(colour, texture2D(uSofter, vUv), smoothstep(0.4, 1.0, off));
        // The table shade has no depth of its own and its colour is already multiplied by how solid it is.
        gl_FragColor = vec4(colour.a > 0.0 ? colour.rgb / colour.a : vec3(0.0), colour.a);
        gl_FragColor = linearToOutputTexel(gl_FragColor);
        gl_FragColor.rgb *= gl_FragColor.a;
      }`,
  });

  function pass(from: WebGLRenderTarget, to: WebGLRenderTarget, x: number, y: number): void {
    sheet.material = soften;
    soften.uniforms.uFrom.value = from.texture;
    soften.uniforms.uStep.value.set(x / to.width, y / to.height);
    renderer.setRenderTarget(to);
    renderer.render(sheet, flat);
  }

  const lens: Lens = {
    focus: 100,
    range: 20,
    blur: 1,
    resize(width, height) {
      sharp.setSize(width, height);
      const size = (k: number): [number, number] => [Math.max(2, Math.round(width / k)), Math.max(2, Math.round(height / k))];
      // Blur by a share of the picture, not by pixels, so it looks the same on every screen.
      const unit = Math.max(2, height / 500);
      a.setSize(...size(unit));
      b.setSize(...size(unit));
      c.setSize(...size(unit * 2));
      d.setSize(...size(unit * 2));
      halo.setSize(...size(GATHER));
      spare.setSize(...size(GATHER));
    },
    shrink: () => [sharp, a, b, c, d, halo, spare].map((target) => () => target.setSize(2, 2)),
    async warm(scene, camera) {
      const made: Promise<unknown>[] = [];
      // The four sheets too, each for the kind of picture it draws into, or the first real picture waits for them.
      for (const [material, target] of [[soften, a], [gather, halo], [widen, spare], [join, null]] as const) {
        sheet.material = material;
        renderer.setRenderTarget(target);
        made.push(renderer.compileAsync(sheet, flat));
      }
      renderer.setRenderTarget(null);
      // The board itself a few things at a time: it's asked for every new curve, often while the map is diving.
      made.push(compileInPieces(renderer, piecesOf(scene), camera, scene, { target: sharp }));
      await Promise.all(made);
      await primeShaders(renderer);
    },
    dispose() {
      for (const target of [sharp, a, b, c, d, halo, spare]) target.dispose();
      for (const material of [soften, gather, widen, join]) material.dispose();
      sheet.geometry.dispose();
    },
    draw(scene, camera) {
      renderer.setRenderTarget(sharp);
      renderer.clear();
      renderer.render(scene, camera);
      if (lens.blur > 0) {
        pass(sharp, a, 0.8, 0);
        pass(a, b, 0, 0.8);
        pass(b, c, 1.25, 0);
        pass(c, d, 0, 1.25);
      }
      for (const { uniforms } of [gather, join]) {
        uniforms.uNearFar.value.set(camera.near, camera.far);
        uniforms.uFocus.value.set(lens.focus, lens.range, Math.min(LONGEST, lens.range * RAMP));
      }
      sheet.material = gather;
      renderer.setRenderTarget(halo);
      renderer.render(sheet, flat);
      sheet.material = widen;
      for (const [from, to, across, up] of [[halo, spare, 1, 0], [spare, halo, 0, 1]] as const) {
        widen.uniforms.uFrom.value = from.texture;
        widen.uniforms.uStep.value.set((across * REACH * to.height) / to.width, up * REACH);
        renderer.setRenderTarget(to);
        renderer.render(sheet, flat);
      }
      join.uniforms.uBlur.value = lens.blur;
      sheet.material = join;
      renderer.setRenderTarget(null);
      renderer.render(sheet, flat);
    },
  };
  return lens;
}
