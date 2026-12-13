/** The few materials the car is made of. All work in any scene, with or without an environment map. */
import {
  Color, DataTexture, MeshPhysicalMaterial, MeshStandardMaterial, NearestFilter, NoColorSpace, SRGBColorSpace, type ColorRepresentation, type Material,
} from 'three';
import { SWATCHES } from './swatches';
import { KINDS } from './unpack';

/** A one-pixel-high picture with one pixel per surface kind. */
export function strip(colors: ArrayLike<number>, space: typeof SRGBColorSpace | typeof NoColorSpace) {
  const map = new DataTexture(Uint8Array.from(colors), KINDS, 1);
  map.colorSpace = space;
  map.magFilter = map.minFilter = NearestFilter;
  map.needsUpdate = true;
  return map;
}
/** The four bytes of one pixel. */
export function pixel(color: ColorRepresentation, opacity = 1) {
  const c = new Color(color).convertLinearToSRGB();
  return [c.r * 255, c.g * 255, c.b * 255, opacity * 255];
}
export const fill = (pixels: number[][]) => Array.from({ length: KINDS }, (_, i) => pixels[i] ?? [0, 0, 0, 255]).flat();

/**
 * Uses the shade stored at each corner of the mesh, and, when the scene has no environment map,
 * gives shiny parts a plain sky and ground to reflect, as bright as the scene's ambient light.
 * Without that, metal and clearcoat turn black.
 */
function grounded<T extends Material>(material: T, swatches = false): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float ao; varying float vAo;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAo = ao;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying float vAo;
        float plainSky(vec3 normal, vec3 toEye, float rough) {
          float up = transformDirectionByInverseViewMatrix(reflect(-toEye, normal), viewMatrix).y;
          return mix(0.35, 1.25, smoothstep(-0.08 - rough * 0.6, 0.12 + rough * 0.6, up));
        }`)
      .replace('#include <lights_fragment_maps>', /* glsl */ `#include <lights_fragment_maps>
        #ifndef USE_ENVMAP
          radiance += irradiance * RECIPROCAL_PI * plainSky(geometryNormal, geometryViewDir, material.roughness);
          #ifdef USE_CLEARCOAT
            clearcoatRadiance += irradiance * RECIPROCAL_PI * plainSky(geometryClearcoatNormal, geometryViewDir, material.clearcoatRoughness);
          #endif
        #endif`)
      .replace('#include <aomap_fragment>', /* glsl */ `
        float facing = saturate(dot(geometryNormal, geometryViewDir));
        float mirrorShade = saturate(pow(facing + vAo, exp2(-16.0 * material.roughness - 1.0)) - 1.0 + vAo);
        reflectedLight.indirectDiffuse *= vAo;
        reflectedLight.directDiffuse *= mix(0.55, 1.0, vAo);
        reflectedLight.indirectSpecular *= mirrorShade${swatches ? ' * texelRoughness.r' : ''};
        reflectedLight.directSpecular *= smoothstep(0.0, 0.5, vAo)${swatches ? ' * texelRoughness.r' : ''};
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= smoothstep(0.0, 0.75, vAo);
          clearcoatSpecularDirect *= smoothstep(0.0, 0.5, vAo);
        #endif`);
  };
  material.customProgramCacheKey = () => `car ${swatches}`;
  return material;
}

export const paintMaterial = (color: ColorRepresentation) =>
  grounded(new MeshPhysicalMaterial({ color, metalness: 0.35, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.035 }));

/** Everything that is not paint, glass or light. Its surface map holds shine, roughness and metalness. */
export function solidMaterial() {
  const kinds = Object.values(SWATCHES);
  const surface = strip(fill(kinds.map((s) => [s.shine * 255, s.rough * 255, s.metal * 255, 255])), NoColorSpace);
  return grounded(new MeshStandardMaterial({
    map: strip(fill(kinds.map((s) => pixel(s.color))), SRGBColorSpace), roughnessMap: surface, metalnessMap: surface, roughness: 1, metalness: 1,
  }), true);
}

/** Dark privacy glass: one clear highlight, no haze. */
export function glassMaterial() {
  return grounded(new MeshPhysicalMaterial({
    color: 0x05080a, metalness: 0, roughness: 0.015, transparent: true, opacity: 0.78, depthWrite: false, specularIntensity: 0.45, ior: 1.5,
  }));
}
/** The covers over the lamps: clear in front, red at the back. */
export function lensMaterial() {
  return grounded(new MeshPhysicalMaterial({
    map: strip(fill([pixel(0xffffff, 0.08), pixel(0x6a0106, 0.22)]), SRGBColorSpace), metalness: 0, roughness: 0.03, transparent: true, depthWrite: false,
    specularIntensity: 0.6,
  }));
}
