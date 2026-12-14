/**
 * Where road signs are in miles: the United States and the United Kingdom. A search answer says which country it's in, so
 * these rough outlines are only for a road someone tapped or a link. They can be some 20 km off at a border.
 */
import type { LatLon } from './geo';
import { isInside, OUTLINES } from './leftHand';

/** The same two letters for a country that map servers use. American islands have codes of their own. */
export const milesIn = (country: string): boolean => ['US', 'GB', 'PR', 'VI', 'GU', 'AS', 'MP', 'IM', 'JE', 'GG'].includes(country.toUpperCase());

/** Longitude, latitude and so on. */
const LOWER_48 = [
  -125, 48.5, -123.3, 48.3, -123, 49, -95.2, 49, -95.2, 49.4, -94.6, 48.75, -92.5, 48.5, -91, 48.2, -89.6, 48, -88.4, 48.3, -84.9, 46.9, -84.5, 46.5, -83.6, 46.1,
  -82.5, 45.3, -82.1, 43.6, -82.45, 43, -82.5, 42.6, -83.05, 42.31, -83.1, 42, -82.4, 41.7, -81.2, 42.2, -79.2, 42.7, -78.95, 42.9, -79.05, 43.27, -79.2, 43.45, -76.8, 43.63,
  -76.3, 44.2, -75.3, 44.85, -74.7, 45, -71.5, 45, -70.8, 45.4, -70.3, 45.9, -70, 46.7, -69.2, 47.45, -68.3, 47.35, -67.8, 47.05, -67.8, 45.7, -67.4, 45.3, -67, 44.8,
  -66.9, 44.5, -69, 41, -74, 37, -75, 34.5, -79, 31, -79.5, 26, -81.5, 24.2, -85, 28, -90, 28, -97, 25.85, -99.1, 26.4, -99.5, 27.5, -100.5, 28.7, -101.4, 29.75, -102.4, 29.8,
  -102.9, 29.2, -103.3, 29, -104.5, 29.6, -104.9, 30.6, -106.5, 31.75, -108.2, 31.8, -108.2, 31.35, -111.1, 31.35, -114.8, 32.5, -117.1, 32.53, -118.5, 32.4, -121, 34, -125, 40.5,
];
const ALASKA = [-141, 70.5, -141, 60.3, -137.5, 59, -135.5, 59.7, -133.5, 58.4, -130, 55.9, -130, 54.8, -134, 54.5, -152, 56, -170, 52, -180, 51, -180, 53, -168.5, 65.5, -168.5, 71.5, -155, 71.5];
/** The Republic of Ireland lies inside the outline for Britain. */
const IRELAND = [-11, 51, -6, 51.5, -5.6, 53.5, -6.05, 54.03, -6.65, 54.05, -7.1, 54.35, -7.6, 54.15, -8.1, 54.45, -7.6, 54.85, -7.25, 55.1, -6.9, 55.5, -11, 55.6];
/** West, south, east, north: Hawaii, Puerto Rico and the Virgin Islands, Guam. */
const ISLANDS = [[-160.5, 18.8, -154.7, 22.4], [-68, 17.6, -64.5, 18.6], [144.5, 13.1, 146, 15.4]] as const;

export const milesAt = (at: LatLon): boolean =>
  isInside(LOWER_48, at) || isInside(ALASKA, at) || (isInside(OUTLINES[0], at) && !isInside(IRELAND, at)) ||
  ISLANDS.some(([west, south, east, north]) => at.lon > west && at.lon < east && at.lat > south && at.lat < north);
