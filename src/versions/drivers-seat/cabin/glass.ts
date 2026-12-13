import { Group, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, Shape, Vector2, Vector4, type IUniform, type Texture } from 'three';
import { inCar, type Layout } from './layout';
import { plate, soft } from './shapes';
import { NEARER } from './stuff';

/**
 * The windshield: flakes that land, melt and get wiped, frost where the blades don't reach, and the blades.
 * Everything is worked out from one clock, so when time runs backwards the blades unwipe the glass.
 */
export interface Glass {
  object: Group;
  /** `clock` in seconds. `light` is how much the snow outside lights the glass, 0 to 1. `snow` is how much is landing. */
  set(clock: number, light: number, snow: number): void;
}

/** One sweep up and back, and the time between sweeps, in seconds. */
const SWEEP = 1.25;
export const EVERY = 2.9;
/** True while the blades are on their way over the glass. */
export const sweeping = (clock: number): boolean => ((clock % EVERY) + EVERY) % EVERY < SWEEP;
const LOW = 0.05;

/** A long strip from `from` to `to` along x that gets thinner towards the far end. */
function taper(from: number, to: number, near: number, far: number): Shape {
  const s = new Shape();
  s.moveTo(from, -near).lineTo(to, -far).lineTo(to, far).lineTo(from, near);
  return s;
}

