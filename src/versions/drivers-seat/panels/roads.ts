import { formatSpeed, metresToFeet } from '../../../core/sim';
import {
  builtInCurves, createRoadMap, cutCurve, toRoad, typeAhead, type PickedRoad, type RealCurve, type RoadCurve, type RoadMap,
} from '../../../core/road';
import { firstRoad } from '../roads';
import { openPanel, wirePanel } from './open';

export interface Roads {
  open(): void;
}

/** What someone chose: a real curve, or a made-up one with a radius in metres. */
export type Choice = { curve: RealCurve } | { radius: number };

/** Left out of the list: a city freeway looks nothing like these woods, and one bend is half a mile long. Links to them still work. */
const ELSEWHERE = new Set<string | undefined>(['innerbelt-curve', 'big-bend']);

const MAP_LOOK = {
  land: '#101d16', water: '#0b1a22', wood: '#14251b', road: '#3c5a45', bigRoad: '#56795f', roadEdge: '#0b1410', thinRoad: '#3c5a45',
  text: '#b9dcbf', halo: '#0b1410', hover: '#a8d5ae', route: '#e6f4e8', curve: '#e08a50', chosen: '#ff6b2c', font: '"Overpass Variable", Overpass, sans-serif',
};

/** The sat-nav: real curves that come with the page, a map to find your own, and a curve you can bend yourself. */
export function makeRoads(choose: (choice: Choice) => void): Roads {
  const dialog = document.getElementById('roads') as HTMLDialogElement;
  const find = <T extends Element>(q: string) => dialog.querySelector(q) as T;
  const place = find<HTMLInputElement>('#place'), found = find<HTMLUListElement>('#found'), note = find<HTMLElement>('#picked p'), go = find<HTMLButtonElement>('#picked button');
  const tight = find<HTMLInputElement>('#tight'), bend = find<SVGPathElement>('#made path');
  wirePanel(dialog);
  let map: RoadMap | null = null, mine: RealCurve | null = null, picked: PickedRoad | null = null;

  const take = (choice: Choice) => {
    dialog.close();
    choose(choice);
  };

  find<HTMLUListElement>('#curves').replaceChildren(...builtInCurves.filter(({ id }) => !ELSEWHERE.has(id)).map((curve) => {
    const row = document.createElement('li'), button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = `<svg viewBox="0 0 64 44" aria-hidden="true"><path d="${shapeOf(curve, 64, 44)}" vector-effect="non-scaling-stroke"/></svg><span><b></b><small></small></span>`;
    button.querySelector('b')!.textContent = curve.name;
    button.querySelector('small')!.textContent = curve.speedLimit ? `${curve.place}. Limit ${formatSpeed(curve.speedLimit)}` : curve.place;
    button.addEventListener('click', () => take({ curve }));
    row.append(button);
    return row;
  }));

  const radiusNow = () => 170 * (34 / 170) ** (Number(tight.value) / 100);
  const bendNow = () => bend.setAttribute('d', shapeOfRoad(radiusNow()));
  tight.addEventListener('input', bendNow);
  bendNow();
  find<HTMLFormElement>('#made').addEventListener('submit', (e) => {
    e.preventDefault();
    take({ radius: radiusNow() });
  });

  function offer(curve: RoadCurve | undefined) {
    mine = picked && curve ? cutCurve(picked, curve) : null;
    go.hidden = !mine;
    note.textContent = mine
      ? `${mine.name}. This ${mine.left ? 'left' : 'right'} curve is about ${Math.round(metresToFeet(mine.radius) / 10) * 10} ft in radius.`
      : `No curve to drive near here on ${picked?.name ?? 'this road'}. Try another spot.`;
  }
  go.addEventListener('click', () => { if (mine) take({ curve: mine }); });

  const ahead = typeAhead(
    (places) => {
      found.hidden = false;
      found.replaceChildren(...places.slice(0, 5).map((spot) => {
        const row = document.createElement('li'), button = document.createElement('button');
        button.type = 'button';
        button.append(spot.name, Object.assign(document.createElement('small'), { textContent: spot.detail }));
        button.addEventListener('click', () => {
          found.hidden = true;
          place.value = spot.name;
          map?.goTo(spot, spot.isRoad ? 15.5 : 14);
          note.textContent = 'Tap the road you drive.';
        });
        row.append(button);
        return row;
      }));
      if (!places.length) found.replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Nothing found. Try adding the state.' }));
    },
    (error) => {
      found.hidden = true;
      note.textContent = error.message;
    },
  );
  place.addEventListener('input', () => {
    if (place.value.trim().length < 3) {
      ahead.stop();
      found.hidden = true;
    } else ahead.input(place.value);
  });
  place.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && !found.hidden) {
      e.preventDefault();
      found.querySelector('button')?.focus();
    }
  });
  const [closer, farther] = dialog.querySelectorAll<HTMLButtonElement>('#zoom button');
  closer.addEventListener('click', () => map?.zoomBy(1));
  farther.addEventListener('click', () => map?.zoomBy(-1));

  return {
    open() {
      openPanel(dialog);
      // The map only asks for tiles once someone wants to see it.
      map ??= createRoadMap(find<HTMLElement>('#map'), {
        centre: { lat: 46.7789, lon: -92.1211 },
        zoom: 13.5,
        look: MAP_LOOK,
        onRoad(road, curve) {
          picked = road;
          offer(curve);
        },
        onCurve: offer,
        onBusy(busy) {
          if (busy) {
            go.hidden = true;
            note.textContent = 'Following the road.';
          }
        },
        onTrouble(error) {
          go.hidden = true;
          note.textContent = error.message;
        },
      });
      if (!note.textContent) note.textContent = 'Tap any road to find its worst curve.';
    },
  };
}

/** A curve as a small drawing, the way you'd drive it: in from below. */
function shapeOf(curve: RealCurve, wide: number, high: number): string {
  const road = toRoad(curve), from = Math.max(0, curve.start - 70), to = Math.min(road.n - 1, curve.end + 60), psi = road.psi[Math.round(from)];
  return fit(Array.from({ length: 48 }, (_, i) => {
    const k = Math.round(from + ((to - from) * i) / 47);
    return [road.x[k] * Math.sin(psi) - road.y[k] * Math.cos(psi), -(road.x[k] * Math.cos(psi) + road.y[k] * Math.sin(psi))];
  }), wide, high);
}

function shapeOfRoad(radius: number): string {
  const road = firstRoad(radius), { start, end } = road.curve;
  // Always the same scale, so a tight curve really looks tighter.
  const points: string[] = [];
  for (let s = start - 80; s < end + 40; s += 3) points.push(`${(6 + (road.x[s] - road.x[start - 80]) * 0.36).toFixed(1)} ${(50 - (road.y[s] - road.y[start - 80]) * 0.36).toFixed(1)}`);
  return `M${points.join('L')}`;
}

function fit(points: number[][], wide: number, high: number): string {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min((wide - 10) / (x1 - x0 || 1), (high - 10) / (y1 - y0 || 1));
  return `M${points.map(([x, y]) => `${(wide / 2 + (x - (x0 + x1) / 2) * k).toFixed(1)} ${(high / 2 + (y - (y0 + y1) / 2) * k).toFixed(1)}`).join('L')}`;
}
