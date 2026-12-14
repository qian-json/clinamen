/**
 * Where traffic keeps left, so your lane ends up on the correct side of the road.
 *
 * Outlines are rough, about 20 km at land borders and looser out at sea. Right at a border the lane can
 * be on the wrong side.
 */
import type { LatLon } from './geo';

/** Each outline is longitude, latitude, longitude, latitude and so on. */
export const OUTLINES: readonly (readonly number[])[] = [
  // Britain and Ireland
  [-11, 51, -6, 49.7, -2, 50.1, 0.5, 50.55, 1.45, 50.95, 1.65, 51.3, 2.2, 52.5, 0.5, 54, -1, 56, 0, 61.5, -9, 61],
  // Pakistan, India, Nepal, Bhutan, Bangladesh, Sri Lanka
  [
    61.6, 25, 63.2, 27.2, 60.9, 29.8, 64.2, 29.5, 66.3, 29.9, 66.4, 30.9, 69.3, 31.9, 69.5, 33, 70.3, 33.4, 69.9, 34, 71.1, 34.1, 71.6, 35.5, 71.3, 36.2,
    74.6, 37, 75.4, 36.9, 76, 35.9, 77.8, 35.5, 78.3, 34.6, 78.7, 33.7, 79.4, 32.6, 78.7, 31.9, 78.8, 31.2, 81.1, 30.2, 81.6, 30.4, 84.1, 29.2, 85.6, 28.3,
    86, 27.95, 88.1, 27.9, 88.7, 28.05, 88.9, 27.3, 89.6, 28.2, 91.6, 27.8, 93.3, 28.6, 96, 29.4, 97.3, 28.1, 95.1, 26.3, 94.2, 24, 93.4, 24, 92.6, 21.8,
    92.3, 20.6, 82, 5.5, 79.5, 5.5, 76, 7, 66, 24,
  ],
  // Thailand, Malaysia, Singapore, Indonesia, Papua New Guinea, Solomon Islands
  [
    95, 5.5, 98.2, 9.5, 99.6, 11.8, 98.2, 15.2, 98.5, 16.7, 97.4, 18.5, 97.7, 19.7, 100.1, 20.4, 100.5, 19.5, 101.2, 19.5, 101, 18, 102.6, 17.9, 103.4, 18.4,
    104.8, 17.4, 104.7, 16.5, 105.6, 15.5, 105.5, 14.4, 102.9, 14.1, 102.5, 13.6, 102.9, 11.7, 104.5, 6, 109, 3, 111, 4.5, 116.6, 7.6, 119.4, 5.4, 119, 4.5,
    126.5, 5.2, 130, 2, 141, 0, 156, -3, 163, -8, 163, -12, 142, -11, 120, -11.5, 104, -9, 95, 4,
  ],
  // Kenya and Uganda down to South Africa and Namibia
  [
    11.5, -17.2, 18.4, -17.4, 21.4, -17.9, 22, -16.2, 22, -13, 24, -12.9, 24, -11, 25.3, -11.2, 27, -12, 28.3, -12.4, 29, -13.4, 29.8, -13.4, 29.8, -12.2,
    28.4, -11.8, 28.5, -9.2, 30.8, -8.3, 29.4, -6, 29.6, -4.5, 30.8, -3.3, 30.9, -1.1, 29.6, -1.35, 29.7, 0, 31.3, 2.2, 30.9, 3.5, 34, 4.2, 35.9, 4.6,
    38.1, 3.6, 41.9, 3.95, 41, 2.8, 41, -0.9, 42, -10, 41, -16, 33, -30, 28, -35, 18, -36,
  ],
  // Japan
  [122.8, 24, 143, 24, 143, 38, 146, 43, 145.4, 44.4, 142, 45.7, 140.5, 45.7, 138.5, 42, 136, 38.5, 131.5, 35.5, 129.2, 34.8, 127, 29, 122.8, 24.8],
  // Australia, Tasmania
  [112, -45, 155, -45, 155, -9.2, 142, -9.2, 130, -10, 112, -20],
];

/** West, south, east, north. */
const BOXES: readonly (readonly [number, number, number, number])[] = [
  [165, -48, 180, -33], // New Zealand
  [176.8, -20.7, 180, -12.4], [-180, -20.7, -178, -15.5], // Fiji
  [-172.9, -14.1, -171.3, -13.4], [-176, -22, -173.6, -18], // Samoa, Tonga
  [-2.75, 49.1, -2, 49.75], // Channel Islands
  [32.2, 34.5, 34.65, 35.75], [14.1, 35.7, 14.6, 36.1], // Cyprus, Malta
  [113.83, 22.15, 114.45, 22.5], [113.53, 22.1, 113.6, 22.21], // Hong Kong, Macau
  [72.5, -1, 74, 7.2], [57.2, -20.6, 57.9, -19.9], [55, -5, 56, -4], // Maldives, Mauritius, Seychelles
  [-59.8, 2, -54.4, 8.3], [-61.5, -53, -57.5, -51], // Guyana and Suriname, Falklands
  [-78.5, 17.6, -76.1, 18.6], [-81.5, 19.2, -79.7, 19.8], [-79.3, 23, -72.7, 27.3], // Jamaica, Cayman Islands, Bahamas
  [-62, 10, -59.4, 14.15], [-61.6, 15.1, -61.2, 15.7], [-62.9, 16.9, -61.6, 17.8], [-65.1, 17.6, -64.2, 18.8], // Trinidad to the Virgin Islands
];

/** Counts how many edges of the outline lie to the east. An odd number means you're inside. */
export function isInside(outline: readonly number[], { lat, lon }: LatLon): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [outline[i], outline[i + 1], outline[j], outline[j + 1]];
    if (ay > lat !== by > lat && lon < ax + ((lat - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  }
  return inside;
}

export function keepsLeft(at: LatLon): boolean {
  const { lat, lon } = at;
  return BOXES.some(([west, south, east, north]) => lon > west && lon < east && lat > south && lat < north) || OUTLINES.some((outline) => isInside(outline, at));
}