/** `noise` is the world's own noise picture. */
export function makeGlass(layout: Layout, noise: IUniform<Texture>): Glass {
  const { width, height, dashTop, kind } = layout;
  const object = new Group();
  const base = dashTop + 34;
  // Two blades, each turning around a point at the foot of the glass. Pixels, with the angle they sweep to.
  const blades = kind === 'wide'
    ? [{ x: width / 2 - height * 0.62, y: base, long: height * 0.7, high: 1.62 }, { x: width / 2 + height * 0.12, y: base, long: height * 0.66, high: 2.0 }]
    : [{ x: width * 0.02, y: base, long: dashTop * 0.8, high: 1.45 }, { x: width * 0.56, y: base, long: dashTop * 0.72, high: 1.85 }];

  const uniforms = {
    uNoise: noise,
    uClock: { value: 0 }, uLight: { value: 0 }, uSnow: { value: 1 }, uSize: { value: new Vector2(width, height) },
    uBlade: { value: blades.map((b) => new Vector4(b.x, b.y, b.long, b.high)) }, uCell: { value: Math.max(15, height / 46) }, uTop: { value: dashTop },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      uniform vec2 uSize;
      void main() {
        // The pane is a fifth bigger than the picture on every side, for when you look around.
        vAt = (vec2(uv.x, 1.0 - uv.y) * 1.4 - 0.2) * uSize;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        ${NEARER}
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      uniform vec2 uSize;
      uniform vec4 uBlade[2];
      uniform float uClock, uLight, uSnow, uCell, uTop;
      uniform sampler2D uNoise;
      const float SWEEP = ${SWEEP.toFixed(2)}, EVERY = ${EVERY.toFixed(2)}, LOW = ${LOW.toFixed(2)};

      vec4 hash(vec2 p) {
        vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
        q += dot(q, q.wzxy + 33.33);
        return fract((q.xxyz + q.yzzw) * q.zywx);
      }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i).x, hash(i + vec2(1, 0)).x, f.x), mix(hash(i + vec2(0, 1)).x, hash(i + vec2(1, 1)).x, f.x), f.y);
      }

      /** Seconds since a blade last passed here, or a long time where none reaches. */
      float sinceWiped(vec2 p) {
        float since = 1e3;
        for (int i = 0; i < 2; i++) {
          vec4 b = uBlade[i];
          vec2 d = vec2(p.x - b.x, b.y - p.y);
          float r = length(d), a = atan(d.y, d.x);
          if (r > b.z || r < b.z * 0.16 || a < LOW || a > b.w) continue;
          float up = acos(1.0 - 2.0 * (a - LOW) / (b.w - LOW)) / 3.14159 * SWEEP * 0.5, down = SWEEP - up;
          float now = mod(uClock, EVERY);
          float s = now >= down ? now - down : now >= up ? now - up : now + EVERY - down;
          since = min(since, s);
        }
        return since;
      }

      void main() {
        vec2 p = vAt;
        float since = sinceWiped(p), a = 0.0, white = 0.0;

        // Flakes that landed since the last wipe. Each cell catches one every few seconds.
        for (int layer = 0; layer < 2; layer++) {
          float size = uCell * (layer == 0 ? 1.0 : 2.1);
          vec2 q = p / size + float(layer) * 17.3, cell = floor(q);
          vec4 h = hash(cell);
          float every = mix(4.0, 11.0, h.x) / max(uSnow, 0.05), age = mod(uClock + h.y * 60.0, every);
          if (age > since || h.z > 0.46) continue;
          vec2 at = fract(q) - 0.5 - (h.zw - vec2(0.23, 0.5)) * vec2(1.1, 0.55);
          float melt = smoothstep(0.1, 1.6, age), grow = smoothstep(0.0, 0.05, age);
          float ragged = 0.75 + 0.5 * noise(p * 0.45 + h.xy * 90.0);
          float big = mix(0.26, 0.12, melt) * (0.55 + 0.6 * h.w);
          float r = length(at) / (big * mix(ragged, 1.0, melt));
          float flake = smoothstep(1.0, 0.25, r) * (1.0 - melt) * 0.55;
          // Melted, it is a lens: dark on top, bright at the foot.
          float drop = smoothstep(1.0, 0.8, r) * melt;
          white += (flake + drop * (0.05 + 0.5 * smoothstep(0.1, 0.8, at.y / big))) * grow;
          a += (flake * 0.5 + drop * 0.22) * grow;
        }

        // A wet film right behind the blade.
        if (since < 0.5) {
          float film = exp(-since * 9.0) * (0.4 + 0.6 * noise(vec2(length(p - uBlade[0].xy) * 0.35, 3.0)));
          white += film * 0.05;
        }

        // Frost and slush the blades never touch, thick in the corners and along the foot.
        float edge = 1e3;
        for (int i = 0; i < 2; i++) {
          vec4 b = uBlade[i];
          vec2 d = vec2(p.x - b.x, b.y - p.y);
          float r = length(d), over = atan(d.y, d.x) - b.w;
          // How far outside this blade's fan the spot is: past its tip, or past the end of its sweep.
          edge = min(edge, length(max(vec2(r - b.z, sin(clamp(over, 0.0, 1.57)) * r), 0.0)));
        }
        if (edge > 0.0) {
          float scale = uSize.y / 900.0;
          vec2 q = p / scale;
          float crumbs = texture2D(uNoise, q * 0.0017).r * 0.45 + texture2D(uNoise, q.yx * 0.0061 + 0.4).r * 0.35 + texture2D(uNoise, q * 0.021).b * 0.2;
          float ridge = smoothstep(0.0, 4.0, edge / scale) * exp(-edge / (16.0 * scale)) * 0.5;
          float corner = smoothstep(0.55, 1.15, length((p - vec2(uSize.x * 0.5, uTop * 0.6)) / vec2(uSize.x * 0.6, uTop)));
          float frost = smoothstep(0.6, 1.05, ridge + corner * 0.4 + crumbs * 0.85);
          white += frost * 0.42 * (0.35 + 0.9 * crumbs);
          a += frost * 0.6;
        }

        // The tinted strip along the top.
        float tint = smoothstep(uTop * 0.2, 0.0, p.y) * 0.5;
        if (p.y > uTop + 60.0) discard;
        vec3 lit = mix(vec3(0.052, 0.078, 0.125), vec3(1.0, 0.86, 0.66) * 0.9, uLight);
        a = clamp(a, 0.0, 0.92);
        gl_FragColor = vec4(white * lit * 1.9, 1.0 - (1.0 - a) * (1.0 - tint));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // What's written is light, so it adds to the picture while the alpha holds some of it back.
  material.premultipliedAlpha = true;

  const depth = 1.12, perPixel = depth / layout.focal;
  const pane = new Mesh(new PlaneGeometry(width * perPixel * 1.4, height * perPixel * 1.4), material);
  pane.position.set(...inCar(layout, width / 2, height / 2, depth));
  pane.renderOrder = 60;
  pane.frustumCulled = false;
  object.add(pane);

  const rubber = new MeshStandardMaterial({ color: '#0b0c0e', roughness: 0.6, envMapIntensity: 0.8 });
  const metal = new MeshStandardMaterial({ color: '#23272c', roughness: 0.42, metalness: 0.6, envMapIntensity: 1.1 });
  const arms = blades.map((b) => {
    const arm = new Group(), long = b.long * perPixel;
    arm.position.set(...inCar(layout, b.x, b.y, depth - 0.01));
    const blade = new Mesh(soft(taper(long * 0.17, long, 0.0032, 0.0016), 0.005), rubber);
    const stick = new Mesh(soft(taper(0, long * 0.6, 0.0058, 0.0028), 0.005).translate(0, 0.0026, 0.003), metal);
    const clip = new Mesh(plate(0.04, 0.0095, 0.003, 0.006).translate(long * 0.585, 0.001, 0.003), rubber);
    arm.add(blade, stick, clip);
    object.add(arm);
    return arm;
  });

  return {
    object,
    set(clock, light, snow) {
      uniforms.uClock.value = clock;
      uniforms.uLight.value = light;
      uniforms.uSnow.value = snow;
      const now = ((clock % EVERY) + EVERY) % EVERY;
      const up = now < SWEEP ? (1 - Math.cos((now / SWEEP) * 2 * Math.PI)) / 2 : 0;
      arms.forEach((arm, i) => { arm.rotation.z = LOW + up * (blades[i].high - LOW); });
    },
  };
}
