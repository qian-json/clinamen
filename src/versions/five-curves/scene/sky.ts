import { CanvasTexture, CustomBlending, LinearFilter, Mesh, PlaneGeometry, Vector2, Vector3, Vector4, type IUniform } from 'three';
import type { Lens } from './camera';
import type { PosterColours } from './inks';
import { clamp } from './line';
import { rgb, type Shade } from './shade';

/** What the flat layers need to know about the camera. */
export function makeFrame() {
  const uniforms: Record<string, IUniform> = {
    /** Camera direction, pixels per slope and sideways shift in screen units, and the road's direction. */
    uView: { value: new Vector4() },
    /** Height of the horizon, and of the sky above it, in screen units. */
    uHorizon: { value: new Vector2() },
    /** Sky height and width in pixels. */
    uSize: { value: new Vector2(1, 1) },
  };
  return {
    uniforms,
    set(lens: Lens, yaw: number, shift: number, heading: number, width: number, height: number) {
      uniforms.uView.value.set(yaw, (2 * lens.focal) / width, 2 * shift, heading);
      uniforms.uHorizon.value.set(1 - (2 * lens.horizon) / height, (2 * lens.horizon) / height);
      uniforms.uSize.value.set(width, lens.horizon);
    },
  };
}
export type Frame = ReturnType<typeof makeFrame>;

