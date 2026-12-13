/** Choosing a road: one of the real curves that come with the page, one you make up, or your own from a map. */
import { builtInCurves, createRoadMap, cutCurve, RoadError, typeAhead, wasStopped, type PickedRoad, type Place, type RealCurve, type RoadCurve, type RoadMap } from '../../../core/road';
import { shortDistance } from '../game/words';
import { button, find, make } from './dom';

export function openFinder(sheet: HTMLDialogElement, done: (curve: RealCurve | 'made up') => void): void {
  sheet.className = 'finder';
  sheet.innerHTML = `
    <form class="bar"><h2>Find your road</h2><input type="search" placeholder="Town or street" aria-label="Town or street" autocomplete="off" enterkeyhint="search"><button type="button" class="link shut">Close</button></form>
    <div class="map"><ul class="found"></ul><div class="zoom"><button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">&minus;</button></div></div>
    <div class="below"><p role="status">Search for your town, then tap a road with a curve in it.</p><button type="button" class="block use" hidden>Use this curve</button></div>
    <div class="ready"><p>No map needed:</p><div class="names"></div></div>`;
  const input = find<HTMLInputElement>('input', sheet), list = find('.found', sheet), status = find('[role=status]', sheet), use = find<HTMLButtonElement>('.use', sheet), box = find('.map', sheet);
  let road: PickedRoad | null = null, curve: RoadCurve | null = null, map: RoadMap | null = null;

  const choose = (picked: PickedRoad, next: RoadCurve | undefined) => {
    road = picked;
    curve = next ?? null;
    use.hidden = !curve;
    status.textContent = curve
      ? `${picked.name}, a curve with a radius of about ${shortDistance(curve.radius)}. Tap another marked curve to change it.`
      : `We didn’t find a curve to drive near here on ${picked.name}. Try another spot.`;
  };
  const ahead = typeAhead(show, (error) => void (status.textContent = error.message));
  function show(places: readonly Place[]) {
    list.replaceChildren(...places.slice(0, 6).map((spot) => {
      const item = make('li'), pick = button(spot.name, '', () => {
        list.replaceChildren();
        input.value = spot.name;
        map?.goTo(spot, spot.isRoad ? 16 : 14.5);
        if (spot.isRoad) void map?.pickAt(spot);
        map?.canvas.focus({ preventScroll: true });
      });
      pick.append(make('small', '', spot.detail));
      item.append(pick);
      return item;
    }));
    if (input.value.trim() && !places.length) status.textContent = 'Nothing by that name. Try the town on its own.';
  }
  input.addEventListener('input', () => (input.value.trim() ? ahead.input(input.value) : list.replaceChildren()));
  find('form', sheet).addEventListener('submit', (e) => {
    e.preventDefault();
    list.querySelector('button')?.click();
  });

  const tidy = () => {
    ahead.stop();
    map?.dispose();
    map = null;
    sheet.replaceChildren();
  };
  sheet.addEventListener('close', tidy, { once: true });
  const finish = (chosen: RealCurve | 'made up') => {
    sheet.close();
    done(chosen);
  };
  find('.shut', sheet).addEventListener('click', () => sheet.close());
  find('.names', sheet).append(button('Make one up', 'pick', () => finish('made up')), ...builtInCurves.map((c) => button(c.name.split(',')[0], 'pick', () => finish(c))));
  use.addEventListener('click', () => {
    if (!road || !curve) return;
    try {
      finish(cutCurve(road, curve));
    } catch (problem) {
      status.textContent = problem instanceof RoadError ? problem.message : 'That road didn’t work. Try another one.';
    }
  });

  sheet.showModal();
  const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  map = createRoadMap(box, {
    centre: { lat: 46.7867, lon: -92.1005 },
    zoom: 13.5,
    look: { route: '#0d1f4a', curve: '#5b8fe8', chosen: '#e8321f', hover: colour('--button'), font: '"Archivo Variable", sans-serif' },
    onRoad: choose,
    onCurve: (next) => road && choose(road, next),
    onBusy: (busy) => void (busy && (status.textContent = 'Following the road.')),
    onTrouble: (error) => void (!wasStopped(error) && (status.textContent = error.message)),
  });
  const [closer, farther] = sheet.querySelectorAll('.zoom button');
  closer.addEventListener('click', () => map?.zoomBy(1));
  farther.addEventListener('click', () => map?.zoomBy(-1));
  if (matchMedia('(pointer: fine)').matches) input.focus();
}
