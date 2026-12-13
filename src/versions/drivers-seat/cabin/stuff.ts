import { CanvasTexture, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace } from 'three';

/** The few things the inside of this car is made of. */
export interface Stuff {
  /** Soft padded top of the dash, steering wheel leather, hard plastic, and polished trim. */
  pad: MeshStandardMaterial;
  /** The pad again, for geometry that carries its own shade. */
  top: MeshStandardMaterial;
  leather: MeshStandardMaterial;
  plastic: MeshStandardMaterial;
  /** Dark brown, a little glossy, for the knob, so it doesn't vanish into the dash. */
  bakelite: MeshStandardMaterial;
  trim: MeshStandardMaterial;
  ivory: MeshStandardMaterial;
  wood: MeshStandardMaterial;
  dispose(): void;
}

export const PANEL = '#a8d5ae', NEEDLE = '#ff6b2c';
/** The little bulbs under the lip of the dash. */
export const BULB = '#ffb469';

/** A line for vertex shaders that squeezes the car into the nearest tenth of the picture's depth. */
export const NEARER = 'gl_Position.z = gl_Position.z * 0.1 - gl_Position.w * 0.9;';

export function makeStuff(): Stuff {
  const grain = makeGrain();
  const pad = new MeshStandardMaterial({ color: '#2b2e31', roughness: 0.8, bumpMap: grain, bumpScale: 0.65, envMapIntensity: 0.7 });
  const top = pad.clone();
  top.vertexColors = true;
  const leather = new MeshStandardMaterial({ color: '#6a3b2b', roughness: 0.46, bumpMap: grain, bumpScale: 0.5, envMapIntensity: 1.3 });
  const plastic = new MeshStandardMaterial({ color: '#2a2e33', roughness: 0.45, envMapIntensity: 1 });
  const bakelite = new MeshStandardMaterial({ color: '#5a5148', roughness: 0.4, envMapIntensity: 1.4 });
  const trim = new MeshStandardMaterial({ color: '#b9c0c6', roughness: 0.24, metalness: 1, envMapIntensity: 1.6 });
  const ivory = new MeshStandardMaterial({ color: '#d9d2bf', roughness: 0.4, envMapIntensity: 1.2 });
  const walnut = makeWalnut();
  const wood = new MeshStandardMaterial({ map: walnut, roughness: 0.42, envMapIntensity: 0.9 });
  return {
    pad, top, leather, plastic, bakelite, trim, ivory, wood,
    dispose() {
      for (const m of [pad, top, leather, plastic, bakelite, trim, ivory, wood]) m.dispose();
      walnut.dispose();
      grain.dispose();
    },
  };
}

/** Pebbled plastic: soft dots scattered evenly, tiling without a seam. */
function makeGrain(): CanvasTexture {
  const size = 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#555';
  g.fillRect(0, 0, size, size);
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1500; i++) {
    const x = next() * size, y = next() * size, r = 3 + next() * 4;
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
      if (Math.abs(x + dx - size / 2) > size / 2 + 8 || Math.abs(y + dy - size / 2) > size / 2 + 8) continue;
      const dot = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      dot.addColorStop(0, 'rgba(255,255,255,.55)');
      dot.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = dot;
      g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(9, 9);
  texture.anisotropy = 8;
  return texture;
}

/** Walnut veneer: long, slightly wavering grain over warm brown. */
function makeWalnut(): CanvasTexture {
  const wide = 1024, high = 256, canvas = document.createElement('canvas');
  canvas.width = wide;
  canvas.height = high;
  const g = canvas.getContext('2d')!, picture = g.createImageData(wide, high);
  const turn = (2 * Math.PI) / wide;
  for (let y = 0; y < high; y++) {
    for (let x = 0; x < wide; x++) {
      const a = x * turn, up = (y / high) * 2 * Math.PI;
      // Everything repeats after one turn, so the veneer tiles.
      const bent = up * 2 + 0.8 * Math.sin(a + 0.6 * Math.sin(up)) + 0.3 * Math.sin(2 * a + 3 * up) + 0.07 * Math.sin(7 * a - up * 2);
      // Broad bands of light and dark that never quite repeat, finer lines inside them, and short dark pores.
      const band = 0.5 + 0.25 * Math.sin(bent * 3 + 1.3 * Math.sin(bent)) + 0.25 * Math.sin(bent * 7 + 2 * Math.sin(a));
      const fine = 0.5 + 0.5 * Math.sin(bent * 41 + 1.5 * Math.sin(3 * a));
      const pore = Math.sin(y * 12.9898 + Math.floor(x / 26 + 7 * Math.sin(y * 78.2)) * 4.1) * 43758.5453, speck = pore - Math.floor(pore);
      const light = 0.56 + 0.2 * band + 0.07 * fine - (speck > 0.86 ? 0.09 : 0);
      picture.data.set([142 * light, 94 * light, 58 * light, 255], (y * wide + x) * 4);
    }
  }
  g.putImageData(picture, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  // The sheet's own coordinates are metres.
  texture.repeat.set(1.5, 5);
  texture.anisotropy = 8;
  return texture;
}
