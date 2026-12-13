import type { Road } from '../../core/sim';
import { beforeCurve } from './words';

/** Something the trip screen can say. */
export interface Message {
  say: string;
  more?: string;
  acts?: Act[];
  /** One number that matters, set large. */
  big?: boolean;
  /** A slider for time, from 0 to 1, when time can be pulled about. */
  time?: boolean;
  plan?: Plan;
  /** The road ahead, drawn live like a sat-nav would. */
  ahead?: boolean;
  /** It changes all the time, so a screen reader shouldn't read every version out. */
  quiet?: boolean;
}

export interface Act {
  label: string;
  main?: boolean;
  run(): void;
}

/** What's drawn on the little map: distances along the road, in metres. */
export interface Plan {
  road: Road;
  last: number | null;
  hopeless: number | null;
  brakes: number | null;
  guess: number | null;
  friend?: { s: number; name: string } | null;
}

export interface Unit {
  element: HTMLElement;
  show(message: Message): void;
  /** Moves the time slider without telling anyone. */
  time(share: number, words: string): void;
  /** Where the car is, for the road ahead. */
  ahead(road: Road, at: { x: number; y: number; psi: number }): void;
}

const get = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;

export function makeUnit(onTime: (share: number) => void): Unit {
  const words = get<HTMLElement>('words'), say = get<HTMLElement>('say'), more = get<HTMLElement>('more'), acts = get<HTMLElement>('acts');
  const time = get<HTMLInputElement>('time'), plan = get<SVGSVGElement>('plan'), ahead = get<SVGSVGElement>('ahead');
  const way = ahead.querySelector('path')!;
  let drawn: Road | null = null;
  let labels = '', current: Act[] = [];
  const put = (element: HTMLElement, text: string) => { if (element.textContent !== text) element.textContent = text; };

  time.addEventListener('input', () => onTime(Number(time.value) / 1000));

  return {
    element: get('unit'),
    show(message) {
      words.setAttribute('aria-live', message.quiet ? 'off' : 'polite');
      words.classList.toggle('big', !!message.big);
      put(say, message.say);
      put(more, message.more ?? '');
      time.hidden = !message.time;
      plan.toggleAttribute('hidden', !message.plan);
      ahead.toggleAttribute('hidden', !message.ahead);
      if (message.plan) drawPlan(plan, message.plan);
      current = message.acts ?? [];
      const next = current.map((act) => act.label + !!act.main).join('|');
      if (next === labels) return;
      labels = next;
      acts.replaceChildren(...current.map((act, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = act.label;
        if (act.main) button.className = 'main';
        button.addEventListener('click', () => current[i]?.run());
        return button;
      }));
    },
    time(share, words) {
      time.value = String(Math.round(share * 1000));
      time.style.setProperty('--at', `${share * 100}%`);
      time.setAttribute('aria-valuetext', words);
    },
    ahead(road, { x, y, psi }) {
      if (ahead.hasAttribute('hidden')) return;
      if (drawn !== road) {
        drawn = road;
        const points: string[] = [];
        for (let i = 0; i < road.n; i += 4) points.push(`${road.x[i].toFixed(1)} ${(-road.y[i]).toFixed(1)}`);
        way.setAttribute('d', `M${points.join('L')}`);
      }
      way.setAttribute('transform', `translate(34 56) scale(1.1) rotate(${((psi * 180) / Math.PI).toFixed(2)}) translate(${(-x).toFixed(2)} ${y.toFixed(2)})`);
    },
  };
}

/** The map's size, and the room the words "Just braking" need, in its own units. */
const WIDE = 312, HIGH = 52, WORDS = 80;

