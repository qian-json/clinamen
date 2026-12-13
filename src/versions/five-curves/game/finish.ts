import { setOf } from './curves';
import type { Press } from './five';
import type { Known } from './habits';
import { average, handsLine, headline, lesson, type Result } from './lessons';
import { writingOn } from './raise';
import { writeDare, type Dare } from './share';
import { shortDistance } from './words';
import { button, find, make } from '../page/dom';
import { download, resultPoster, send } from '../page/keep';
import type { Paper } from '../page/paper';
import { drawStrips, stripOf, type Strip } from '../page/strips';

interface Ways {
  paper: Paper;
  again(set: number): void;
  ownRoad(): void;
}

/** The ending: five strips of road with your five cars on them, and what they say about your eye. */
export function makeFinish({ paper, again, ownRoad }: Ways) {
  const board = find<HTMLCanvasElement>('#strips'), pen = board.getContext('2d')!;
  let strips: Strip[] = [], shown = 0, asked = 0, name = '', friend = '';

  function draw() {
    const { clientWidth: w, clientHeight: h } = board, ratio = Math.min(2.5, devicePixelRatio || 1);
    if (!w || !h) return;
    if (board.width !== Math.round(w * ratio) || board.height !== Math.round(h * ratio)) {
      board.width = Math.round(w * ratio);
      board.height = Math.round(h * ratio);
    }
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    const head = 46;
    pen.fillStyle = strips[0].curve.poster.colours.sky;
    pen.fillRect(0, 0, w, head);
    drawStrips(pen, 0, head, w, h - head, strips, shown, friend);
  }
  function play() {
    let last = performance.now();
    const step = (now: number) => {
      shown = Math.min(2, shown + ((now - last) / 1000) * 0.85);
      last = now;
      draw();
      if (shown < 2 && !board.hidden) asked = requestAnimationFrame(step);
    };
    cancelAnimationFrame(asked);
    asked = requestAnimationFrame(step);
  }
  new ResizeObserver(() => !board.hidden && draw()).observe(board);

  return {
    hide() {
      cancelAnimationFrame(asked);
      board.hidden = true;
    },
    /** `first` is how the first five went, when these are the second. */
    show(presses: Press[], set: number, known: Known[], dare: Dare | null, first?: Press[]) {
      const results: Result[] = known.map(({ round: { curve } }, i) => ({ ...presses[i], id: curve.id, name: curve.name.replace('|', ' ') })), misses = presses.map((p) => p.miss);
      const asks = known[0].round.curve.asks, told = headline(results), { wrong, look } = lesson(results, asks);
      strips = known.map((one, i) => stripOf(one, misses[i], dare?.misses[i]));
      friend = dare ? dare.from || 'your friend' : '';
      board.hidden = false;
      const { sky, inks } = strips[0].curve.poster.colours;
      document.documentElement.style.setProperty('--sky-text', writingOn(sky, inks.dark));
      board.setAttribute('role', 'img');
      board.setAttribute('aria-label', results.map((r) => `${r.name}: ${r.miss === 0 ? 'right on it' : `${Math.abs(r.miss).toFixed(1)} seconds ${r.miss < 0 ? 'early' : 'late'}`}`).join('. '));
      shown = matchMedia('(prefers-reduced-motion: reduce)').matches ? 2 : 0;
      play();

      const extra = make('div', 'ending'), status = make('p', 'status');
      status.setAttribute('role', 'status');
      const input = make('input', 'name');
      input.placeholder = 'Your first name';
      input.setAttribute('aria-label', 'Your first name, if you want it in the link');
      input.maxLength = 20;
      input.autocomplete = 'off';
      input.value = name;
      input.addEventListener('input', () => (name = input.value));
      const sum = (list: number[]) => list.reduce((a, b) => a + Math.abs(b), 0);
      const beaten = dare ? sum(misses) < sum(dare.misses) : null;
      const title = beaten === null ? told : beaten ? `You beat ${friend}. ${told}` : `${friend[0].toUpperCase() + friend.slice(1)} was closer. ${told}`;

      const text = make('div', 'lesson');
      text.append(make('p', 'look', handsLine(results, set === 0 ? undefined : first)), make('p', 'more', `${wrong} ${look}`));
      const links = make('div', 'choices');
      // After the first five the game goes on. After the second, it's time to send them to somebody.
      const onward = { label: asks === 'last' ? 'Now your hands' : 'The other five', run: () => again((set + 1) % setOf()) }, pass = { label: 'Send these', run: () => void sendIt() };
      const [main, second] = asks === 'last' ? [onward, pass] : [pass, onward];
      links.append(
        button(second.label, 'link', second.run),
        button('Your own road', 'link', ownRoad),
        button('Save the picture', 'link', () => void resultPoster(strips, told, friend).then((blob) => download(blob, 'five-curves.png'))),
        button('Same five again', 'link', () => again(set)),
      );
      extra.append(text, links, status);
      const sendIt = async () => {
        const url = new URL(location.href);
        url.hash = writeDare({ from: name, misses, set });
        // The farthest one, without its name: it makes the point and gives nothing away.
        const { hands } = strips.reduce((a, b) => (b.hands > a.hands ? b : a));
        const said = await send(`Five real curves, one press each. I was ${average(results).toFixed(1)} seconds off on average. On one of them you have to start slowing ${shortDistance(hands)} before the bend. Your turn:`, url.href);
        status.textContent = { shared: 'Sent.', copied: 'Link copied. Paste it to a friend and they get the same five, with your car next to theirs.', failed: 'Copying didn’t work here. The link is in the address bar now.', stopped: '' }[said];
        if (said === 'failed') history.replaceState(null, '', url);
      };
      paper.show({ head: title, extra, size: 'tall', main });
      text.append(input);
    },
  };
}
export type Finish = ReturnType<typeof makeFinish>;
