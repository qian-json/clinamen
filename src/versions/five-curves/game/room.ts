import { FIVE, curveAt } from './curves';
import { factsOf, type Five, type Parts } from './five';
import { judge, placeAt, type Round } from './round';
import type { Why } from './explain';
import { fromCurve, listed } from './words';
import { tellHands } from './tell';
import { whyFor } from './why';
import { button, make } from '../page/dom';
import { blink } from '../page/paste';

/** What to argue about before each curve. It asks, and the road answers. */
const TALK = [
  'Call your number when the car can only just be saved.',
  'Same speed, same ice, tighter bend. Sooner than last time, or later?',
  'Much faster now, but on packed snow. Sooner, or later?',
  'Ice again, and a wide bend. Does wide mean easy?',
  'Slow this time, but dark. What will you go by?',
];
const MOST_TEAMS = 6;

const show1 = (v: number): string => `${Math.abs(v).toFixed(1)}`;
const way = (v: number): string => (v === 0 ? 'right on it' : `${show1(v)} s ${v < 0 ? 'early' : 'late'}`);
/** The same for a flag: "1.2 late". */
const short = (v: number): string => (v === 0 ? 'on it' : `${show1(v)} ${v < 0 ? 'early' : 'late'}`);
const mean = (list: number[]): number => list.reduce((a, b) => a + Math.abs(b), 0) / Math.max(1, list.length);

