import type { Look } from '../../core/world';

/** A cloudy winter night with snow coming down: blue-grey dark, so the headlights have something to do. */
export const snowyNight: Look = {
  zenith: '#0a1322', sky: '#101d33', horizon: '#26364f',
  glow: '#4a4a63', glowStrength: 0.22, glowAt: -40, glowTight: 3, glowLow: 8,
  key: '#9db8ea', keyStrength: 0.05, keyAt: 75, keyHeight: 48, keySoft: 2,
  ambient: '#5474ad', ambientStrength: 0.16,
  fog: 0.0062, fogColor: '#16233a', fogOwn: 0.5,
  stars: 0, clouds: 0.3, snowfall: 0.62, wind: 1.6, drift: 0.55,
  headlights: 1.7, windows: 1, trailShade: 0, exposure: 1.15,
};
