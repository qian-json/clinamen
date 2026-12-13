import { make } from './dom';

/** Five small columns: how far off each press was. They get shorter as the eye gets better. */
export function makeScore(holder: HTMLElement, count: number) {
  const MOST = 3.2;
  return {
    /** Nothing at all when `now` is below zero. */
    show(misses: number[], now: number) {
      if (now < 0) return holder.replaceChildren();
      holder.replaceChildren(...Array.from({ length: count }, (_, i) => {
        const cell = make('i', i === now ? 'now' : ''), miss = misses[i];
        if (miss === undefined) return cell;
        const bar = make('b', miss < 0 ? 'early' : 'late');
        bar.style.height = `${Math.max(7, (Math.min(MOST, Math.abs(miss)) / MOST) * 100)}%`;
        cell.append(bar);
        return cell;
      }));
      const told = misses.map((m, i) => `Curve ${i + 1}: ${m === 0 ? 'right on it' : `${Math.abs(m).toFixed(1)} seconds ${m < 0 ? 'early' : 'late'}`}`);
      holder.setAttribute('aria-label', told.length ? told.join('. ') : 'No misses yet');
    },
  };
}