/** The last stretch before the curve from above, with everyone's marks on it. Distances along it are to scale, and a big bend gets flattened to fit. */
function drawPlan(svg: SVGSVGElement, { road, last, hopeless, brakes, guess, friend }: Plan) {
  const { start, radius } = road.curve;
  const marks = [last, hopeless, brakes, guess, friend?.s ?? null].filter((s): s is number => s !== null);
  // When everything happens inside the curve, the map leaves the straight part out.
  const first = marks.length && Math.min(...marks) > start + 15 ? Math.min(...marks) : Math.min(start - 25, ...marks), reach = Math.max(25, start - first);
  const to = Math.max(start + Math.min(radius * 0.5, reach * 0.22 + 14), ...marks.map((s) => s + 8)), room = (WORDS - 4) / (WIDE - 8);
  const from = Math.max(0, Math.min(first - reach * 0.16 - 4, brakes === null ? Infinity : (brakes - room * to) / (1 - room)));
  const middle = Math.max(start, from), psi = road.psi[Math.round(middle / road.ds)], c = Math.cos(psi), q = Math.sin(psi);
  const at = (s: number): [number, number] => {
    const i = Math.max(0, Math.min(road.n - 1, Math.round(s / road.ds))), x = road.x[i], y = road.y[i];
    return [x * c + y * q, x * q - y * c];
  };
  const line: [number, number][] = [];
  for (let s = from; s <= to; s += 1) line.push(at(s));
  const xs = line.map((p) => p[0]), ys = line.map((p) => p[1]);
  const [left, right, top, low] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // The straight part with the marks runs through the middle, so their names have room. Only the curve leaves it.
  const level = at(middle)[1], k = (WIDE - 8) / (right - left), tall = Math.min(k, 20 / Math.max(1, level - top, low - level));
  const place = ([x, y]: [number, number]): [number, number] => [4 + (x - left) * k, HIGH / 2 + (y - level) * tall];
  const path = (a: number, b: number) => {
    const points: string[] = [];
    for (let s = a; s <= b + 0.01; s += Math.max(0.5, (b - a) / 60)) points.push(place(at(s)).map((v) => v.toFixed(1)).join(' '));
    return `M${points.join('L')}`;
  };
  const tick = (s: number, colour: string, words: string, above: boolean, side?: string) => {
    const [x, y] = place(at(s)), anchor = x > WIDE - 60 ? 'end' : side ?? (x < 60 ? 'start' : 'middle');
    return `<path d="M${x.toFixed(1)} ${(y - 9).toFixed(1)}v18" stroke="${colour}" stroke-width="3.5"/>`
      + (words ? `<text x="${x.toFixed(1)}" y="${(above ? y - 14 : y + 22).toFixed(1)}" text-anchor="${anchor}" fill="${colour}"></text>` : '');
  };
  const labels: string[] = [];
  let out = `<path d="${path(from, to)}" fill="none" stroke="#35523d" stroke-width="7" stroke-linecap="round"/>`;
  if (last !== null && hopeless !== null && hopeless > last) out += `<path d="${path(last, hopeless)}" fill="none" stroke="#ffb27a" stroke-width="7"/>`;
  if (hopeless !== null) out += tick(hopeless, '#ff6a52', '', true);
  const x = (s: number) => place(at(s))[0];
  // The two signs stand close together, so their names lean away from each other.
  if (brakes !== null) { const fits = x(brakes) > WORDS - 8; out += tick(brakes, '#ffc31f', fits ? 'x' : '', true, 'end'); if (fits) labels.push('Just braking'); }
  if (last !== null) { out += tick(last, '#ffe2b4', 'x', true, brakes === null ? undefined : 'start'); labels.push('Last chance'); }
  if (guess !== null) { out += tick(guess, '#ff8a4c', 'x', false); labels.push('You'); }
  if (friend) { out += tick(friend.s, '#9ac6ff', 'x', guess === null || Math.abs(x(friend.s) - x(guess)) > 40 ? false : true); labels.push(friend.name); }
  svg.setAttribute('viewBox', `0 0 ${WIDE} ${HIGH}`);
  svg.innerHTML = out;
  // Names can come from a stranger's link, so they only ever go in as text.
  svg.querySelectorAll('text').forEach((text, i) => { text.textContent = labels[i]; });
  svg.setAttribute('aria-label', last === null ? 'The road from above' : `The road from above. The last chance is ${beforeCurve(start - last)}.`);
}
