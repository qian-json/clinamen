/**
 * The colour of grass at a place, shared by the ground and the blades that stand on it, so one fades into
 * the other. `broad` and `patchy` are the noise the ground looks up anyway, at 120 m and 17 m.
 */
export const MEADOW = /* glsl */ `
uniform vec3 uGrass, uGrassDark, uLeafDark;
/** Where scrub grows in dry country, 0 to 1, from the noise at 17 m and 3 m. */
float scrub(float patchy, float small) { return smoothstep(0.5, 0.62, patchy * 0.45 + small * 0.55); }
void meadow(vec2 w, float broad, float patchy, float past, float town, out vec3 light, out vec3 dark) {
  float lush = clamp(0.5 + (broad - 0.5) * 2.6 + (patchy - 0.5) * 1.7, 0.0, 1.0);
  light = uGrass * mix(vec3(0.98, 0.88, 0.8), vec3(0.5, 0.74, 0.62), lush);
  dark = uGrassDark * mix(vec3(0.8, 0.74, 0.62), vec3(0.5, 0.62, 0.52), lush);
  // Nobody mows beside the road, so it goes to seed there.
  float verge = smoothstep(0.3, 1.2, past) * smoothstep(8.0, 4.0, past);
  light = mix(light, light * vec3(1.16, 1.08, 0.92), verge * (1.0 - 0.6 * lush));
  // Lawns are mown: even, paler, and short enough to hide no shade.
  light = mix(light, uGrass * mix(vec3(0.66, 0.76, 0.72), vec3(0.5, 0.68, 0.6), lush), town * 0.9);
  dark = mix(dark, light * 0.72, town * 0.8);
  // Fields farther out: some cut for hay, some not, with a soft edge between.
  float field = textureLod(uNoise, w * 0.0021 + 0.17, 0.0).r;
  float hay = smoothstep(0.535, 0.56, field) * smoothstep(24.0, 40.0, past) * (1.0 - uDry) * (1.0 - town);
  light = mix(light, mix(light, vec3(dot(light, vec3(0.5, 0.6, 0.1))) * vec3(1.35, 1.08, 0.5), 0.7), hay);
  dark = mix(dark, light * 0.62, hay * 0.5);
}`;