/** Flat sky, a sun or moon, and hard rings of light around it. */
export function makeSky(colours: PosterColours, frame: Frame, shade: Shade) {
  const material = shade.material({
    own: {
      ...frame.uniforms, uSky: { value: rgb(colours.sky) }, uGlowInk: { value: rgb(colours.glow) }, uSunInk: { value: rgb(colours.sun) },
      uSunAt: { value: new Vector3((colours.sunAt * Math.PI) / 180, colours.sunHigh, colours.sunSize) }, uStars: { value: colours.headlights },
    },
    options: { depthTest: false, depthWrite: false },
    vertex: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragment: /* glsl */ `
      varying vec2 vAt;
      uniform vec3 uSky, uGlowInk, uSunInk, uSunAt;
      uniform vec4 uView;
      uniform vec2 uHorizon, uSize;
      uniform float uStars;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
      void main() {
        // In shares of the sky's height, from the horizon up.
        float up = (vAt.y - uHorizon.x) / uHorizon.y, wide = uSize.x / uSize.y;
        float turned = uView.w + uSunAt.x - uView.x;
        vec2 sun = vec2((-tan(turned) * uView.y + uView.z) * 0.5 * wide, uSunAt.y);
        vec2 at = vec2(vAt.x * 0.5 * wide, up);
        float d = length(at - sun) / uSunAt.z;
        if (cos(turned) < 0.1) d = 1e3;
        float ring = 0.0;
        for (int i = 0; i < 3; i++) ring += 1.0 - edge(1.55 + float(i) * (0.75 + float(i) * 0.35), d);
        vec3 c = mix(uSky, uGlowInk, ring / 3.6);
        // A crescent at night: a second circle takes a bite out of the moon.
        float disc = 1.0 - edge(1.0, d);
        if (uStars > 0.5) {
          disc *= edge(0.86, length(at - sun - vec2(0.42, 0.2) * uSunAt.z) / uSunAt.z);
          float angle = atan(vAt.x - uView.z, uView.y);
          vec2 cell = vec2((uView.x - angle) * uView.y * 0.5 * wide, up) * 9.0, id = floor(cell);
          vec2 spot = vec2(hash(id), hash(id + 7.0)) * 0.7 + 0.15;
          float star = 1.0 - edge(0.018 + 0.02 * hash(id + 3.0), length(fract(cell) - spot));
          c = mix(c, uSunInk, star * step(0.45, hash(id + 11.0)));
        }
        gl_FragColor = vec4(mix(c, uSunInk, disc), 1.0);
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return {
    mesh,
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}

/** Share of the sky's height that stays free under words that matter, for ridges and trees. */
export const NUMBER_FOOT = 0.36;

const FONT = '"Archivo Variable", "Arial Narrow", Impact, sans-serif';

/**
 * The giant words printed between the sky and the ridge. New words come up from behind the land the way
 * the sun does, and the old ones go down the same way.
 */
export function makeSkyWords(frame: Frame, shade: Shade, redraw: () => void) {
  const paper = document.createElement('canvas'), pen = paper.getContext('2d')!;
  const texture = new CanvasTexture(paper);
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = LinearFilter;
  const own = { ...frame.uniforms, uWords: { value: texture }, uInkColour: { value: new Vector3() }, uDown: { value: 1 } };
  const material = shade.material({
    own,
    // Blended, but not `transparent`: that would print it last, on top of the ridge it has to hide behind.
    options: { depthTest: false, depthWrite: false, blending: CustomBlending },
    vertex: /* glsl */ `
      uniform vec2 uHorizon;
      uniform float uDown;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.x, uHorizon.x + (uv.y - uDown) * uHorizon.y, 0.0, 1.0);
      }`,
    fragment: /* glsl */ `
      uniform sampler2D uWords;
      uniform vec3 uInkColour;
      varying vec2 vUv;
      void main() { gl_FragColor = vec4(uInkColour, texture2D(uWords, vUv).a); }`,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -9;

  let words = '', next: string | null = null, clear = false, sizedFor = '', down = 1, size = { width: 1, height: 1, ratio: 1 };

  /**
   * As large as the sky allows. Tall screens break the line where the words say so. The ridge may cut into the
   * name of a place, but never into a verdict: "1.2" without its point would be a lie.
   */
  function print() {
    const { width, height, ratio } = size;
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    if (paper.width !== w || paper.height !== h) {
      paper.width = w;
      paper.height = h;
      texture.dispose();
    } else pen.clearRect(0, 0, w, h);
    if (!words) return void (texture.needsUpdate = true);
    const tall = width < height * 1.9, shorter = (text: string) => text.split('\n')[tall && text.includes('\n') ? 1 : 0];
    const margin = Math.max(16, width * 0.026) * ratio, head = clamp(height * 0.24, 46, 60) * ratio, foot = h * (clear ? NUMBER_FOOT : 0.33);
    pen.textBaseline = 'alphabetic';
    const probe = 200, room = h - head - foot;
    const fit = (lines: string[]) => {
      pen.font = `900 extra-condensed ${probe}px ${FONT}`;
      const widest = Math.max(...lines.map((l) => pen.measureText(l).width));
      return Math.min(((w - margin * 2) / widest) * probe, room / (0.74 + (lines.length - 1) * 0.84));
    };
    // A number that's still counting already has the size, and the lines, of the finished sentence.
    const last = shorter(sizedFor || words), whole = fit([last.replace('|', ' ')]), parts = last.split('|'), broken = fit(parts), split = tall && broken > whole, px = split ? broken : whole;
    const lines = split ? shorter(words).split('|') : [shorter(words).replace('|', ' ')], rows = split ? parts.length : 1;
    pen.font = `900 extra-condensed ${px}px ${FONT}`;
    pen.fillStyle = '#fff';
    lines.forEach((line, i) => pen.fillText(line, margin - px * 0.03, h - foot - (rows - 1 - i) * px * 0.84));
    texture.needsUpdate = true;
  }

  return {
    mesh,
    colour(hex: string) { rgb(hex, own.uInkColour.value); },
    resize(width: number, height: number, ratio: number) {
      if (size.width === width && size.height === height && size.ratio === ratio) return;
      size = { width, height, ratio };
      print();
    },
    get text() { return next ?? words; },
    /** True while there's something up there, or on its way, that nothing may cover. */
    get counting() { return clear && (next ?? words) !== ''; },
    /** `|` marks where a tall screen starts a new line. After a line break comes a shorter version for tall screens. Names go up at once, verdicts rise, and nothing may cover a verdict. `sizeOf` is the longer sentence these words are the start of. */
    say(text: string, atOnce = false, whole = !atOnce, sizeOf = '') {
      if (atOnce && text === words && next === null && clear === whole) return;
      if (text) clear = whole;
      sizedFor = sizeOf;
      if (atOnce) {
        words = text;
        next = null;
        down = 0;
        print();
      } else if (text !== (next ?? words)) next = text;
      redraw();
    },
    refresh: print,
    update(dt: number, calm: boolean): boolean {
      if (next !== null) {
        down = calm ? 1 : Math.min(1, down + dt / 0.22);
        if (down >= 1 || !words) {
          down = 1;
          words = next;
          next = null;
          print();
        }
      } else if (words && down > 0) down = calm ? 0 : Math.max(0, down - dt / 0.62);
      // Down fast, up with a soft landing.
      own.uDown.value = next !== null ? down * down : down ** 3;
      return next !== null || (down > 0 && words !== '');
    },
    dispose() {
      texture.dispose();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
