import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector3, type IUniform } from 'three';
import { END, LIGHTING } from '../../../core/world/shade';

/**
 * The snow your own headlights catch. It hangs in the world and you drive into it, so it streams at the glass
 * when you move, stands still when time does, and flows away from you when time runs back.
 */
export interface Oncoming {
  mesh: Mesh;
  /** Where your head is now. */
  update(eye: Vector3, dt: number): void;
}

/** How long each flake smears, in seconds, about what an eye does at night. */
const SMEAR = 1 / 22;

export function makeOncoming(world: Record<string, IUniform>, many: number): Oncoming {
  const quad = new PlaneGeometry(2, 2), geometry = new InstancedBufferGeometry(), seeds = new Float32Array(many * 4);
  let seed = 5;
  for (let i = 0; i < seeds.length; i++) seeds[i] = (seed = (seed * 16807) % 2147483647) / 2147483647;
  geometry.setIndex(quad.index);
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = many;

  const moved = { value: new Vector3() };
  const mesh = new Mesh(geometry, new ShaderMaterial({
    uniforms: { ...world, uMoved: moved },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      ${LIGHTING}
      attribute vec4 seed;
      uniform vec3 uMoved, uBlown;
      uniform vec2 uScreen;
      varying vec2 vAt;
      varying vec3 vLight;
      varying float vAlpha;
      const vec3 BOX = vec3(42.0, 7.0, 42.0);

      /** The air goes up over the hood and the glass, and takes the flakes along. */
      vec3 overCar(vec3 from) {
        float ahead = dot(from.xz, uCarDir), aside = dot(from.xz, vec2(-uCarDir.y, uCarDir.x));
        from.y += 1.5 * smoothstep(7.5, 1.6, ahead) * exp(-aside * aside * 0.16);
        return cameraPosition + from;
      }
      void main() {
        vec3 middle = cameraPosition + vec3(uCarDir.x * 17.0, 1.6, uCarDir.y * 17.0);
        vec3 p = seed.xyz * BOX + uBlown * vec3(1.0, 0.75 + 0.5 * seed.w, 1.0);
        float turn = uTime * (0.7 + seed.x) + seed.y * 40.0;
        p += vec3(sin(turn), 0.3 * sin(turn * 1.7), cos(turn * 0.8)) * 0.16;
        p = middle + mod(p - middle + BOX * 0.5, BOX) - BOX * 0.5;
        vec3 edge = abs(p - middle) / (BOX * 0.5), from = p - cameraPosition;
        float ahead = dot(from.xz, uCarDir);

        vec4 a = projectionMatrix * viewMatrix * vec4(overCar(from), 1.0), b = projectionMatrix * viewMatrix * vec4(overCar(from + uMoved), 1.0);
        float px = (0.011 + 0.017 * seed.w * seed.w) * projectionMatrix[1][1] * uScreen.y * 0.5 / max(a.w, 0.1), drawn = clamp(px, 0.8, uScreen.y * 0.004);
        vec2 half_ = uScreen * 0.5, streak = b.w > 0.2 ? (a.xy / a.w - b.xy / b.w) * half_ : vec2(0.0);
        float long_ = min(length(streak), uScreen.y * 0.11);
        vec2 dir = long_ > 0.01 ? normalize(streak) : vec2(1.0, 0.0);

        // The beams sit low. What reaches the flakes above them has bounced off the road, so it is taken from lower down.
        vec3 lit = vec3(p.x, uCar.y + max(p.y - uCar.y, 0.0) * 0.2, p.z);
        vLight = WARM * headlights(lit) * 4.2 + skyLight(vec3(0.0, 1.0, 0.0));
        vAlpha = (1.0 - smoothstep(0.7, 1.0, max(edge.x, max(edge.y, edge.z)))) * smoothstep(1.7, 3.4, ahead) * min(1.0, px * px / 0.64);
        vAlpha *= mix(1.0, drawn * 2.0 / (drawn * 2.0 + long_), 0.4) * smoothstep(0.1, 0.9, vLight.r) * (1.0 - hazeAmount(p));
        a.xy += (dir * position.x * (drawn + long_ * 0.5) + vec2(-dir.y, dir.x) * position.y * drawn) / half_ * a.w;
        gl_Position = vAlpha < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : a;
        vAt = position.xy;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      varying vec3 vLight;
      varying float vAlpha;
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        float r = dot(vAt, vAt);
        if (r > 1.0) discard;
        gl_FragColor = vec4(vLight, exp(-r * 2.2) * (1.0 - r) * vAlpha);
        ${END}
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 41;

  const was = new Vector3(), step = new Vector3(), way = new Vector3();
  let time = 1 / 60;
  return {
    mesh,
    update(eye, dt) {
      step.subVectors(eye, was);
      was.copy(eye);
      // A jump to another place isn't a movement. The rest is averaged, so one uneven picture doesn't make the snow flicker.
      if (dt <= 0 || step.length() > 4) return;
      way.lerp(step, 0.25);
      time += (dt - time) * 0.25;
      moved.value.copy(way).multiplyScalar(SMEAR / time);
    },
  };
}
