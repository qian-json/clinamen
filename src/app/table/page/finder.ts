/** The map for picking a road of your own. Loaded only when somebody asks for it. */
import { createRoadMap, cutCurve, RoadError, typeAhead, wasStopped, type PickedRoad, type Place, type RealCurve, type RoadCurve, type RoadMap } from '../../../core/road';
import { formatDistance } from '../../../core/sim';
import { COBALT, INK, RED } from '../palette';

export function openFinder(dialog: HTMLDialogElement, done: (curve: RealCurve) => void): void {
  dialog.innerHTML = `
    <form class="bar" method="dialog"><input type="search" placeholder="Town or street" aria-label="Town or street" autocomplete="off" enterkeyhint="search"><button type="button" class="plain close">Close</button></form>
    <div class="map"><ul class="found"></ul><div class="zoom"><button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">−</button></div></div>
    <div class="below"><p role="status">Find your town, then tap a road with a curve in it.</p><button type="button" class="main use" hidden>Put it on the table</button></div>`;
  const find = <T extends Element>(selector: string) => dialog.querySelector<T>(selector)!;
  const [input, list, status, use, place] = [find<HTMLInputElement>('input'), find<HTMLUListElement>('.found'), find<HTMLElement>('[role=status]'), find<HTMLButtonElement>('.use'), find<HTMLElement>('.map')];
  let road: PickedRoad | null = null;
  let curve: RoadCurve | null = null;
  let map: RoadMap | null = null;

  const choose = (picked: PickedRoad, next: RoadCurve | undefined) => {
    road = picked;
    curve = next ?? null;
    use.hidden = !curve;
    status.textContent = curve
      ? `${picked.name}: a curve of about ${formatDistance(curve.radius)} radius. Tap another marked curve to change it.`
      : `We didn’t find a curve to drive near here on ${picked.name}. Try another spot.`;
  };

  const ahead = typeAhead(
    (places) => show(places),
    (error) => void (status.textContent = error.message),
  );
  function show(places: readonly Place[]): void {
    list.replaceChildren(...places.slice(0, 6).map((spot) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = spot.name;
      const more = document.createElement('small');
      more.textContent = spot.detail;
      button.append(more);
      button.addEventListener('click', () => {
        list.replaceChildren();
        input.value = spot.name;
        map?.goTo(spot, spot.isRoad ? 16 : 14.5);
        if (spot.isRoad) void map?.pickAt(spot);
        map?.canvas.focus({ preventScroll: true });
      });
      item.append(button);
      return item;
    }));
    if (input.value.trim() && !places.length) status.textContent = 'Nothing by that name. Try the town on its own.';
  }
  input.addEventListener('input', () => {
    if (input.value.trim()) ahead.input(input.value);
    else list.replaceChildren();
  });
  find('form').addEventListener('submit', (event) => {
    event.preventDefault();
    list.querySelector('button')?.click();
  });

  const close = () => {
    ahead.stop();
    map?.dispose();
    map = null;
    dialog.close();
    dialog.replaceChildren();
  };
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  }, { once: true });
  find('.close').addEventListener('click', close);
  use.addEventListener('click', () => {
    if (!road || !curve) return;
    try {
      const cut = cutCurve(road, curve);
      close();
      done(cut);
    } catch (problem) {
      status.textContent = problem instanceof RoadError ? problem.message : 'That road didn’t work. Try another one.';
    }
  });

  dialog.showModal();
  map = createRoadMap(place, {
    centre: { lat: 46.7867, lon: -92.1005 },
    zoom: 13.5,
    look: { route: INK, curve: '#8aa6e6', chosen: RED, hover: COBALT, font: '"Overpass Variable", sans-serif' },
    onRoad: choose,
    onCurve: (next) => road && choose(road, next),
    onBusy: (busy) => {
      if (busy) status.textContent = 'Following the road.';
    },
    onTrouble: (error) => {
      if (!wasStopped(error)) status.textContent = error.message;
    },
  });
  const [closer, farther] = dialog.querySelectorAll('.zoom button');
  closer.addEventListener('click', () => map?.zoomBy(1));
  farther.addEventListener('click', () => map?.zoomBy(-1));
  input.focus();
}
