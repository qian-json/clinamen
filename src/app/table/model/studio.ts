/** The photographer's studio: one big soft light, a fill, something for the paint to reflect, and the shade under the tray. */
import {
  BackSide, BoxGeometry, FrontSide, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, PCFShadowMap, PMREMGenerator, PlaneGeometry, Scene,
  ShaderMaterial, Vector2, Vector3, type WebGLRenderer,
} from 'three';

/** Low and from behind, so everything small throws a long soft shadow toward you. */
export const SUN = new Vector3(-0.6, 0.55, -0.42).normalize();

/** What shade does to the paper: darker, and more of its own colour. */
const SHADED = new Color(0.06, 0.13, 0.2);

export interface Studio {
  scene: Scene;
  /** Tell the shade how big the tray is, and how far below the road the table is. */
  fit(width: number, depth: number, middle: number, table: number): void;
  /** Keep the lamp's shadows on everything between these corners. */
  light(corners: readonly [number, number, number][]): void;
  /** The paper's own colour. Gives back the colour of shade on it. */
  setPaper(colour: Color): Color;
}

export function makeStudio(renderer: WebGLRenderer): Studio {
  const scene = new Scene();
  scene.environment = softboxes(renderer);
  scene.environmentIntensity = 0.5;

  const fill = new HemisphereLight(0xd6e8f7, 0xd3dfe8, 0.62);
  const sun = new DirectionalLight(0xfff0dc, 1.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 2.6;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  scene.add(fill, sun, sun.target);

  const shade = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), tableShade());
  shade.renderOrder = -10;
  scene.add(shade);

  const { uColour, uHalf, uSize } = (shade.material as ShaderMaterial).uniforms;
  return {
    scene,
    setPaper: (colour) => uColour.value.copy(colour).multiply(SHADED),
    fit(width, depth, middle, table) {
      uHalf.value.set(width / 2, depth / 2);
      shade.scale.set(width + 150, 1, depth + 150);
      uSize.value.set(width + 150, depth + 150);
      shade.position.set(0, table, middle);
    },
    light(corners) {
      const [across, up, spot] = [new Vector3(), new Vector3(), new Vector3()];
      across.crossVectors(new Vector3(0, 1, 0), SUN).normalize();
      up.crossVectors(SUN, across);
      const [x, y, z] = [across, up, SUN].map((axis) => {
        const along = corners.map(([a, b, high]) => axis.dot(spot.set(a, high, -b)));
        return [Math.min(...along) - 3, Math.max(...along) + 3];
      });
      const middle = [x, y, z].map(([a, b]) => (a + b) / 2);
      sun.target.position.set(0, 0, 0).addScaledVector(across, middle[0]).addScaledVector(up, middle[1]).addScaledVector(SUN, middle[2]);
      const deep = (z[1] - z[0]) / 2 + 20;
      sun.position.copy(sun.target.position).addScaledVector(SUN, deep + 10);
      const [wide, high] = [(x[1] - x[0]) / 2, (y[1] - y[0]) / 2];
      Object.assign(sun.shadow.camera, { left: -wide, right: wide, top: high, bottom: -high, near: 1, far: deep * 2 + 10 });
      sun.shadow.camera.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true;
    },
  };
}

/** Shade of a rounded box on a table, worked out instead of measured: one tight edge and one wide and soft. */
function tableShade(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uHalf: { value: new Vector2() }, uSize: { value: new Vector2() }, uColour: { value: new Color('#123a55') } },
    vertexShader: /* glsl */ `uniform vec2 uSize; varying vec2 vAt;
      void main() { vAt = position.xz * uSize; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec2 uHalf; uniform vec3 uColour; varying vec2 vAt;
      float box(vec2 p, vec2 half_, float blur) {
        vec2 d = abs(p) - half_;
        float out_ = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
        float k = clamp(0.5 - out_ / blur, 0.0, 1.0);
        return k * k * (3.0 - 2.0 * k);
      }
      void main() {
        float a = 0.42 * box(vAt - vec2(1.2, 1.0), uHalf, 4.0);
        a = max(a, 0.40 * box(vAt - vec2(6.0, 5.0), uHalf - 2.0, 18.0));
        a = 1.0 - (1.0 - a) * (1.0 - 0.22 * box(vAt - vec2(12.0, 10.0), uHalf - 6.0, 70.0));
        // A pinch of noise, or so faint a slope shows up as steps.
        a += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 90.0 * smoothstep(0.0, 0.03, a);
        gl_FragColor = linearToOutputTexel(vec4(uColour, a));
      }`,
  });
}

/** A white room with three bright panels. The car's paint and the ice show them as long clean highlights. */
function softboxes(renderer: WebGLRenderer) {
  const room = new Scene();
  const box = new BoxGeometry(1, 1, 1);
  const add = (colour: string, strength: number, size: [number, number, number], at: [number, number, number], inside = false) => {
    const mesh = new Mesh(box, new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(strength), side: inside ? BackSide : FrontSide }));
    mesh.scale.set(...size);
    mesh.position.set(...at);
    room.add(mesh);
  };
  add('#aebfcb', 0.62, [40, 24, 40], [0, 8, 0], true);
  add('#ffffff', 7, [14, 0.2, 7], [-5, 17, -8]);
  add('#fff6ea', 5, [0.2, 9, 18], [-18, 9, 0]);
  add('#e9f4ff', 2.6, [18, 6, 0.2], [4, 9, 18]);
  const maker = new PMREMGenerator(renderer);
  const { texture } = maker.fromScene(room, 0.03);
  maker.dispose();
  room.traverse((o) => void (o instanceof Mesh && (o.material as MeshBasicMaterial).dispose()));
  box.dispose();
  return texture;
}
