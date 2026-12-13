import { BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';
import { inkIndex, type Ink } from './inks';
import type { Shade } from './shade';

/** Collects flat faces, each with its own pair of inks, into one shape. */
export class Faces {
  private readonly at: number[] = [];
  private readonly face: number[] = [];
  private readonly ink: number[] = [];

  triangle(a: Vector3, b: Vector3, c: Vector3, lit: Ink, dim: Ink): this {
    const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize();
    for (const p of [a, b, c]) {
      this.at.push(p.x, p.y, p.z);
      this.face.push(n.x, n.y, n.z);
      this.ink.push(inkIndex(lit), inkIndex(dim));
    }
    return this;
  }
  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, lit: Ink, dim: Ink): this {
    return this.triangle(a, b, c, lit, dim).triangle(a, c, d, lit, dim);
  }
  /** A box standing on y = `y`, turned by a matrix if one is given. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, lit: Ink, dim: Ink, turn?: Matrix4): this {
    const p = (i: number) => {
      const v = new Vector3(x + (i & 1 ? w / 2 : -w / 2), y + (i & 2 ? h : 0), z + (i & 4 ? d / 2 : -d / 2));
      return turn ? v.applyMatrix4(turn) : v;
    };
    const [a, b, c, e, f, g, k, l] = [0, 1, 2, 3, 4, 5, 6, 7].map(p);
    return this.quad(a, c, e, b, lit, dim).quad(f, g, l, k, lit, dim).quad(a, f, k, c, lit, dim).quad(b, e, l, g, lit, dim).quad(c, k, l, e, lit, dim).quad(a, b, g, f, lit, dim);
  }
  build(): BufferGeometry {
    return new BufferGeometry()
      .setAttribute('position', new BufferAttribute(new Float32Array(this.at), 3))
      .setAttribute('normal', new BufferAttribute(new Float32Array(this.face), 3))
      .setAttribute('aInk', new BufferAttribute(new Float32Array(this.ink), 2));
  }
}

/**
 * Anything made of flat faces, one or many. `shy` things shrink away when the camera comes close, and duck under
 * the words in the sky when those hold a number.
 */
export function solidMaterial(shade: Shade, shy = false) {
  return shade.material({
    options: { side: 2 },
    vertex: /* glsl */ `
      attribute vec2 aInk;
      uniform vec2 uTreeTop;
      varying vec3 vAt;
      flat varying vec3 vFace;
      flat varying ivec2 vInk;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vec3 p = position;
        ${shy ? `
        float off = length(m[3].xz - cameraPosition.xz);
        float fits = (cameraPosition.y + off * uTreeTop.x - m[3].y) / length(m[1].xyz);
        p *= smoothstep(9.0, 15.0, off) * mix(1.0, clamp(fits, 0.0, 1.0), uTreeTop.y);` : ''}
        vec4 at = m * vec4(p, 1.0);
        vAt = at.xyz;
        vFace = normalize(mat3(m) * normal);
        vInk = ivec2(aInk + 0.5);
        gl_Position = projectionMatrix * viewMatrix * at;
      }`,
    fragment: /* glsl */ `
      varying vec3 vAt;
      flat varying vec3 vFace;
      flat varying ivec2 vInk;
      void main() {
        float sun = step(0.05, dot(vFace, uSun));
        gl_FragColor = vec4(printed(vInk.x, vInk.y, vInk.x == vInk.y ? 1.0 : sun * sunReaches(vAt + vFace * 0.12), vAt), 1.0);
      }`,
  });
}
