/** Picking a real road: fifteen that are always here, or any road on the map. */
import {
  builtInCurves, createRoadMap, cutCurve, searchPlace, SNOW_MAP, typeAhead, wasStopped, type PickedRoad, type Place, type RealCurve, type RoadCurve, type RoadMap,
} from '../../core/road';
import { link, make, makeSheet, type Sheet } from './sheet';
import { bendSign } from './shape';
import type { Story } from './story';
import { shortDistance } from './units';

let sheet: Sheet | null = null;

export function openRoads(story: Story): void {
  sheet ??= build((place) => {
    sheet!.close();
    void story.go.visit(place);
  });
  sheet.open();
}

function build(go: (place: RealCurve) => void): Sheet {
  const made = makeSheet('Your own road', 'roads');
  const box = make('input', 'search');
  box.type = 'search';
  box.placeholder = 'A town, or a road you know';
  box.autocomplete = 'off';
  box.setAttribute('aria-label', 'Search for a town or a road');
  const results = make('ul', 'results');
  results.hidden = true;
  const mapBox = make('div', 'map');
  const zoom = make('div', 'zoom'), closer = make('button', '', '+'), farther = make('button', '', '−');
  closer.type = farther.type = 'button';
  closer.ariaLabel = 'Zoom in';
  farther.ariaLabel = 'Zoom out';
  zoom.append(closer, farther);
  const says = make('p', 'says');
  says.setAttribute('role', 'status');
  const take = make('button', 'plate', 'Drive this curve');
  take.type = 'button';
  const below = make('div', 'below', says, take);
  const finder = make('div', 'finder', mapBox, below);
  finder.hidden = true;
  take.hidden = true;

  let map: RoadMap | null = null;
  let picked: { road: PickedRoad; curve: RoadCurve } | null = null;

  const tell = (text: string) => { says.textContent = text; };
  function choose(road: PickedRoad, curve: RoadCurve): void {
    picked = { road, curve };
    take.hidden = false;
    tell(`${road.name}. A ${curve.left ? 'left' : 'right'} curve of about ${shortDistance(curve.radius)} radius. On ice, braking has to start much earlier here than on a dry day.`);
  }

  function showMap(at: Place): void {
    finder.hidden = false;
    take.hidden = true;
    tell('Tap the road you drive.');
    if (map) {
      map.clear();
      map.goTo(at, at.isRoad ? 15 : 14);
    } else {
      map = createRoadMap(mapBox, {
        centre: at,
        zoom: at.isRoad ? 15 : 14,
        look: { ...SNOW_MAP, font: '"Overpass Variable", sans-serif', route: '#16294f', curve: '#e2a94a', chosen: '#d7301f', hover: '#6f7fb0' },
        onRoad(road, curve) {
          if (curve) return choose(road, curve);
          take.hidden = true;
          tell(`We didn’t find a curve to drive near here on ${road.name}. Try another spot.`);
        },
        onCurve(curve) {
          if (picked) choose(picked.road, curve);
        },
        onBusy(busy) {
          if (busy) tell('Following the road.');
        },
        onTrouble(error) {
          if (!wasStopped(error)) tell(error.message);
        },
      });
      mapBox.append(zoom);
    }
    if (at.isRoad) void map.pickAt(at, 60);
    finder.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  closer.addEventListener('click', () => map?.zoomBy(1));
  farther.addEventListener('click', () => map?.zoomBy(-1));
  take.addEventListener('click', () => picked && go(cutCurve(picked.road, picked.curve)));

  function list(places: Place[]): void {
    results.replaceChildren(...places.map((place) => {
      const button = make('button', '', make('b', '', place.name), make('span', '', place.detail));
      button.type = 'button';
      button.addEventListener('click', () => {
        results.hidden = true;
        box.value = place.name;
        showMap(place);
      });
      return make('li', '', button);
    }));
    results.hidden = places.length === 0;
  }
  const note = make('p', 'note');
  note.setAttribute('role', 'status');
  let patience = 0;
  /** What stands under the search box. A slow answer gets a word after a moment, so nobody wonders. */
  const remark = (text: string, waiting = false) => {
    clearTimeout(patience);
    note.textContent = text;
    if (waiting) patience = window.setTimeout(() => { note.textContent = 'Searching the map.'; }, 900);
  };
  const missing = 'Nothing found with that name.';
  const typing = typeAhead((places, text) => {
    list(places);
    remark(!places.length && text.trim().length > 2 ? missing : '');
  }, (error) => remark(error.message));
  box.addEventListener('input', () => {
    remark('', true);
    typing.input(box.value, map?.centre);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    typing.stop();
    remark('', true);
    void searchPlace(box.value, { near: map?.centre }).then(([first]) => {
      remark(first ? '' : missing);
      if (!first) return;
      results.hidden = true;
      showMap(first);
    }, (error: Error) => remark(error.message));
  });

  const ready = make('div', 'signs', ...builtInCurves.map((curve) => {
    const button = make('button', '', bendSign(curve), make('b', '', curve.name.replace(/-(?=\d)/g, '\u2011').replace(/ (?=\d+$)/, '\u00a0')), make('span', '', curve.place));
    button.type = 'button';
    button.addEventListener('click', () => go(curve));
    return button;
  }));
  const credit = make('p', 'fine', 'Road shapes ', link('© OpenStreetMap contributors', 'https://www.openstreetmap.org/copyright'), '. What you type goes to the map search at VersaTiles, and to Photon if that’s down. Nowhere else.');
  made.body.append(
    make('p', '', 'Think of a curve you drive in winter. Find it, and see where your last chance would be.'),
    make('div', 'ask', box, results, note), finder,
    make('h3', '', 'Or take one of these'), ready, credit,
  );
  return made;
}