/** One screen, one room. Teams call out, somebody taps their number, and everybody is on the same road at once. */
export function makeRoom({ stage, show, paper, tags, asker, hanger, wall, score }: Parts, five: Five, leave: () => void) {
  let teams = 4, index = 0, live = false, calls = new Map<number, number>(), buttons: HTMLButtonElement[] = [], why: Promise<Why | null>;
  let table: number[][] = [];

  const round = (): Round => five.roundAt(index, 0);
  const facts = () => factsOf(round());

  function begin() {
    live = true;
    index = 0;
    table = [];
    score.show([], -1);
    poster();
    const row = make('div', 'teams');
    for (let n = 2; n <= MOST_TEAMS; n++) row.append(button(String(n), 'team-key', () => { teams = n; ready(); }));
    paper.show({ head: 'How many teams?', extra: row, size: 'tall', links: [{ label: 'Back to one player', run: () => leave() }] });
  }
  function poster() {
    const { curve } = round();
    hanger.hang(curve);
    show.wait(round(), 0);
    stage.hold(false);
    stage.words.say(curve.name, true);
    show.stand();
    why = whyFor(round(), asker);
  }
  function ready() {
    calls = new Map();
    paper.show({ facts: facts(), head: TALK[index], size: 'loud', main: { label: 'Go', run: go } });
  }
  function go() {
    buttons = Array.from({ length: teams }, (_, i) => {
      const key = make('button', 'team-key', String(i + 1));
      key.type = 'button';
      key.setAttribute('aria-label', `Team ${i + 1} calls stop`);
      key.addEventListener('pointerdown', () => call(i));
      return key;
    });
    const row = make('div', 'teams');
    row.append(...buttons);
    paper.show({ facts: facts(), head: '', extra: row, size: 'tall' });
    show.run(round(), false, () => void end());
  }
  function call(team: number) {
    const at = show.clock;
    if (at === null || calls.has(team) || team >= teams) return;
    calls.set(team, at);
    buttons[team].disabled = true;
    tags.add({ s: placeAt(round().drive, at), n: team % 2 ? -2.6 : 3.4, text: String(team + 1), look: 'team' });
    if (calls.size === teams) void end();
  }
  async function end() {
    const mine = round(), at = show.clock ?? mine.leaves ?? 0;
    blink(wall, stage.calm);
    show.freeze();
    paper.show({ facts: facts(), head: '' });
    const truth = await mine.answer;
    if (!truth || !live || mine !== round()) return;
    // A team that never called let it go off the road.
    const judged = Array.from({ length: teams }, (_, i) => judge(mine, truth, calls.get(i) ?? mine.leaves ?? at, !calls.has(i)));
    table.push(judged.map((v) => v.miss));
    // Never calling can't win, however late everybody else was.
    const sizes = judged.map((v) => (v.never ? Infinity : Math.abs(v.miss))), best = Math.min(...sizes), winners = sizes.flatMap((s, i) => (s === best ? [i + 1] : []));
    const whole = judge(mine, truth, at);
    const sky = best === Infinity ? 'Nobody|called it' : winners.length === 1 ? `Team ${winners[0]}|is closest` : `Teams ${listed(winners)}|are closest`, onward = { label: 'Next', run: () => void (show.goBack() || explain()) };
    await show.reveal(truth, whole, {
      sky,
      crowd: judged.map((v) => v.you),
      shown() {
        tags.clear();
        judged.forEach((v, i) => calls.has(i) && tags.add({ s: v.you, n: i % 2 ? -2.6 : 3.4, text: String(i + 1), more: short(v.miss), look: winners.includes(i + 1) ? 'winner' : 'team' }));
        const row = make('div', 'teams');
        judged.forEach((v, i) => {
          const cell = make('p', winners.includes(i + 1) && best < Infinity ? 'team-miss best' : 'team-miss');
          cell.append(make('span', '', `Team ${i + 1}`), make('b', '', v.never ? 'no call' : way(v.miss)));
          row.append(cell);
        });
        paper.show({ facts: facts(), head: `The last chance was ${fromCurve(whole.chance, mine.curve.road.curve.start)}.`, extra: row, size: 'tall', main: onward });
        if (index < FIVE - 1) show.cues.after(2.2, () => hanger.prepare(curveAt(index + 1)));
      },
      back() {
        const made = judged.filter((v) => v.made).length, words = tellHands(mine, whole, index === 0);
        stage.words.say(words.sky);
        paper.show({ head: words.head, body: made === 0 ? 'A moment to react, then steady braking. No team called in time for that.' : `A moment to react, then steady braking. ${made === 1 ? 'One team' : `${made} teams`} called in time for that.`, size: 'loud', main: onward });
      },
    });
  }
  async function explain() {
    const mine = index, reason = await why;
    if (!live || mine !== index) return;
    if (!reason) return next();
    show.explain(reason);
    paper.show({ head: reason.say, size: 'loud', main: { label: index < FIVE - 1 ? 'Next curve' : 'The room', run: next } });
  }
  function next() {
    if (index === FIVE - 1) return finish();
    index++;
    poster();
    ready();
  }

  function finish() {
    const byCurve = table.map(mean), first = mean(byCurve.slice(0, 2)), last = mean(byCurve.slice(-2));
    const totals = Array.from({ length: teams }, (_, i) => mean(table.map((row) => row[i])));
    const top = Math.min(...totals), firsts = totals.flatMap((t, i) => (show1(t) === show1(top) ? [i + 1] : []));
    stage.words.say(firsts.length === 1 ? `Team ${firsts[0]}|was closest` : `Teams ${listed(firsts)}|were closest`);
    tags.clear();
    // One big bar per team, the closest on top. The table behind it is for whoever wants to check.
    const ranks = make('div', 'ranks');
    totals.map((total, i) => ({ total, team: i + 1 })).sort((a, b) => a.total - b.total).forEach(({ total, team }) => {
      const row = make('div', firsts.includes(team) ? 'rank best' : 'rank'), track = make('i'), bar = make('b');
      bar.style.width = `${(total / Math.max(...totals)) * 100}%`;
      track.append(bar);
      row.append(make('b', '', `Team ${team}`), track, make('span', '', `${show1(total)} s off`));
      ranks.append(row);
    });
    const grid = make('table', 'results'), head = make('tr');
    grid.hidden = true;
    head.append(make('th', '', 'Seconds off'), ...table.map((_, i) => make('th', '', curveAt(i).name.replace('|', ' '))), make('th', '', 'Average'));
    grid.append(head);
    totals.forEach((total, i) => {
      const row = make('tr');
      row.append(make('th', '', `Team ${i + 1}`), ...table.map((curve) => make('td', '', show1(curve[i]))), make('td', 'average', show1(total)));
      grid.append(row);
    });
    const more = button('Every number', 'link', () => {
      grid.hidden = !grid.hidden;
      ranks.hidden = !grid.hidden;
      more.textContent = grid.hidden ? 'Every number' : 'Back to the bars';
    });
    const told = `First two curves: ${show1(first)} seconds off. Last two: ${show1(last)}.`;
    const copy = button('Copy the numbers', 'link', () => {
      // Tabs, so it pastes into a spreadsheet. Below zero is early.
      const lines = [['Team', ...table.map((_, i) => curveAt(i).full)], ...totals.map((_, i) => [String(i + 1), ...table.map((curve) => curve[i].toFixed(2))])];
      void navigator.clipboard.writeText(lines.map((l) => l.join('\t')).join('\n')).then(() => (copy.textContent = 'Copied'), () => (copy.textContent = 'Copying didn’t work here'));
    });
    const extra = make('div', 'ranking'), links = make('div', 'choices');
    links.append(more, copy, button('Back to one player', 'link', () => leave()));
    extra.append(ranks, grid, links);
    paper.show({ head: told, extra, size: 'tall', main: { label: 'Play again', run: begin } });
  }

  window.addEventListener('keydown', (e) => {
    const n = Number(e.key);
    if (live && !e.repeat && n >= 1 && n <= MOST_TEAMS) call(n - 1);
  });

  return { begin, stop() { live = false; } };
}
