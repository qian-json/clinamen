/** The one evening everything happens in. */
import { looks, type Look } from '../../core/world';

/** Deep blue hour. The last warm light sits right where the road is going. */
export const evening: Look = {
  ...looks.blueHour,
  zenith: '#0a1c44', sky: '#1f4179', horizon: '#6f7fb0',
  glow: '#ff8a52', glowStrength: 0.9,
  ambientStrength: 0.36, keyStrength: 0.26,
  fog: 0.0024, fogColor: '#33477a',
  snowfall: 0.85, drift: 0.3, headlights: 0.85, stars: 0.35, trailShade: 0.1, exposure: 1.06,
};

/** The evening seen from above, where haze would only wash the road out. */
export const clearAir: Look = { ...evening, fog: 0.0009, glowStrength: 0.7, snowfall: 0.5, drift: 0.15 };
