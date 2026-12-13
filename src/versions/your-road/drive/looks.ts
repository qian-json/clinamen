import { looks, type Look } from '../../../core/world';

/** The same clear morning as on the map: sun low on the left, blue shade, far hills in a light haze. */
export const morning: Look = {
  ...looks.clearDay,
  zenith: '#2b6bb8', sky: '#69a5e2', horizon: '#cfe1f2', glow: '#fff0d2', glowStrength: 0.4,
  keyStrength: 3.3, keyHeight: 15, keyAt: 70, ambient: '#8dbaf5', ambientStrength: 0.66, fog: 0.0009, fogColor: '#c8dcf0', clouds: 0.6, exposure: 0.98,
};

/** The same morning from behind the wheel, with loose snow blowing over the road, so you feel how fast you're going. */
export const blowing: Look = { ...morning, snowfall: 0.22, drift: 0.55, wind: 5 };
