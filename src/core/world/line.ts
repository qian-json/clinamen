/**
 * Lines that stay smooth at any distance. A real wire is thinner than a pixel most of the time, so
 * it's drawn at least a pixel and a bit wide and faded by however much that exaggerates it.
 */
export const SCREEN_LINE = /* glsl */ `
/** Sideways direction on screen, in pixels, at a point between two neighbours. Stretches a little at corners. */
vec2 sideways(vec4 a, vec4 b, vec4 c, vec2 screen) {
  vec2 p = a.xy / max(a.w, 0.05) * screen, q = b.xy / max(b.w, 0.05) * screen, r = c.xy / max(c.w, 0.05) * screen;
  vec2 u = q - p, v = r - q;
  float lu = length(u), lv = length(v);
  u = lu > 1e-4 ? u / lu : (lv > 1e-4 ? v / lv : vec2(1.0, 0.0));
  v = lv > 1e-4 ? v / lv : u;
  vec2 along = u + v;
  float l = length(along);
  along = l > 0.2 ? along / l : u;
  vec2 side = vec2(-along.y, along.x);
  return side / max(0.45, dot(side, vec2(-u.y, u.x)));
}`;
