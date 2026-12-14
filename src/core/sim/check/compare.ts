/** What both sources of signs have in common: our speed for a curve, and how it compares with the posted one. */
import type { Curve } from '../../road/curves';
import { gripOn, makeCurve, mphToMps, mpsToMph, roughSlowDown, type SurfaceId } from '..';

type Shape = Pick<Curve, 'radius' | 'angle' | 'left'>;

interface Ours {
  radius: number;
  angle: number;
  /** Our signs, mph. */
  dry: number;
  rain: number;
  /** The dry one before it's rounded to a sign. */
  exact: number;
}

export interface Compared extends Ours {
  place: string;
  id: string;
  at: [number, number];
  /** mph. */
  posted: number;
  limit: number | null;
}

export interface Source {
  found: number;
  drawn: number;
  dropped: Record<string, number>;
  compared: Compared[];
}

/** A whole 5 mph from 10 to 60. */
export const isSpeed = (speed: number | null): speed is number => speed !== null && speed % 5 === 0 && speed >= 10 && speed <= 60;

/** What our sign would say at a curve of this shape, mph. The speed they come with is far above any sign's. */
export function ourSign({ radius, angle, left }: Shape, surface: SurfaceId, step?: number): number {
  const road = makeCurve({ radius, angleDeg: Math.min(170, angle), lead: 400, left });
  return mpsToMph(roughSlowDown(road, { speed: mphToMps(85), grip: gripOn(surface, 'allSeason'), surface, step }).speed);
}

export const signsFor = (curve: Shape): Ours => ({
  radius: Math.round(curve.radius),
  angle: Math.round(curve.angle),
  dry: Math.round(ourSign(curve, 'dry', mphToMps(5))),
  rain: Math.round(ourSign(curve, 'rain', mphToMps(5))),
  exact: Number(ourSign(curve, 'dry').toFixed(1)),
});

const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

/** The whole comparison in words, for the terminal. */
export function report(name: string, { found, drawn, dropped, compared }: Source): string {
  const share = (guess: (one: Compared) => number | null, within = 5): string => {
    const known = compared.filter((one) => guess(one) !== null);
    const close = known.filter((one) => Math.abs(guess(one)! - one.posted) <= within).length;
    return `${close} of ${known.length} (${Math.round((100 * close) / known.length)}%)`;
  };
  const counts = new Map<number, number>();
  for (const { posted } of compared) counts.set(posted, (counts.get(posted) ?? 0) + 1);
  const usual = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const lines = [`${name}: ${found} found, ${drawn} drawn, ${compared.length} compared. Dropped: ${JSON.stringify(dropped)}`];
  for (const key of ['dry', 'rain'] as const) {
    const off = compared.map((one) => one[key] - one.posted);
    lines.push(
      `  ${key}: the same ${share((one) => one[key], 0)}, within 5 ${share((one) => one[key])}, within 10 ${share((one) => one[key], 10)}, ` +
        `ours minus posted ${mean(off).toFixed(1)}, average miss ${mean(off.map(Math.abs)).toFixed(1)}`,
    );
  }
  lines.push(`  always ${usual}: within 5 ${share(() => usual)}, average miss ${mean(compared.map((one) => Math.abs(usual - one.posted))).toFixed(1)}`);
  if (compared.some(({ limit }) => limit !== null)) lines.push(`  10 under the limit: within 5 ${share(({ limit }) => limit && limit - 10)}`);
  const worst = [...compared].sort((a, b) => Math.abs(b.exact - b.posted) - Math.abs(a.exact - a.posted)).slice(0, 10);
  return [...lines, ...worst.map((one) => `  ${JSON.stringify(one)}`)].join('\n');
}
