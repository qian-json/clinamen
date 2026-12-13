# Real roads

Map data in, a drivable `Road` out. No keys, no accounts, no server of our own. Import everything from `core/road`.

## Start here

```ts
import { builtInCurves, createRoadMap, cutCurve, toRoad, decodeShare, encodeShare } from '../../core/road';

// 1. Instant, no network: 15 real curves.
const road = toRoad(builtInCurves[0]);          // the Road the simulation takes

// 2. Their own road: put a map in any element that has a size.
const map = createRoadMap(element, {
  centre: { lat: 46.79, lon: -92.1 },
  zoom: 14,
  look: { land: '#101820', chosen: '#ff6b35' }, // any colours you like, or NIGHT_MAP
  onRoad(picked, curve) {                       // they tapped a road
    if (!curve) return say(`We didn't find a curve to drive near here on ${picked.name}. Try another spot.`);
    const mine = cutCurve(picked, curve);       // plain data, safe to keep and share
    start(toRoad(mine));
  },
  onCurve(curve) {},                            // they tapped another marked curve
  onBusy(busy) {},
  onTrouble(error) { say(error.message); },     // already written for people
});
map.dispose();                                  // when its screen goes away

// 3. A link for a friend. Keep it after the #, so no server ever sees it.
location.hash = encodeShare({ road: mine, speed: 16, grip: 0.12, guess: 35, from: 'Sam' });
const challenge = decodeShare(location.hash.slice(1)); // null if the link is damaged
```

Names in a link come from strangers. `decodeShare` trims them but doesn't remove things like `<` and `>`, so only ever show them with `textContent`.

`challenge.road` is a string for a built-in curve (`builtInCurve(id)`, which can be undefined) and a whole `RealCurve` for a picked one.

## The pieces

| Call | What you get |
| --- | --- |
| `searchPlace(text, { signal, typing, near })` | Places with `name`, `detail`, `lat`, `lon`, `isRoad`. Empty when nothing matched. |
| `typeAhead(show, fail)` | `{ input(text), stop() }` for a search box. Waits for a pause, keeps requests at least 1.2 s apart, drops stale answers. `fail` only comes once they've stopped typing, so leave the last results up until then. |
| `roadsNear(lat, lon, { radius })` | Named roads close to a spot, nearest first. |
| `pickRoad(lat, lon, options)` | The road at a spot, followed about 1.5 km each way, with its curves. Answers or gives up within 10 s. |
| `cutCurve(road, curve, options)` | One curve with up to 400 m before it and 180 m after, down the middle of your lane. A `RealCurve`. |
| `toRoad(curve)` | The `Road` from `sim/types.ts`, one point per metre. |
| `addHeights(curve)` | The same curve with hills. Optional. See limits. |
| `onMap(curve)` | Its points as `lat` and `lon`, for drawing. Null for shared roads. |
| `createRoadMap(element, options)` | The map. `goTo`, `zoomBy`, `pickAt`, `choose`, `clear`, `setLook`, `dispose`. |

Anything that goes wrong is a `RoadError` with a `reason` and a `message` you can show. `wasStopped(error)` means a newer request replaced it, so show nothing.

Good to know about a picked road:

- Every curve it offers is on the road that was tapped, with the same name or number. The drive itself can start or end on a joining street. `path` covers only the tapped road, `line` the whole drive.
- It never follows a one-way piece against traffic. Where a two-way road splits into two sides, only the side you'd be on is offered.
- Street corners (under 8 m radius) are never offered, and a drive never includes one.
- A drive ends at a roundabout. Tapping one throws a `RoadError` that says to tap a road leading into it. A big circle drawn as many separate pieces, like Columbus Circle, isn't recognised and simply has no curves.

The map works by touch, mouse, trackpad and keyboard: arrows move, plus and minus zoom, Enter picks the road in the middle. It takes over touch on its own area, so leave some page around it on phones. A tap is held for 0.3 s in case it's a double tap, which zooms. The pin shows straight away. Add zoom buttons with `zoomBy(1)` and `zoomBy(-1)`. Give the canvas a focus ring with `canvas:focus-visible`. The credit line in the corner has the class `road-map-credit`. Restyle it, but keep it.

## Which curve is the trap

Curves come sorted by `surprise`: how much further ahead you'd have to start braking on ice than on a dry day. It uses

- the radius and the angle. A short bend counts as wider, because you can cut across the lane;
- how fast you'd be going. That's a guess from the kind of road, slowed down after earlier bends. Pass `usual` in m/s to replace the guess;
- grip 0.12 unless you pass another.

`limit` and `brakeAhead` come from those formulas. They're for ranking and for the map. The simulation has the real answer, so use that for anything you tell people.

## How the shape is made

Map tiles store a road as straight pieces, often cut at tile edges and drawn in either direction. `network.ts` joins them by name, number, kind and direction. `smooth.ts` then averages directions, not positions, because averaging positions shrinks curves. A short bend is over before that averaging settles, so each one is first matched with a plain arc.

How close the radius comes, tested on roads whose true shape is known:

| Map | Result |
| --- | --- |
| Perfect points every 5 m, bends of 20 to 150 m and 25 to 170 degrees | Within 2%. A 20 m bend of 25 degrees reads 12% wide, because it's as small as the map's own grid can show. |
| Points every 8 m, each about 20 cm off | Right on average (within 5%), but one single bend can miss. 40 m at 25 degrees: 43% tight to 69% wide. 80 m at 25 degrees: 29% tight to 38% wide. 80 m at 45 degrees: 11% tight to 6% wide. 90 degrees or more: within about 10%. |
| Points every 18 m, each about 20 cm off | The same, except tight bends read tight: up to 18% on a 20 m hairpin and 15% on a 40 m right angle. |

So a gentle short bend is a rough guess on any real map. Say "about".

The line is moved half a lane to the side you drive on. Points are rounded to 1 cm and stored 4 to 10 m apart, so a friend opening a link drives exactly the same road.

## Services

Measured on 12 December 2026 from a browser page on another origin. All of them allow that.

| Service | Used for | Time seen | Rules |
| --- | --- | --- | --- |
| [VersaTiles tiles](https://versatiles.org/terms/) | Map tiles | 160 to 320 ms a tile, 1.2 s in a big city | No key, no age rule. Limited per visitor. Credit required. One person runs it, with no promises. |
| [OpenStreetMap vector tiles](https://operations.osmfoundation.org/policies/vector/) | Spare tiles, asked after 3 s of silence | 440 to 630 ms, 1.2 s in a big city | No key. You must be [13 or older](https://osmfoundation.org/wiki/Terms_of_Use). Best effort. Credit required. |
| [VersaTiles search](https://docs.versatiles.org/guides/use_geocode_versatiles_org.html) | Place search | 180 to 720 ms | No key. 5 requests a second per visitor. Made for searching while you type. Doesn't log what's typed. |
| [Photon](https://photon.komoot.io) | Spare search, finished text only | Not measured again | Locks an address out for minutes after about 18 quick requests. After one failure it isn't asked again for 5 minutes. |
| [Terrain tiles on AWS](https://registry.opendata.aws/terrain-tiles/) | Heights | 150 to 400 ms a tile | Credit required. |

With every connection hanging, a pick gives up after 8 to 10 s and a search after 8 s.

Left out, and why:

- **OpenFreeMap** is faster (40 to 145 ms), but its [terms](https://openfreemap.org/tos/) of 24 November 2026 say you must be at least 18 to build it into a website. People looking at the map can be any age.
- **Nominatim** allows one request a second for a whole site, all visitors together. A page with no server of its own can't keep to that.
- **Overpass**: four public servers got one request each, and only one answered, after 6.8 s. Nine more tries over three of them all failed.

A tile is 2 to 100 KB in most places and about 350 KB in the middle of a big city.

## Credits you have to show

- The map shows its own.
- Any screen with a real road, including the built-in ones: `CURVE_CREDIT`, linked.
- If you use `addHeights`: `HEIGHT_CREDIT`, linked.

## Privacy

- What someone types goes to VersaTiles, and to Photon if VersaTiles doesn't answer. Nowhere else.
- The tile servers can tell which map squares were looked at, as with any online map.
- Nothing is saved. Tiles and answers are kept in memory until the page closes.
- A link holds the shape of the road, the road name, speed, grip, the guess, and a first name if one was typed. It leaves out coordinates and the town. A very distinctive shape plus a real road name could still be recognised, so let people edit `name` before they share.

## Limits

- The map has no speed limits for picked roads. The built-in ones have `speedLimit` where OpenStreetMap does.
- It has no lane widths either. Every lane is 3.6 m.
- Radius is only as good as the map. Where someone drew a curve with three points, it can be off by 20% or more. Say "about".
- Heights come from ground surveys about 10 to 30 m apart. On a cliff road they can be wrong by many metres, so they're blended hard and capped at a 10% slope. The built-in curves leave them out. Check that the simulation knows about slope before you show hills, because going downhill on ice matters a lot.
- `cutCurve` keeps the run-up short when another tight curve comes just before. `extendBack` in `sim/road.ts` can add a made-up straight. Say so if you use it.
- Hairpins under 8 m count as street corners, so a few of the very tightest mountain ones are skipped.
- Two bends the same way, close together and drawn with few points, can read as one longer and gentler curve.
- Places where people drive on the left are judged by rough outlines in `leftHand.ts`, about 20 km off at borders. Small islands may be missing.
- These are ordinary public roads picked for their shape. Nothing here says any of them is dangerous.

## Built-in curves

`builtIn.json` holds each curve's name, place, position, length and radius in metres, the OpenStreetMap way it came from, and its packed shape. Each was laid over the original OpenStreetMap points. The lane stays within 3 m of where that map puts it through the curve, and within 5 m on the road either side. If you draw `onMap()` over a real map, expect it to sit a little off at the ends. Road shapes © OpenStreetMap contributors, under the [ODbL](https://www.openstreetmap.org/copyright).
