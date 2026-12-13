/** Lets a car fade in. You see the road through it, but never its own insides. */
import { Mesh, MeshBasicMaterial, type Material, type Object3D } from 'three';

export interface Ghost {
  /** 0 is gone, 1 is a solid car. */
  fade(opacity: number): void;
}

export function createGhost(object: Object3D): Ghost {
  /** Marks how far away the car's outside is first, so nothing behind it gets mixed in. */
  const outline = new MeshBasicMaterial({ colorWrite: false, transparent: true });
  /** Every material the car wears: how solid it normally is, and whether you can see through it anyway. */
  const worn = new Map<Material, { most: number; solid: boolean }>();
  const outlines = new Map<Mesh, Mesh>();

  /** The car's finer parts arrive later, so this looks for new ones every time. */
  function meet(): void {
    const parts: Mesh[] = [];
    object.traverse((part) => {
      const mesh = part as Mesh;
      if (mesh.isMesh && mesh.material !== outline && !outlines.has(mesh)) parts.push(mesh);
    });
    for (const mesh of parts) {
      const material = mesh.material as Material;
      if (!worn.has(material)) worn.set(material, { most: material.opacity, solid: !material.transparent });
      material.transparent = true;
      const own = new Mesh(mesh.geometry, outline);
      own.renderOrder = 3;
      own.visible = false;
      if (worn.get(material)!.solid) mesh.add(own);
      outlines.set(mesh, own);
      mesh.renderOrder += 4;
    }
  }

  return {
    fade(opacity) {
      meet();
      object.visible = opacity > 0.01;
      for (const [material, { most }] of worn) material.opacity = most * opacity;
      for (const own of outlines.values()) own.visible = opacity < 1;
    },
  };
}
