# The site

Three places, one picture turning into the next: the map, the table and the drive. All three show the same thing, a yellow sign where you'd start to slow down for a curve.

## The flow

1. **Map.** Opens over Loveland Pass, which comes with the page, so the first view asks nobody else for anything. Type a town and `route/nearby.ts` looks over every road around it. Tap any road to follow it. Each curve has a sign standing where slowing down should start, with the stretch from there to the curve painted yellow. A white sign means that speed is already fine. Turning the road dial changes the season, and every sign walks to its new place.
2. **Table.** The curve lifts out of the map and lands on a board (`table/`). Speed, road, car and tires are set there.
3. **Drive.** The same curve from behind your own car (`drive/`).

## How it fits together

| | |
|---|---|
| `main.ts` | the front page: search, dial, what the map looks at |
| `trips.ts` | going between the three places, Back and Forward, Escape, getting the next place ready |
| `home/` | Loveland Pass: US 6 in the code, and the land around it in two files |
| `map/landMap.ts` | the map you can drag, zoom and tap. Draws only while something changes |
| `map/seasons.ts` | the colours and light of the five seasons, on top of `core/world/palette.ts` |
| `map/landShader.ts`, `land.ts`, `sheet.ts`, `cover.ts` | the ground: heights, light, and what lies there |
| `map/roads.ts`, `route.ts`, `lines.ts`, `roadColours.ts` | all the roads, the ones that matter, and the yellow paint |
| `map/signs.ts`, `walkers.ts` | the signs, and how they walk along the road |
| `map/lift.ts` | where the map's camera has to be for the table to take over |
| `route/spots.ts` | the answer for every curve on all five roads at once |
| `route/nearby.ts`, `around.ts`, `wholeRoad.ts` | finding curves around a town or along a road |
| `route/weather.ts`, `unpaved.ts` | today's weather, and whether a road is gravel |
| `route/address.ts` | what the page's address says |
| `ui/` | search, dial, rain and snow in the air, what's remembered, "How we know" |

## Good to know

- The map and the table ask the same question of the same code (`roughSlowDown`), so a sign is as far from its curve on both. The table then lets a simulated car check it.
- A curve is met from a straight, at your speed or at the speed people usually drive that kind of road if that's slower.
- Nothing on the graphics chip has a season baked in. The land keeps its light, heights and cover, and the shader picks colours from a list of five. That's why the dial costs nothing.
- `map/lift.ts` repeats a few numbers from `table/model/model.ts` and `board.ts`: how high the block starts, and how big the board is. If those change, the land and the block stop lining up.
- After a few quiet seconds the table and the drive get ready behind the map with the biggest sign's curve. That's the first time the page asks anyone else for anything: a few map squares around it.
- The page's address holds the curve's shape and the choices. It never holds where the road is. The browser's history does, on this device only, so Back can sink the block into the right spot.
- The dial follows the weather, or a gravel road, only until someone turns it.
- The rain and snow are two pictures the browser slides by itself. They stop after a few seconds, and then the page is completely still.

## Services

| Service | Used for | Rules |
|---|---|---|
| VersaTiles, OpenStreetMap | roads, names, water, woods, fields, towns, search | see `core/road/README.md` |
| Terrain tiles on AWS | heights | credit required |
| [Open-Meteo](https://open-meteo.com/en/terms) | weather where someone searched | Free without a key for sites that don't make money: no ads, no subscriptions. Fewer than 10,000 requests a day. No age rule. Credit next to the weather, with a link, under [CC BY 4.0](https://open-meteo.com/en/licence). It keeps addresses and coordinates in its logs for 90 days, so it only gets a spot rounded to a tenth of a degree. |

Tests: `npx vitest run tests/app`.
