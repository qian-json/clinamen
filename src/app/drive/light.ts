/** The stage's own light rules for things built here, so a house or a painted line sits in the same weather as the road. */
import { ShaderMaterial, type BufferGeometry, type IUniform, type Mesh, type Scene } from 'three';
import { LIGHTING, type Shade } from '../../core/world/shade';

/** The road strip and the fields around it. They wear one material, and their shapes are the only ones that know the ground under the snow. */
export const groundIn = (scene: Scene) => scene.children.filter((part): part is Mesh<BufferGeometry, ShaderMaterial> => {
  const geometry = (part as Mesh).geometry as BufferGeometry | undefined;
  return !!geometry?.getAttribute('road') && !!geometry.getAttribute('bare');
});

/** Any of the ground's materials knows all the rules, so this needs a road on the stage. */
export function stageLight(scene: Scene, low: boolean): Shade {
  const uniforms = groundIn(scene)[0].material.uniforms as Record<string, IUniform>;
  return {
    uniforms,
    apply() {},
    material: ({ own, lightOnce: _, vertexShader, fragmentShader, ...rest }) => new ShaderMaterial({
      ...rest, vertexShader, fragmentShader: `${low ? '#define LOW\n' : ''}${LIGHTING}\n${fragmentShader}`, uniforms: { ...uniforms, ...own },
    }),
  };
}
