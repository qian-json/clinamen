/** Numbers the way a person would say them, kept on one line with what they count. */
import { formatDistance, formatSeconds } from '../../../core/sim';

const together = (text: string): string => text.replace(' ', ' ');
export const feet = (metres: number): string => together(formatDistance(metres));
export const seconds = (time: number): string => together(formatSeconds(time));
export const miles = (mph: number): string => `${Math.round(mph)} mph`;
