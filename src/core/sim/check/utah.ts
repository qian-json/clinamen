/** Signs from the survey of Utah's road agency, on the road and the curve the site itself finds there. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { flatGrid } from '../../road/geo';
import { RoadError } from '../../road/net';
import { pickRoad, type PickedRoad } from '../../road/pick';
import { Random } from '../random';
import { isSpeed, ourSign, signsFor, type Compared, type Source } from './compare';

const SURVEY = 'https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Sign_Faces/FeatureServer/0/query';
const DRAWN = 200;
/** Metres. How far from the sign the road can be, and how near is too near to tell the side. */
const WITHIN = 30;
const SIDE = 2;
/** Where the curve may begin, in metres after the sign. */
const FROM = -30;
const TO = 250;

interface Face {
  OBJECTID: number;
  ASSMBLY_ID: string;
  ROUTE: string;
  MUTCD: string;
  LEGEND: string | null;
  BEG_LAT: number;
  BEG_LONG: number;
}

interface Sign extends Face {
  left: boolean;
}

/** All the signs we drew, with our own speed for each. Keeps the survey in `folder`. */
export async function surveyed(folder: string): Promise<Source> {
  const dropped: Record<string, number> = {};
  const compared: Compared[] = [];
  const faces = await survey(`${folder}/utah.json`);
  const signs = single(faces);
  const random = new Random(2026);
  const picked = signs.map((sign) => ({ sign, order: random.next() })).sort((a, b) => a.order - b.order).slice(0, DRAWN);
  for (const { sign } of picked) {
    const result = await judge(sign);
    if (typeof result === 'string') dropped[result] = (dropped[result] ?? 0) + 1;
    else compared.push(result);
  }
  return { found: faces.filter(({ MUTCD }) => MUTCD === 'W13-1P').length, drawn: picked.length, dropped, compared };
}

/** Every speed plate and every arrow for turns and curves, 2,000 at a time, as many as the server gives at once. */
async function survey(file: string): Promise<Face[]> {
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const faces: Face[] = [];
  for (let more = true; more; ) {
    const question = new URLSearchParams({
      f: 'json', where: "MUTCD = 'W13-1P' OR MUTCD LIKE 'W1-%'", outFields: 'OBJECTID,ASSMBLY_ID,ROUTE,MUTCD,LEGEND,BEG_LAT,BEG_LONG',
      returnGeometry: 'false', orderByFields: 'OBJECTID', resultOffset: String(faces.length), resultRecordCount: '2000',
    });
    const reply: { features: { attributes: Face }[]; exceededTransferLimit?: boolean } = await (await fetch(`${SURVEY}?${question}`)).json();
    faces.push(...reply.features.map(({ attributes }) => attributes));
    more = !!reply.exceededTransferLimit;
  }
  writeFileSync(file, JSON.stringify(faces));
  return faces;
}

/** Posts with one speed plate and one arrow, for a single turn or curve to one side. */
function single(faces: readonly Face[]): Sign[] {
  const posts = new Map<string, Face[]>();
  for (const face of faces) posts.set(face.ASSMBLY_ID, [...(posts.get(face.ASSMBLY_ID) ?? []), face]);
  return [...posts.values()].flatMap((post) => {
    const plate = post.find(({ MUTCD }) => MUTCD === 'W13-1P');
    const arrow = post.find(({ MUTCD }) => /^W1-[12][LR]$/.test(MUTCD));
    return plate && arrow && post.length === 2 ? [{ ...plate, left: arrow.MUTCD.endsWith('L') }] : [];
  });
}

/** The curve the sign is about and our speed for it, or why it's dropped. */
async function judge(sign: Sign): Promise<Compared | string> {
  const posted = speedOn(sign);
  if (!isSpeed(posted)) return '1 not a whole 5 mph from 10 to 60';
  const road = await pickRoad(sign.BEG_LAT, sign.BEG_LONG, { within: WITHIN }).catch((error: unknown) => {
    // No road there is an answer. No network isn't, and must not pass for one.
    if (error instanceof RoadError && error.reason === 'nothing') return null;
    throw error;
  });
  if (!road || road.oneWay || road.kind === 'motorway' || road.kind === 'service') return '2 no normal two-way road there';
  const { along, right } = beside(road, sign);
  if (Math.abs(right) < SIDE) return '3 too close to the line to tell the side';
  const forward = right > 0;
  const here = forward ? along : road.length - along;
  const curves = road.curves.filter((curve) => curve.forward === forward && curve.left === sign.left && curve.start >= here + FROM && curve.start <= here + TO);
  if (!curves.length) return '4 the site finds no such curve';
  const worst = curves.reduce((a, b) => (ourSign(b, 'dry') < ourSign(a, 'dry') ? b : a));
  return {
    place: `UT ${Number.parseInt(sign.ROUTE, 10)}`,
    id: `sign ${sign.OBJECTID}`,
    at: [Number(worst.at.lat.toFixed(5)), Number(worst.at.lon.toFixed(5))],
    posted,
    limit: null,
    ...signsFor(worst),
  };
}

const speedOn = ({ LEGEND }: Face): number | null => {
  const numbers = LEGEND?.match(/\d+/g);
  return numbers?.length === 1 ? Number(numbers[0]) : null;
};

/** How far along the road's line the sign is, and how far to the right of it, in metres. */
function beside({ line, at }: PickedRoad, { BEG_LAT, BEG_LONG }: Face): { along: number; right: number } {
  const { x, y } = flatGrid(at).toMetres({ lat: BEG_LAT, lon: BEG_LONG });
  let [nearest, i] = [Infinity, 0];
  line.x.forEach((lineX, k) => {
    const away = Math.hypot(x - lineX, y - line.y[k]);
    if (away < nearest) [nearest, i] = [away, k];
  });
  return { along: i * line.ds, right: (x - line.x[i]) * Math.sin(line.psi[i]) - (y - line.y[i]) * Math.cos(line.psi[i]) };
}
