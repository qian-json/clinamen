import { AdditiveBlending, BackSide, BoxGeometry, FrontSide, Mesh, type PerspectiveCamera, Vector3 } from 'three';
import { END, type Shade } from '../shade';

const LONG = 34, WIDE = 8, TALL = 1.9;
/** The box starts this far behind the lamps. */
const BEHIND = 0.15;

/**
 * The headlights seen in the air itself. A box around both beams is walked through in a few steps,
 * adding up the light that haze and snow scatter towards the eye.
 */
export function makeBeams(shade: Shade, steps: number) {
  const g = new BoxGeometry(LONG, TALL, WIDE * 2).translate(LONG / 2 - BEHIND, TALL / 2, 0);
  const own = { uThick: { value: 0 } };
  const material = shade.material({
    own,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vPos;
      uniform vec4 uCar;
      uniform vec2 uCarDir;
      uniform vec3 uHead;
      void main() {
        float x = position.x + uHead.x;
        vec3 p = uCar.xyz + vec3(uCarDir.x * x - uCarDir.y * position.z, position.y, uCarDir.y * x + uCarDir.x * position.z);
        vPos = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      uniform float uThick;
      void main() {
        vec3 d = normalize(vPos - cameraPosition);
        // The ray and the box, both in the car's own directions.
        vec3 o = cameraPosition - uCar.xyz;
        vec3 ro = vec3(dot(o.xz, uCarDir), o.y, dot(o.xz, vec2(-uCarDir.y, uCarDir.x)));
        vec3 rd = vec3(dot(d.xz, uCarDir), d.y, dot(d.xz, vec2(-uCarDir.y, uCarDir.x)));
        vec3 inv = 1.0 / (rd + vec3(equal(rd, vec3(0.0))) * 1e-5);
        vec3 a = (vec3(uHead.x - ${BEHIND}, 0.0, -${WIDE.toFixed(1)}) - ro) * inv, b = (vec3(uHead.x + ${(LONG - BEHIND).toFixed(2)}, ${TALL.toFixed(1)}, ${WIDE.toFixed(1)}) - ro) * inv;
        vec3 lo = min(a, b), hi = max(a, b);
        float near = max(0.2, max(lo.x, max(lo.y, lo.z))), far = min(hi.x, min(hi.y, hi.z));
        if (far <= near) discard;
        float sum = 0.0;
        for (int k = 0; k < 2; k++) {
          // Steps packed around the point where this ray passes closest to the lamp, where the light changes fastest.
          vec3 lamp = uCar.xyz + lampOffset(k == 0 ? uHead.z : -uHead.z);
          float mid = dot(lamp - cameraPosition, d), gap = max(length(cameraPosition + d * mid - lamp), 0.12);
          float from = atan((near - mid) / gap), to = atan((far - mid) / gap);
          for (int i = 0; i < ${steps}; i++) {
            float x = gap * tan(mix(from, to, (float(i) + 0.5) / ${steps.toFixed(1)}));
            sum += beam(cameraPosition + d * (mid + x) - lamp) * (gap * gap + x * x) * (to - from) / (gap * ${steps.toFixed(1)});
          }
        }
        sum *= uLamps.x;
        vec3 c = WARM * sum * uThick * mix(1.0, 1.5, pow(max(dot(d, -vec3(uCarDir.x, 0.0, uCarDir.y)), 0.0), 3.0));
        // Never thick enough to hide what is behind it.
        c /= 1.0 + 2.2 * c.r;
        c *= 1.0 - hazeAmount(cameraPosition + d * near);
        gl_FragColor = vec4(c, 1.0);
        ${END}
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;
  const eye = new Vector3();
  return {
    mesh,
    set(thick: number, camera: PerspectiveCamera) {
      const { uLamps, uCar, uCarDir, uHead } = shade.uniforms;
      mesh.visible = thick * uLamps.value.x > 0.0005 && uCar.value.w > 0;
      if (!mesh.visible) return;
      own.uThick.value = thick;
      eye.copy(camera.position).sub(uCar.value as unknown as Vector3);
      const x = eye.x * uCarDir.value.x + eye.z * uCarDir.value.y, z = -eye.x * uCarDir.value.y + eye.z * uCarDir.value.x;
      const from = uHead.value.x;
      const inside = x > from - 0.65 && x < from + LONG + 0.5 && Math.abs(z) < WIDE + 0.5 && eye.y < TALL + 0.5;
      // From inside the box its near faces are behind you, so draw the far ones.
      material.side = inside ? BackSide : FrontSide;
      material.depthTest = !inside;
    },
  };
}
