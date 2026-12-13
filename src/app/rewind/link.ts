/**
 * A link for a friend: the road, the speed, the ice, and where this person planted their sign. It all sits
 * after the #, so no server ever sees it. Real roads use the shared code. The curve this page makes itself
 * is only a size, so its link is a few plain numbers.
 */
import type { Road, Setup } from '../../core/sim';
import { builtInCurve, decodeShare, encodeShare, LONGEST_FIRST_NAME, tidyName, toRoad, type RealCurve } from '../../core/road';
import type { Friend } from './copy';
import type { Night } from './night';
import { madeRoad } from './tuning';

export interface Sent {
  road: Road;
  setup: Setup;
  place: RealCurve | null;
  friend: Friend | null;
}

/** Null for no link, or a damaged one. */
export function readLink(code: string): Sent | null {
  if (!code) return null;
  const numbers = new URLSearchParams(code);
  if (numbers.has('curve')) return readMade(numbers);
  const sent = decodeShare(code), place = typeof sent?.road === 'string' ? builtInCurve(sent.road) : sent?.road;
  if (!sent || !place) return null;
  const road = toRoad(place);
  return { road, place, setup: { speed: sent.speed, grip: sent.grip }, friend: signed(road, sent.guess, sent.from) };
}

function readMade(from: URLSearchParams): Sent | null {
  const read = (name: string, least: number, most: number) => {
    const value = Number.parseFloat(from.get(name) ?? '');
    return value >= least && value <= most ? value : null;
  };
  const radius = read('curve', 30, 200), speed = read('speed', 5, 32), grip = read('grip', 0.05, 0.9);
  if (radius === null || speed === null || grip === null) return null;
  const road = madeRoad(radius);
  return { road, place: null, setup: { speed, grip }, friend: signed(road, read('sign', -150, 300) ?? undefined, from.get('from') ?? '') };
}

const signed = (road: Road, before: number | undefined, name = ''): Friend | null =>
  before === undefined ? null : { name: tidyName(name, LONGEST_FIRST_NAME), s: road.curve.start - before };

/** The address to send. `place` can carry a new name for the road. */
export function linkTo({ night, guess }: { night: Night; guess: number | null }, from = '', place = night.place): string {
  const { road, setup: { speed, grip } } = night, before = guess === null ? null : road.curve.start - guess;
  let code: string;
  if (place) {
    code = encodeShare({
      // A road that comes with the page only needs its name. A renamed one travels whole.
      road: place.id && place.name === night.place?.name ? place.id : place,
      speed, grip, ...(before === null ? {} : { guess: before }), ...(from ? { from } : {}),
    });
  } else {
    const numbers = new URLSearchParams({ curve: road.curve.radius.toFixed(1), speed: speed.toFixed(2), grip: grip.toFixed(3) });
    if (before !== null) numbers.set('sign', before.toFixed(1));
    if (from) numbers.set('from', from);
    code = numbers.toString();
  }
  return `${location.href.split('#')[0]}#${code}`;
}

/** Hands the link to the phone's own share sheet, or copies it. Says what happened. */
export async function sendLink(about: { night: Night; guess: number | null }, from = '', place = about.night.place): Promise<string> {
  const url = linkTo(about, from, place);
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: 'Already crashed', text: 'I put my sign where I think the last chance was. Where would you?', url });
      return 'Sent';
    } catch (error) {
      if ((error as Error).name === 'AbortError') return 'Not sent';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'Link copied';
  } catch {
    prompt('Copy this link', url);
    return 'Here it is';
  }
}
