import { BackSide, CylinderGeometry, Mesh, PMREMGenerator, Scene, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { END, type Shade } from './shade';
import { makeSky } from './sky';

/**
 * What shiny things reflect. Drawn from the same sky, with the ground below and a dark line of woods, so
 * the car's paint and glass belong to the scene. Any standard three.js material picks it up.
 */
export interface Surroundings {
  render(): Texture;
  dispose(): void;
}

export function makeSurroundings(renderer: WebGLRenderer, shade: Shade): Surroundings {
  const scene = new Scene();
  const sky = makeSky(shade);
  const woods = new Mesh(new CylinderGeometry(40, 40, 60, 48, 1, true).translate(0, -26, 0), shade.material({
    side: BackSide,
    vertexShader: 'varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vPos;
      uniform vec3 uGrass, uNeedle;
      uniform float uHills;
      void main() {
        float a = atan(vPos.z, vPos.x);
        float top = uHills * 0.6 + 1.6 + 3.4 * texture2D(uNoise, vec2(a * 0.9, 0.3)).r + 1.6 * texture2D(uNoise, vec2(a * 7.0, 0.7)).r;
        if (vPos.y > top) discard;
        vec3 land = mix(uGrass * 0.5, vec3(0.86, 0.9, 0.95), uWinter) * (skyLight(vec3(0.0, 1.0, 0.0)) + uKey * max(uKeyDir.y, 0.0));
        vec3 tree = mix(uNeedle * 0.7, vec3(0.1, 0.12, 0.13), uWinter) * uAmbient + hazeColor(normalize(vPos)) * 0.12;
        gl_FragColor = finish(mix(land, tree, smoothstep(-0.9, 0.2, vPos.y)), 1.0);
        ${END}
      }`,
  }));
  scene.add(sky, woods);
  const maker = new PMREMGenerator(renderer);
  let target: WebGLRenderTarget | null = null;
  return {
    render() {
      const next = maker.fromScene(scene, 0, 0.1, 100, { size: 128 });
      target?.dispose();
      target = next;
      return next.texture;
    },
    dispose() {
      target?.dispose();
      maker.dispose();
      for (const m of [sky, woods]) {
        m.geometry.dispose();
        (m.material as { dispose(): void }).dispose();
      }
    },
  };
}
