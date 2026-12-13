/** Curves as a list, each with its own sign: one road's in the order you'd meet them, or a town's with the worst first. */
import { trapSvg, shapeOf } from '../map/traps';
import { button, el, icon } from '../ui/dom';
import { iceName } from '../ui/controls';
import * as say from '../units';
import { gap, type Meeting, type WholeRoad } from './wholeRoad';
import type { Place } from './around';

export interface RoutePanelOptions {
  onPick(meeting: Meeting): void;
  onFlip(): void;
  onWalk(walking: boolean): void;
  onClose(): void;
  onHover(meeting: Meeting | null): void;
}

/** What the list is of. */
export type Listed = { road: WholeRoad; forward: boolean } | { town: Place };

export interface RoutePanel {
  readonly element: HTMLElement;
  show(of: Listed, list: readonly Meeting[], speed: number, grip: number): void;
  /** Marks the curve the walk has reached. */
  reach(meeting: Meeting | null): void;
  walking(on: boolean): void;
  open(open: boolean): void;
  readonly isOpen: boolean;
}

/** "north", "south-east" and so on, from one end of the road to the other. */
function heading(road: WholeRoad, forward: boolean): string {
  const [a, b] = [road.path[0], road.path[road.path.length - 1]];
  const [from, to] = forward ? [a, b] : [b, a];
  const angle = Math.atan2((to.lon - from.lon) * Math.cos((from.lat * Math.PI) / 180), to.lat - from.lat);
  return ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round((angle / Math.PI) * 4 + 8) % 8];
}

const titleOf = (of: Listed) => ('town' in of ? `Around ${of.town.name}` : of.road.name);

/** Where a curve is, in the words that suit the list. */
const whereIs = (of: Listed, m: Meeting) => ('town' in of ? `${say.far(gap(of.town, m.curve.at))} away` : `${say.far(m.at)} in`);

const iceWords = (grip: number) => `${iceName(grip).toLowerCase()} (grip ${grip.toFixed(2)})`;

