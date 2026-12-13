/**
 * Two touches on the core's snow, made for big still pictures.
 *
 * The edge: a softer line where the snow meets the road. The core cuts it with fine noise, which suits a moving
 * picture but reads as a row of spikes in our big still ones. Here it drifts in long uneven waves and thins
 * out. Should the core's shader change, these lines no longer match and the road keeps its own edge.
 */
import { AdditiveBlending, Mesh, ShaderMaterial } from 'three';
import type { Stage } from '../../core/world';

const EDGE: [RegExp, string][] = [
  [/float edge = past \+ [^;]+;/, `float edge = past + (wide.r - 0.5) * 0.9 + (texture2D(uNoise, w * 0.045, 1.5).r - 0.5) * 1.1 + (texture2D(uNoise, turn * w * 0.16, 2.5).r - 0.5) * 0.55;`],
  [/float dusting = [^;]+;/, 'float dusting = smoothstep(-0.8, 0.35, edge);'],
  [/float road = 1\.0 - smoothstep\([^;]+;/, 'float road = 1.0 - smoothstep(0.08, 0.92, dusting + (fine.r - 0.5) * 0.35 * (1.0 - abs(dusting * 2.0 - 1.0)));'],
];

/** Call it after every new road, before the next picture is drawn. */
export function softenEdge(stage: Stage): void {
  for (const part of stage.scene.children) {
    if (!(part instanceof Mesh) || !(part.material instanceof ShaderMaterial) || !part.material.uniforms.uEdges) continue;
    const { material } = part;
    for (const [was, now] of EDGE) material.fragmentShader = material.fragmentShader.replace(was, now);
    material.needsUpdate = true;
  }
}

/** Flakes add their light to what's behind them, or they'd be dark specks in front of the pink sky. The big soft ones right by the lens hold back. */
export function brightenFlakes(stage: Stage): void {
  for (const part of stage.scene.children) {
    if (!(part instanceof Mesh) || !(part.material instanceof ShaderMaterial) || !part.geometry.getAttribute('seed')) continue;
    const { material } = part;
    material.blending = AdditiveBlending;
    material.fragmentShader = material.fragmentShader.replace('vSoft) * vAlpha;', 'vSoft) * vAlpha * (1.0 - 0.7 * vSoft);');
  }
}
