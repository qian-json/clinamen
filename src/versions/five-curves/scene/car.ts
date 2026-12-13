import { CustomBlending, DataTexture, DstColorFactor, EqualStencilFunc, Group, IncrementStencilOp, Matrix4, Mesh, Texture, Vector2, Vector3, Vector4, type IUniform, type Material, type MeshStandardMaterial, type Object3D, type ShaderMaterial, ZeroFactor } from 'three';
import { createCar, type Pose } from '../../../core/car';
import { inkIndex, type Ink } from './inks';
import type { Painted } from './road';
import type { Shade } from './shade';

/** The car, printed: the shared model with its paint, glass and chrome swapped for flat inks. */
export function makeCar(shade: Shade, changed: () => void) {
  const blank = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blank.needsUpdate = true;
  const made: ShaderMaterial[] = [];

  const flat = (lit: Ink, dim: Ink, map: Texture | null = null, glow = 0) => {
    const material = shade.material({
      own: { uMap: { value: map ?? blank }, uMapped: { value: map ? 1 : 0 }, uGlow: { value: glow }, uBrake: brake },
      options: { side: 2 },
      vertex: /* glsl */ `
        varying vec3 vAt, vFace;
        varying vec2 vUv;
        void main() {
          vec4 at = modelMatrix * vec4(position, 1.0);
          vAt = at.xyz; vFace = mat3(modelMatrix) * normal; vUv = uv;
          gl_Position = projectionMatrix * viewMatrix * at;
        }`,
      fragment: /* glsl */ `
        varying vec3 vAt, vFace;
        varying vec2 vUv;
        uniform sampler2D uMap;
        uniform float uMapped, uGlow, uBrake;
        void main() {
          vec3 n = normalize(vFace);
          float sun = edge(0.12, dot(n, uSun));
          vec3 c = printed(${inkIndex(lit)}, ${inkIndex(dim)}, sun, vAt);
          if (uMapped > 0.5) {
            // Wheels, trim and plates: dark or pale, nothing between.
            float light = dot(texture2D(uMap, vUv).rgb, vec3(0.33));
            vec3 pale = printed(${inkIndex('pale')}, ${inkIndex('snowShade')}, sun, vAt);
            c = mix(printed(${inkIndex('dark')}, ${inkIndex('dark')}, 1.0, vAt), pale, step(0.2, light));
          }
          if (uGlow > 0.5) {
            // Lamps: one hard colour, off or on. Red is behind the middle of the car.
            float red = step(texture2D(uMap, vUv).g * 2.0, texture2D(uMap, vUv).r);
            vec3 off = mix(vec3(0.97, 0.96, 0.9), vec3(0.55, 0.05, 0.08), red);
            c = mix(off, mix(vec3(1.0, 0.97, 0.8), vec3(1.0, 0.16, 0.1), red), max(uLamps, red * uBrake));
          }
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    made.push(material);
    return material;
  };

  const brake = { value: 0 };
  const car = createCar({ contactShadow: false, detail: 'auto', changed: () => dress() });
  const paint = flat('paint', 'paintShade'), glass = flat('dark', 'dark');
  let solid: ShaderMaterial | null = null, lamps: ShaderMaterial | null = null;
  const printedOver = new Set<Material>([paint, glass]);

  // The shade on the road is the same car pressed flat along the light, printed once however often it overlaps.
  const shadow = new Group(), press = new Matrix4();
  shadow.matrixAutoUpdate = false;
  const under: Record<string, IUniform> = {
    /** Where the car stands and which way the road runs there, on the ground, and how far along the road and out of the lane that is. */
    uStand: { value: new Vector4(0, 0, 1, 0) }, uAlong: { value: 0 }, uAcross: { value: 0 },
    uMarks: { value: [new Vector4(), new Vector4()] }, uMiss: { value: new Vector2() }, uGrip: { value: 0 },
  };
  const shadowInk = shade.material({
    options: {
      // Multiplies what's under it, so shade on snow is the poster's shade ink and shade on the road is darker road.
      transparent: true, blending: CustomBlending, blendSrc: DstColorFactor, blendDst: ZeroFactor, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      stencilWrite: true, stencilRef: 0, stencilFunc: EqualStencilFunc, stencilZPass: IncrementStencilOp,
    },
    own: under,
    vertex: 'varying vec3 vAt; void main() { vec4 at = modelMatrix * vec4(position, 1.0); vAt = at.xyz; gl_Position = projectionMatrix * viewMatrix * at; }',
    // Paint on the road keeps its own colour in the shade, only darker. Times the poster's blue, yellow would turn green.
    fragment: /* glsl */ `
      varying vec3 vAt;
      uniform vec4 uStand, uMarks[2];
      uniform vec2 uMiss;
      uniform float uAlong, uAcross, uGrip;
      void main() {
        vec2 off = vAt.xz - uStand.xy;
        float s = uAlong + dot(off, uStand.zw), n = uAcross + dot(off, vec2(uStand.w, -uStand.z)), low = min(uMarks[0].x, uMiss.x), high = max(uMarks[0].y, uMiss.x);
        bool paint = (abs(abs(n) - 1.8) < 0.11 && (uGrip < 0.2 || uGrip > 0.6)) || uMiss.y > 0.0 && s > low && s < high;
        for (int k = 0; k < 2; k++) if (uMarks[k].z > 0.0 && s > uMarks[k].x - 0.9 && s < uMarks[k].y) paint = true;
        gl_FragColor = vec4(paint ? vec3(0.66) : uInk[${inkIndex('snowShade')}], 1.0);
      }`,
  });
  const copies: { from: Object3D; to: Mesh }[] = [];

  /** The model brings its own materials, and swaps shapes when the finer one arrives. */
  function dress() {
    car.object.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      const was = o.material as MeshStandardMaterial;
      if (printedOver.has(was)) return;
      if ('clearcoat' in was && (was as unknown as { clearcoat: number }).clearcoat > 0) o.material = paint;
      else if (was.emissiveMap) {
        if (!lamps) printedOver.add((lamps = flat('pale', 'pale', was.map, 1)));
        o.material = lamps;
      } else if (was.transparent && !was.map) o.material = glass;
      else if (was.map && !was.transparent && was.type === 'MeshStandardMaterial') {
        if (!solid) printedOver.add((solid = flat('dark', 'dark', was.map)));
        o.material = solid;
      } else o.visible = false;
    });
    if (!copies.length) {
      car.object.traverse((o) => {
        if (!(o instanceof Mesh) || (o.material !== paint && o.material !== solid && o.material !== glass)) return;
        const copy = new Mesh(o.geometry, shadowInk);
        copy.matrixAutoUpdate = false;
        copy.frustumCulled = false;
        copy.renderOrder = 2;
        shadow.add(copy);
        copies.push({ from: o, to: copy });
      });
    }
    changed();
  }

  const sun = shade.uniforms.uSun.value as Vector3;
  return {
    object: car.object,
    shadow,
    ready: car.ready,
    wheels: car.wheels,
    pose(p: Pose, lit: { brake: number }) {
      car.setPose(p);
      brake.value = lit.brake > 0.01 ? 1 : 0;
      car.object.updateMatrixWorld(true);
      const ground = (p.height ?? 0) + 0.02;
      press.set(1, -sun.x / sun.y, 0, (sun.x / sun.y) * ground, 0, 0, 0, ground, 0, -sun.z / sun.y, 1, (sun.z / sun.y) * ground, 0, 0, 0, 1);
      for (const { from, to } of copies) to.matrix.multiplyMatrices(press, from.matrixWorld);
    },
    /** Tells the shade where on the road it lies. `psi` is the road's own direction there. */
    stand(at: { x: number; y: number; s: number; n: number }, psi: number) {
      under.uStand.value.set(at.x, -at.y, Math.cos(psi), -Math.sin(psi));
      under.uAlong.value = at.s;
      under.uAcross.value = at.n;
    },
    /** The paint on the road it now drives on. */
    over(painted: Painted) { Object.assign(shadowInk.uniforms, painted); },
    dispose() {
      car.dispose();
      for (const m of [...made, shadowInk]) m.dispose();
      blank.dispose();
    },
  };
}
export type PrintedCar = ReturnType<typeof makeCar>;
