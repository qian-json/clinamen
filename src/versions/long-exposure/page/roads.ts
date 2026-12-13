/** Picking a real road: a contact sheet of fifteen that are always here, or any road on the map. */
import {
  builtInCurves, createRoadMap, CURVE_CREDIT, cutCurve, NIGHT_MAP, searchPlace, typeAhead, wasStopped,
  type PickedRoad, type Place, type RealCurve, type RoadCurve, type RoadMap,
} from '../../../core/road';
import { frameOf } from './contact';
import { link, make, makeButton } from './dom';
import { makeSheet, type Sheet } from './sheet';
import { distance } from './units';

/** On three of these the car drifts off so slowly that the last line starts well inside the curve, which takes explaining. The last is a city freeway, and our scenery is a country road. So they come last. */
const LATE_ONES = ['million-dollar-highway', 'teton-pass', 'big-bend', 'innerbelt-curve'];
const contactSheet = [...builtInCurves].sort((a, b) => LATE_ONES.indexOf(a.id ?? '') - LATE_ONES.indexOf(b.id ?? ''));

let sheet: Sheet | null = null;

export function openRoads(visit: (curve: RealCurve) => void): void {
  sheet ??= build((curve) => {
    sheet!.close();
    visit(curve);
  });
  sheet.open();
}

function build(go: (curve: RealCurve) => void): Sheet {
  const made = makeSheet('Your own road', 'roads');
  const box = make('input', 'search');
  box.type = 'search';
  box.placeholder = 'A town, or a road you know';
  box.autocomplete = 'off';
  box.setAttribute('aria-label', 'Search for a town or a road');
  const note = make('p', 'note'), results = make('ul', 'results'), mapBox = make('div', 'map'), says = make('p', 'says');
  note.setAttribute('role', 'status');
  says.setAttribute('role', 'status');
  results.hidden = true;
  const take = makeButton('Photograph this curve', 'main', () => picked && go(cutCurve(picked.road, picked.curve)));
  const closer = makeButton('+', '', () => map?.zoomBy(1)), farther = makeButton('−', '', () => map?.zoomBy(-1));
  closer.ariaLabel = 'Zoom in';
  farther.ariaLabel = 'Zoom out';
  const finder = make('div', 'finder', mapBox, says, take);
  finder.hidden = take.hidden = true;

  let map: RoadMap | null = null, picked: { road: PickedRoad; curve: RoadCurve } | null = null;

  function choose(road: PickedRoad, curve: RoadCurve): void {
    picked = { road, curve };
    take.hidden = false;
    says.textContent = `${road.name}. A ${curve.left ? 'left' : 'right'} curve with a radius of about ${distance(curve.radius)}.`;
  }
  function showMap(at: Place): void {
    finder.hidden = false;
    take.hidden = true;
    says.textContent = 'Tap the road you drive.';
    if (map) {
      map.clear();
      map.goTo(at, at.isRoad ? 15 : 14);
    } else {
      map = createRoadMap(mapBox, {
        centre: at,
        zoom: at.isRoad ? 15 : 14,
        look: {
          ...NIGHT_MAP, land: '#0a0e14', water: '#060a12', wood: '#0c1216', road: '#3b4756', bigRoad: '#5b6a7c', roadEdge: '#05070b', thinRoad: '#36414e',
          text: '#c3cedb', halo: '#0a0e14', hover: '#9fb0c6', route: '#ffe3bd', curve: '#b5532f', chosen: '#ff6a52', font: '"Overpass Variable", sans-serif',
        },
        onRoad(road, curve) {
          if (curve) return choose(road, curve);
          take.hidden = true;
          says.textContent = `We didn’t find a curve near here on ${road.name}. Try another spot.`;
        },
        onCurve: (curve) => picked && choose(picked.road, curve),
        onBusy(busy) {
          if (busy) says.textContent = 'Following the road.';
        },
        onTrouble(error) {
          if (!wasStopped(error)) says.textContent = error.message;
        },
      });
      mapBox.append(make('div', 'zoom', closer, farther));
    }
    if (at.isRoad) void map.pickAt(at, 60);
    finder.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function list(places: Place[]): void {
    results.hidden = places.length === 0;
    results.replaceChildren(...places.map((place) => {
      const button = makeButton('', '', () => {
        results.hidden = true;
        box.value = place.name;
        showMap(place);
      });
      button.append(make('b', '', place.name), make('span', '', place.detail));
      return make('li', '', button);
    }));
  }
  let patience = 0;
  /** A slow answer gets a word after a moment, so nobody wonders. */
  function remark(text: string, waiting = false): void {
    clearTimeout(patience);
    note.textContent = text;
    if (waiting) patience = window.setTimeout(() => (note.textContent = 'Searching the map.'), 900);
  }
  const missing = 'Nothing found with that name.';
  const typing = typeAhead((places, text) => {
    list(places);
    remark(!places.length && text.trim().length > 2 ? missing : '');
  }, (error) => remark(error.message));
  box.addEventListener('input', () => {
    remark('', box.value.trim().length > 2);
    typing.input(box.value, map?.centre);
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    typing.stop();
    remark('', true);
    searchPlace(box.value, { near: map?.centre }).then(([first]) => {
      remark(first ? '' : missing);
      if (!first) return;
      results.hidden = true;
      showMap(first);
    }, (error: Error) => remark(error.message));
  });

  const frames = make('div', 'frames', ...contactSheet.map((curve) => {
    const button = makeButton('', 'frame', () => go(curve));
    button.append(frameOf(curve), make('b', '', curve.name), make('span', '', curve.place));
    return button;
  }));
  made.body.append(
    make('p', '', 'Find a curve you drive in winter and take its photo. Or pick one off this contact sheet.'),
    make('div', 'ask', box, note, results), finder, frames,
    make('p', 'fine', link(CURVE_CREDIT.text, CURVE_CREDIT.url), '. These are ordinary roads, picked for their shape. What you type goes to the map search at VersaTiles, and to Photon if that’s down. Nowhere else.'),
  );
  return made;
}
