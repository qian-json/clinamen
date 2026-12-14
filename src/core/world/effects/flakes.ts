import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, Vector3 } from 'three';
import { random } from '../random';
import { END, type Shade } from '../shade';

/**
 * Falling snow, or on a still clear evening a few ice crystals that hang and flash. Every flake's place is worked out on the GPU from the clock alone, so it can hang
 * still, fall, or rise back up when time is dragged backwards.
 */
export interface Flakes {
  mesh: Mesh;
  /** `amount` and `glitter` 0 to 1. `eye` is how fast the camera moves, for streaks. `shutter` 0 when time stands still. */
  set(amount: number, glitter: number, wind: Vector3, eye: Vector3, shutter: number): void;
}

export function makeFlakes(shade: Shade, most: number): Flakes {
  const g = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(2, 2);
  g.setIndex(quad.index);
  g.setAttribute('position', quad.getAttribute('position'));
  const seeds = new Float32Array(most * 4);
  const rnd = random(77);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rnd();
  g.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));

  const own = {
    uWind: { value: new Vector3() }, uEye: { value: new Vector3() }, uShutter: { value: 0 }, uHeavy: { value: 0 }, uFlash: { value: 0 },
  };
  const mesh = new Mesh(g, shade.material({
    own,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float uTime, uShutter, uHeavy, uFlash;
      uniform vec3 uBlown, uWind, uEye;
      uniform vec2 uScreen;
      varying vec2 vAt;
      varying vec3 vPos;
      varying float vAlpha, vSoft;
      void main() {
        // Two thirds fall close by, the rest fill the distance.
        bool far = seed.w > 0.66;
        vec3 box = far ? vec3(96.0, 34.0, 96.0) : vec3(30.0, 15.0, 30.0);
        float pace = 0.75 + 0.5 * fract(seed.w * 17.0);
        vec3 paces = vec3(1.0, pace, 1.0), speed = uWind * paces;
        vec3 forward = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
        vec3 mid = cameraPosition + forward * box * vec3(0.38, 0.2, 0.38);
        vec3 p = seed.xyz * box + uBlown * paces;
        float turn = uTime * (0.6 + seed.x) + seed.y * 40.0;
        p += vec3(sin(turn), 0.25 * sin(turn * 1.7), cos(turn * 0.8)) * (0.12 + 0.16 * seed.z);
        p = mid + mod(p - mid + box * 0.5, box) - box * 0.5;
        vec3 q = abs(p - mid) / (box * 0.5);
        float edge = 1.0 - smoothstep(0.75, 1.0, max(q.x, max(q.y, q.z)));

        vec4 a = projectionMatrix * viewMatrix * vec4(p, 1.0);
        vec4 b = projectionMatrix * viewMatrix * vec4(p - (speed - uEye) * uShutter, 1.0);
        float size = (far ? 0.026 : 0.008 + 0.011 * seed.y * seed.y) * (1.0 + 0.85 * uHeavy);
        float px = size * projectionMatrix[1][1] * uScreen.y * 0.5 / max(a.w, 0.05);
        float drawn = max(px, 0.9);
        // Flakes close to the lens go soft and wide, like a real lens would show them.
        float blur = smoothstep(2.4, 0.5, a.w);
        drawn *= 1.0 + blur;
        vSoft = blur;
        vAlpha = edge * min(1.0, px * px / 0.8) * mix(0.95, 0.16, blur) * smoothstep(0.25, 0.6, a.w);

        vec2 half_ = uScreen * 0.5;
        vec2 streak = b.w > 0.05 ? (a.xy / a.w - b.xy / b.w) * half_ : vec2(0.0);
        float long_ = min(length(streak), 46.0);
        vec2 dir = long_ > 0.01 ? normalize(streak) : vec2(1.0, 0.0);
        vAlpha *= mix(1.0, drawn * 2.0 / (drawn * 2.0 + long_), 0.75);
        vec2 offset = dir * position.x * (drawn + long_ * 0.5) + vec2(-dir.y, dir.x) * position.y * drawn;
        a.xy += offset / half_ * a.w;
        // A crystal is only seen when one of its faces sends light your way.
        vAlpha *= mix(1.0, 2.2 * pow(abs(sin(uTime * (0.7 + seed.y) + seed.x * 60.0 + dot(p - cameraPosition, vec3(1.7)))), 24.0), uFlash);
        if (vAlpha < 0.004) a = vec4(2.0, 2.0, 2.0, 1.0);
        vAt = position.xy;
        vPos = p;
        gl_Position = a;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying vec3 vPos;
      varying float vAlpha, vSoft;
      void main() {
        float r = dot(vAt, vAt);
        float a = mix(exp(-r * 2.6) * (1.0 - r), smoothstep(1.0, 0.55, r), vSoft) * vAlpha;
        if (a < 0.004 || r > 1.0) discard;
        vec3 up = vec3(0.0, 1.0, 0.0);
        vec3 c = vec3(0.95) * (skyLight(up) * 1.55 + uKey * 0.4 + WARM * headlights(vPos) * 2.4 + carLights(vPos, up) * 0.8);
        gl_FragColor = finish(throughHaze(c, vPos), min(a, 1.0));
        ${END}
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 40;
  return {
    mesh,
    set(amount, glitter, wind, eye, shutter) {
      g.instanceCount = Math.round(most * Math.min(1, Math.max(amount, glitter * 0.3)));
      mesh.visible = g.instanceCount > 0;
      own.uWind.value.copy(wind);
      own.uEye.value.copy(eye);
      own.uShutter.value = shutter;
      own.uHeavy.value = amount;
      own.uFlash.value = Math.max(0, glitter - amount * 4);
    },
  };
}
