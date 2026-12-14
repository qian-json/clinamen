import { DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, Vector3, type DataTexture } from 'three';
import { columnAt } from '../ground/ribbon';
import { random } from '../random';
import { END, type Shade } from '../shade';

/**
 * Rain in the air and where it lands. Like the snow, every drop's place comes from the clock alone, so the
 * rain can hang still and climb back up. A drop always shows as a short streak, the way a photo catches it.
 */
export interface Rain {
  object: Group;
  /** The strip of road and verge it splashes on. */
  land(strip: DataTexture): void;
  /** `amount` 0 to 1. `eye` is how fast the camera moves. `row` is where along the strip the camera is. */
  set(amount: number, wind: Vector3, eye: Vector3, row: number): void;
}

/** Metres a second, and how long the picture catches a drop for. */
const FALL = 8.5, CAUGHT = 0.05;

export function makeRain(shade: Shade, most: number): Rain {
  const rnd = random(91), quad = new PlaneGeometry(2, 2);
  const copies = (name: string, count: number, fill: () => number[]) => {
    const g = new InstancedBufferGeometry(), data = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) data.set(fill(), i * 4);
    g.setIndex(quad.index);
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute(name, new InstancedBufferAttribute(data, 4));
    return g;
  };
  const own = {
    uWind: { value: new Vector3() }, uEye: { value: new Vector3() }, uStrip: { value: null as DataTexture | null }, uRow: { value: 0 },
  };

  const drops = copies('drop', most, () => [rnd(), rnd(), rnd(), rnd()]);
  const air = new Mesh(drops, shade.material({
    own,
    lightOnce: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 drop;
      uniform vec3 uWind, uEye;
      uniform vec2 uScreen;
      uniform float uRatio;
      varying vec4 vColor;
      varying vec2 vAt;
      void main() {
        bool far = drop.w > 0.55;
        vec3 box = far ? vec3(64.0, 26.0, 64.0) : vec3(17.0, 11.0, 17.0);
        float pace = 0.85 + 0.3 * fract(drop.w * 17.0);
        vec3 speed = vec3(uWind.x, -${FALL.toFixed(1)}, uWind.z) * pace;
        vec3 forward = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
        vec3 mid = cameraPosition + forward * box * vec3(0.4, 0.2, 0.4);
        // The clock starts again after a while, long before numbers this big lose their precision.
        vec3 p = drop.xyz * box + speed * mod(uTime, 4096.0);
        p = mid + mod(p - mid + box * 0.5, box) - box * 0.5;
        vec3 q = abs(p - mid) / (box * 0.5);
        float edge = 1.0 - smoothstep(0.7, 1.0, max(q.x, max(q.y, q.z)));
        mat4 m = projectionMatrix * viewMatrix;
        // Seen from a moving camera it comes in flatter.
        vec4 a = m * vec4(p, 1.0), b = m * vec4(p - (speed - uEye * 0.35) * ${CAUGHT.toFixed(3)}, 1.0);
        vColor = vec4(0.0);
        vAt = position.xy;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        if (a.w < 0.5 || b.w < 0.5 || edge <= 0.0) return;
        vec2 half_ = uScreen * 0.5, way = (a.xy / a.w - b.xy / b.w) * half_;
        float long_ = length(way);
        way = long_ > 0.01 ? way / long_ : vec2(0.0, 1.0);
        float real = (far ? 0.0035 : 0.0022) * projectionMatrix[1][1] * half_.y / a.w, drawn = max(real, 0.55 * uRatio);
        float strength = mix(0.3, 1.0, min(1.0, real / drawn)) * edge * smoothstep(0.6, 1.6, a.w) * (far ? 0.4 : 0.6);
        vec3 c = vec3(0.92, 0.96, 1.0) * (uHorizon * 1.25 + skyLight(vec3(0.0, 1.0, 0.0)) * 0.6 + WARM * headlights(p) * 3.2 + carLights(p, vec3(0.0, 1.0, 0.0)) * 0.7);
        vColor = vec4(throughHaze(c, p), strength);
        vec4 end = position.y > 0.0 ? a : b;
        end.xy += vec2(-way.y, way.x) * position.x * (drawn + 0.6) / half_ * end.w;
        gl_Position = end;
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vColor;
      varying vec2 vAt;
      void main() {
        float a = vColor.a * (1.0 - abs(vAt.x)) * smoothstep(1.0, 0.3, abs(vAt.y));
        if (a < 0.004) discard;
        gl_FragColor = finish(vColor.rgb, a);
        ${END}
      }`,
  }));

  const hits = copies('hit', Math.round(most * 0.14), () => [rnd(), rnd() < 0.8 ? columnAt(0, -1) + rnd() * 5 : columnAt(rnd() * 4, rnd() < 0.5 ? -1 : 1), rnd(), rnd()]);
  const splashes = new Mesh(hits, shade.material({
    own,
    lightOnce: true,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 hit;
      uniform sampler2D uStrip;
      uniform float uRow;
      varying vec4 vColor;
      varying vec2 vAt;
      void main() {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vColor = vec4(0.0);
        // One splash after another, each somewhere else.
        float clock = uTime * (2.2 + hit.z) + hit.w * 7.0, life = fract(clock), turn = floor(clock);
        float row = mod(hit.x * 44.0 + fract(turn * 0.6180) * 44.0 - uRow, 44.0) + uRow - 22.0;
        ivec2 size = textureSize(uStrip, 0);
        if (row < 0.0 || row > float(size.y) - 1.01) return;
        ivec2 at = ivec2(int(hit.y), int(row));
        vec2 f = vec2(fract(hit.y), fract(row));
        vec3 p = mix(
          mix(texelFetch(uStrip, at, 0), texelFetch(uStrip, at + ivec2(1, 0), 0), f.x),
          mix(texelFetch(uStrip, at + ivec2(0, 1), 0), texelFetch(uStrip, at + ivec2(1, 1), 0), f.x), f.y).xyz;
        vec4 v = viewMatrix * vec4(p, 1.0);
        float big = 0.018 + 0.028 * fract(hit.z * 9.0), grown = sqrt(life);
        v.xyz += viewMatrix[1].xyz * big * (0.15 + grown) * (position.y + 0.9);
        v.x += position.x * big * (0.5 + grown * 1.1);
        vAt = position.xy;
        vec3 c = vec3(0.92, 0.96, 1.0) * (skyLight(vec3(0.0, 1.0, 0.0)) * 1.3 + WARM * headlights(p) * 1.5 + carLights(p, vec3(0.0, 1.0, 0.0)) * 0.5);
        vColor = vec4(throughHaze(c, p), (1.0 - life) * 0.75 * smoothstep(30.0, 10.0, -v.z) * smoothstep(0.8, 2.0, -v.z));
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vColor;
      varying vec2 vAt;
      void main() {
        // A small burst of mist, wider at the top.
        float y = vAt.y * 0.5 + 0.5, wide = 0.25 + 0.75 * y;
        float a = vColor.a * smoothstep(1.0, 0.2, abs(vAt.x) / wide) * (1.0 - y) * smoothstep(0.0, 0.12, y) * (0.55 + 0.45 * cos(vAt.x * 14.0));
        if (a < 0.01) discard;
        gl_FragColor = finish(vColor.rgb, a);
        ${END}
      }`,
  }));
  air.renderOrder = 40;
  splashes.renderOrder = 24;
  const object = new Group().add(air, splashes);
  object.visible = false;
  for (const mesh of [air, splashes]) mesh.frustumCulled = false;

  return {
    object,
    land(strip) { own.uStrip.value = strip; },
    set(amount, wind, eye, row) {
      object.visible = amount > 0.005 && !!own.uStrip.value;
      drops.instanceCount = Math.round(most * Math.min(1, amount));
      hits.instanceCount = Math.round(hits.getAttribute('hit').count * Math.min(1, amount));
      own.uWind.value.copy(wind);
      own.uEye.value.copy(eye);
      own.uRow.value = row;
    },
  };
}
