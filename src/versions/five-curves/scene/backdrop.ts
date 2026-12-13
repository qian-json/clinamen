import { Mesh, Vector3 } from 'three';
import { Drawing, hills, range, TONE } from './drawing';
import type { Poster } from './inks';
import { dice } from './line';
import { rgb, type Shade } from './shade';
import type { Frame } from './sky';

/** Everything between the sky and the land. All of it is drawn scenery, not the real view. */
export function makeBackdrop(poster: Poster, frame: Frame, shade: Shade) {
  const { colours, backdrop, seed } = poster, d = new Drawing(), lightFromLeft = colours.lightAt > 0;
  d.ring(-0.5, 0.006, colours.water ? TONE.water : TONE.nearShade);
  if (backdrop === 'peaks') {
    range(d, seed, 12, 0.43, 0.5, TONE.farLit, TONE.farShade, lightFromLeft);
    range(d, seed + 5, 15, 0.28, 0.55, TONE.nearLit, TONE.nearShade, lightFromLeft);
  }
  if (backdrop === 'storm') {
    hills(d, seed, 0.3, TONE.farLit, 0);
    hills(d, seed + 1, 0.2, TONE.nearLit, 0.035);
    hills(d, seed + 2, 0.1, TONE.nearShade, 0.05);
  }
  if (backdrop === 'lake') {
    hills(d, seed, 0.07, TONE.farLit, 0);
    liftBridge(d, 0.36);
    glitter(d, (colours.sunAt * Math.PI) / 180);
  }
  if (backdrop === 'city') skyline(d, seed);
  if (backdrop === 'coast') {
    hills(d, seed, 0.05, TONE.farLit, 0);
    headland(d);
  }

  const shape = d.build();
  const tones = [colours.ridges[0][0], colours.ridges[0][1], (colours.ridges[1] ?? colours.ridges[0])[0], (colours.ridges[1] ?? colours.ridges[0])[1], colours.water ?? colours.haze, colours.sun, colours.inks.snow];
  const material = shade.material({
    own: { ...frame.uniforms, uTones: { value: tones.map((t) => rgb(t, new Vector3())) } },
    options: { depthTest: false, depthWrite: false, side: 2 },
    vertex: /* glsl */ `
      attribute vec2 aAt;
      attribute float aTone;
      uniform vec4 uView;
      uniform vec2 uHorizon, uTreeTop;
      flat varying int vTone;
      void main() {
        float a = uView.w + aAt.x - uView.x, c = cos(a);
        // Angles grow to the left, the screen grows to the right.
        // Everything settles a little lower while the sky shows a number, so nothing covers a digit.
        float high = aAt.y * mix(1.0, 0.75, uTreeTop.y);
        gl_Position = vec4(-sin(a) * uView.y + uView.z * c, (uHorizon.x + high * uHorizon.y) * c, 0.0, c);
        vTone = int(aTone + 0.5);
      }`,
    fragment: /* glsl */ `
      uniform vec3 uTones[7];
      flat varying int vTone;
      void main() { gl_FragColor = vec4(uTones[vTone], 1.0); }`,
  });
  const mesh = new Mesh(shape, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -8;
  return {
    mesh,
    dispose() {
      shape.dispose();
      material.dispose();
    },
  };
}

/** Duluth has a bridge whose whole road goes up between two towers. */
function liftBridge(d: Drawing, x: number) {
  const dark = TONE.nearShade, w = 0.2, h = 0.3, post = 0.009;
  for (const side of [x, x + w - post * 2]) {
    d.block(side, 0, post, h, dark).block(side + post * 1.6, 0, post, h, dark);
    for (let i = 0; i < 5; i++) d.quad([side, i * 0.06], [side + 0.003, i * 0.06], [side + post * 2.6, (i + 1) * 0.06], [side + post * 2.6 - 0.003, (i + 1) * 0.06], dark);
  }
  d.block(x - 0.004, h * 0.93, w + 0.012, 0.012, dark).block(x - 0.004, h * 0.8, w + 0.012, 0.01, dark);
  for (let i = 0; i < 8; i++) {
    const a = x + (i / 8) * w, b = x + ((i + 1) / 8) * w, up = i % 2 ? 1 : 0;
    d.quad([a, h * (0.8 + 0.13 * up)], [a + 0.004, h * (0.8 + 0.13 * up)], [b, h * (0.93 - 0.13 * up)], [b - 0.004, h * (0.93 - 0.13 * up)], dark);
  }
  d.block(x - 0.16, 0.075, w + 0.32, 0.014, dark);
}

/** The sun on water: flat strokes that get wider towards you. */
function glitter(d: Drawing, at: number) {
  const roll = dice(4);
  for (let i = 0; i < 11; i++) {
    const y = -0.012 - i * 0.016, w = 0.07 + i * 0.018;
    d.block(at - w / 2 + (roll() - 0.5) * 0.05, y, w * (0.5 + roll() * 0.6), 0.006, TONE.light);
  }
}

function skyline(d: Drawing, seed: number) {
  const roll = dice(seed);
  for (let x = -Math.PI; x < Math.PI; ) {
    const w = 0.03 + roll() * 0.05;
    d.block(x, 0, w * 1.04, 0.07 + roll() * 0.17, TONE.farLit);
    x += w;
  }
  const building = (x: number, w: number, h: number) => {
    d.block(x, 0, w * 0.62, h, TONE.nearShade).block(x + w * 0.62, 0, w * 0.38, h, TONE.nearLit);
    const rows = Math.floor(h / 0.026);
    for (let r = 1; r < rows; r++) for (let c = 0; c < 4; c++) if (roll() < 0.34) d.block(x + w * (0.07 + c * 0.135), r * 0.026, w * 0.07, 0.011, TONE.paper);
  };
  for (let x = -Math.PI; x < Math.PI; ) {
    const w = 0.045 + roll() * 0.06;
    if (roll() < 0.86) building(x, w, 0.07 + roll() ** 2 * 0.24);
    x += w * (1 + roll() * 0.22);
  }
  // Two tall ones with pointed tops.
  const point = (x: number, w: number, h: number, tip: number) => {
    building(x, w, h);
    d.triangle([x, h], [x + w * 0.62, h], [x + w * 0.5, h + tip], TONE.nearShade).triangle([x + w * 0.62, h], [x + w, h], [x + w * 0.5, h + tip], TONE.nearLit);
  };
  point(-0.2, 0.075, 0.4, 0.07);
  building(0.28, 0.085, 0.17);
  point(0.3, 0.045, 0.3, 0.17);
  building(-0.36, 0.06, 0.28);
}

function headland(d: Drawing) {
  const dark = TONE.nearShade;
  d.quad([0.02, 0], [1.9, 0], [1.9, 0.2], [0.24, 0.085], dark).triangle([0.02, 0], [0.24, 0.085], [0.1, 0.055], dark);
  // A lighthouse with its lamp on.
  const x = 0.27;
  d.quad([x - 0.024, 0.06], [x + 0.024, 0.06], [x + 0.016, 0.35], [x - 0.016, 0.35], TONE.paper).quad([x - 0.021, 0.16], [x + 0.021, 0.15], [x + 0.019, 0.23], [x - 0.019, 0.23], dark);
  d.block(x - 0.023, 0.35, 0.046, 0.014, dark).block(x - 0.012, 0.364, 0.024, 0.045, TONE.light).triangle([x - 0.02, 0.409], [x + 0.02, 0.409], [x, 0.46], dark);
}
