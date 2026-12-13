import { AdditiveBlending, Group, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial } from 'three';
import type { CarState } from '../../../core/sim';

/** A see-through car a little way ahead of you, doing one thing that works. Its brake lights say when. */
export interface Ghost {
  object: Group;
  pose(state: CarState): void;
  show(amount: number): void;
}

/** The car model only loads when someone asks for the ghost. */
export async function makeGhost(): Promise<Ghost> {
  const { createCar } = await import('../../../core/car');
  const car = createCar({ contactShadow: false, detail: 'low' });
  await car.ready;
  const uniforms = { uShown: { value: 0 }, uBrake: { value: 0 } };
  const skin = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormal, vSee, vBody;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vNormal = mat3(modelMatrix) * normal;
        vSee = cameraPosition - p.xyz;
        vBody = position;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uShown, uBrake;
      varying vec3 vNormal, vSee, vBody;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vSee))), 2.2);
        gl_FragColor = vec4(vec3(0.62, 0.82, 1.0) * (0.05 + 0.75 * rim) * uShown, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const lampSkin = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uShown, uBrake;
      varying vec2 vUv;
      void main() {
        float r = dot(vUv, vUv), core = smoothstep(0.1, 0.02, r), halo = exp(-r * 5.0) * smoothstep(1.0, 0.5, r);
        gl_FragColor = vec4((vec3(1.0, 0.1, 0.05) * (halo * (0.16 + 0.9 * uBrake) + core * (0.35 + uBrake)) + core * uBrake * 0.4) * uShown, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  // Drawn twice: once only for how near each part is, then the glow on whatever is nearest. Otherwise every
  // seat and wheel behind the skin would add its light and the car would turn solid white.
  const depth = new MeshBasicMaterial({ colorWrite: false, transparent: true });
  const object = new Group(), parts: Mesh[] = [];
  object.add(car.object);
  car.object.traverse((o) => { if (o instanceof Mesh) parts.push(o); });
  for (const part of parts) {
    part.material = depth;
    part.renderOrder = 35;
    const glow = new Mesh(part.geometry, skin);
    glow.renderOrder = 36;
    part.add(glow);
  }
  for (const side of [-1, 1]) {
    const lamp = new Mesh(new PlaneGeometry(1.3, 1.3).rotateY(-Math.PI / 2), lampSkin);
    lamp.position.set(-2.42, 0.78, side * 0.68);
    lamp.renderOrder = 37;
    car.object.add(lamp);
  }
  return {
    object,
    pose(state) {
      car.setPose(state);
      uniforms.uBrake.value = Math.min(1, state.brake * 14);
    },
    show(amount) {
      uniforms.uShown.value = amount;
      object.visible = amount > 0.01;
    },
  };
}