export function createRoutePanel(options: RoutePanelOptions): RoutePanel {
  const title = el('h2');
  const about = el('p');
  const flip = button('', 'plain', () => options.onFlip());
  flip.append(icon('flip'), 'Other way');
  const walk = button('', 'main', () => options.onWalk(!isWalking));
  walk.append(icon('play'), 'Walk the road');
  const list = el('ol', 'strip');
  const note = el('p', 'route-note');
  const scroller = el('div', 'strip-scroll', list, note);
  const element = el('aside', { class: 'route', 'aria-label': 'Curves' },
    el('div', 'route-head', title, button(icon('close'), 'round', () => options.onClose(), 'Close the list')),
    about, el('div', 'route-tools', walk, flip, button('Print', 'plain', () => print())), scroller);
  element.inert = true;
  const rows = new Map<Meeting['curve'], HTMLElement>();
  let latest = new Map<Meeting['curve'], Meeting>();
  let shown: { of: Listed; list: readonly Meeting[]; speed: number; grip: number } | null = null;
  let isWalking = false;
  const printed = el('div', { class: 'print print-list', 'aria-hidden': 'true' });

  function rowFor(meeting: Meeting): HTMLElement {
    let row = rows.get(meeting.curve);
    if (row) return row;
    const { curve } = meeting;
    const press = el('button', { type: 'button', class: 'strip-row' }, el('span', 'strip-sign'), el('span', 'strip-text', el('b'), ' ', el('span')));
    press.querySelector('.strip-sign')!.innerHTML = trapSvg(shapeOf(meeting));
    press.addEventListener('click', () => options.onPick(latest.get(curve)!));
    press.addEventListener('pointerenter', () => options.onHover(latest.get(curve) ?? null));
    press.addEventListener('pointerleave', () => options.onHover(null));
    row = el('li', '', press);
    rows.set(curve, row);
    return row;
  }

  /** One row for each road in a town, with its worst curve. A road's own list has them all. */
  const listed = (of: Listed, all: readonly Meeting[]) =>
    ('town' in of ? all.filter((m, i) => all.findIndex((other) => other.road.name === m.road.name) === i) : all);

  function print(): void {
    if (!shown) return;
    const { of, list: all, speed, grip } = shown;
    const table = el('table', '', el('tbody'));
    for (const m of listed(of, all).filter((one) => one.need > 0)) {
      const sign = el('td', 'print-sign');
      sign.innerHTML = trapSvg(shapeOf(m));
      table.tBodies[0].append(el('tr', '', sign,
        ...('town' in of ? [el('td', '', m.road.name)] : []), el('td', '', whereIs(of, m)), el('td', '', m.curve.left ? 'Left' : 'Right'),
        el('td', '', `Start braking about ${say.distance(m.need)} before`), el('td', '', `Down to about ${say.speed(m.limit)}`)));
    }
    document.querySelectorAll('.print').forEach((other) => other.replaceChildren());
    printed.replaceChildren(el('h1', '', 'town' in of ? titleOf(of) : `${titleOf(of)}, heading ${heading(of.road, of.forward)}`),
      el('p', '', `Curves that ask for braking at ${say.speed(speed)} on ${iceWords(grip)}. By hand formula, with 1.5 seconds to react. Real ice can be better or worse. Road shape © OpenStreetMap contributors.`), table);
    document.body.append(printed);
    window.print();
  }

  return {
    element,
    get isOpen() {
      return element.classList.contains('open');
    },
    open(open) {
      element.classList.toggle('open', open);
      element.inert = !open;
    },
    walking(on) {
      isWalking = on;
      walk.replaceChildren(icon(on ? 'stop' : 'play'), on ? 'Stop' : 'Walk the road');
    },
    reach(meeting) {
      for (const [curve, row] of rows) {
        const here = curve === meeting?.curve;
        if (here === row.classList.contains('here')) continue;
        row.classList.toggle('here', here);
        if (here) scroller.scrollTo({ top: row.offsetTop - scroller.clientHeight / 2 + row.offsetHeight / 2, behavior: 'smooth' });
      }
    },
    show(of, all, speed, grip) {
      shown = { of, list: all, speed, grip };
      const shownNow = listed(of, all);
      latest = new Map(shownNow.map((m) => [m.curve, m]));
      element.classList.toggle('town', 'town' in of);
      title.textContent = titleOf(of);
      const hard = all.filter((m) => m.need > 0).length;
      about.textContent = 'town' in of
        ? `${shownNow.length} roads and the worst curve on each. The ones where braking has to start earliest come first.`
        : `${all.length} curves in ${say.far(of.road.length)}, heading ${heading(of.road, of.forward)}. ${hard} of them won't hold at ${say.speed(speed)} on ${iceName(grip).toLowerCase()}.`;
      note.textContent = `Distances here are by hand formula, for ${iceWords(grip)}, with 1.5 seconds to react. ${'town' in of ? 'They go by your speed, or by how fast people usually drive that kind of road if that\'s slower.' : 'They go by your speed, or by how fast you can be going after the curve before.'} Open a curve for the full answer.`;
      const order = shownNow.map((m) => rowFor(m));
      if (order.length !== list.children.length || order.some((row, i) => row !== list.children[i])) list.replaceChildren(...order);
      for (const curve of rows.keys()) if (!latest.has(curve)) rows.delete(curve);
      for (const m of shownNow) {
        const row = rows.get(m.curve)!;
        row.classList.toggle('holds', m.need <= 0);
        const text = row.querySelector('.strip-text')!;
        text.firstElementChild!.textContent = 'town' in of ? m.road.name : `${m.curve.left ? 'Left' : 'Right'}, ${whereIs(of, m)}`;
        const braking = m.need > 0 ? `Start braking about ${say.distance(m.need)} before, down to about ${say.speed(m.limit)}` : `Holds at ${say.speed(m.arrival)}`;
        text.lastElementChild!.textContent = 'town' in of && m.need > 0 ? `${whereIs(of, m)}. At ${say.speed(m.arrival)}, start braking about ${say.distance(m.need)} before` : braking;
      }
    },
  };
}
