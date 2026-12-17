# The site

Three places, one picture turning into the next: the map, the table and the drive. All three show the same thing, a yellow sign where you'd start to slow down for a curve.

## The flow

1. **Map.** Opens over Loveland Pass, which comes with the page, so the first view asks nobody else for anything. Type a town and `route/nearby.ts` looks over every road around it. Tap any road to follow it. Each curve has a sign standing where slowing down should start. From there through the curve the road is painted yellow, and red from where it's too late, so curves close together share one band. A white sign means that speed is already fine. The biggest sign is the curve that matters most (`ranked` in `route/spots.ts`): where holding your speed throws you off, on a road people drive that fast. Turning the road dial changes the season, and every sign walks to its new place.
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
| `map/ribbon.ts` | each road as one smooth strip: bends rounded, pieces joined, for drawing only |
| `map/signs.ts`, `walkers.ts` | the signs, and how they walk along the road |
| `map/lift.ts` | where the map's camera has to be for the table to take over |
| `route/spots.ts` | the answer for every curve on all five roads at once |
| `route/nearby.ts`, `around.ts`, `wholeRoad.ts` | finding curves around a town or along a road |
| `route/lesson.ts` | a road's curves to slow down for, in the order you drive them |
| `route/weather.ts`, `unpaved.ts` | today's weather, and whether a road is gravel |
| `route/address.ts` | what the page's address says |
| `ui/` | search, dial, speed knob, rain and snow in the air, what's remembered, the credits every screen shows, "How we know" |

## Good to know

- The map and the table ask the same question of the same code (`roughSlowDown`), so a sign is as far from its curve on both. The table then lets a simulated car check it. The map only does that where a speed is just barely fine, because there the car sometimes disagrees. In the background it also checks the curves that matter most (`route/fullCheck.ts`). One without a full answer steps down, so neither the biggest sign nor "Next curve" leads to it.
- A curve is met on its real road (`wholeRoad` in `drive/course.ts`, the same for all three places), at your speed or at the speed people usually drive that kind of road if that's slower. Its hills come from the map's own land. Until those are in, the map assumes a slight way down, so a sign only ever moves closer to its curve.
- Nothing on the graphics chip has a season baked in. The land keeps its light, heights and cover, and the shader picks colours from a list of five. That's why the dial costs nothing.
- `map/lift.ts` takes its numbers from `table/model/stand.ts`. How high and how far off the block starts is in `table/model/model.ts` too. If that changes, the land and the block stop lining up.
- After a few quiet seconds the table and the drive get ready behind the map with the biggest sign's curve. That's the first time the page asks anyone else for anything: a few map squares around it.
- The table and the drive know where a curve is from `visit.curve.at`. It's missing only when the curve came by an old link. Newer ones say where the curve is and hold the hills its answer went by (`keepHills` in `route/address.ts`), so everyone who opens one gets the same answer. The distance is worked out in the reader's own units, so it can differ a little between miles and kilometers.
- A road is learned curve by curve. The board says where its curve is among the ones to slow down for on that road ("Curve 3 of 11"), with arrows to the one before and after. "Next curve" goes on along the same road the way you drive it, then back to the part of it before where they started, then down the ranking on the other roads. It skips what's been seen and what's fine. When nothing is left it goes back to the map and says so. Mostly it sorts the map's own answers (`route/lesson.ts`). Around a town the map signs each bend only the way round that surprises more, so the rest of that road, the way it's driven, is worked out in the background as the map's own curves are, and the count grows when it's in. While someone reads how a drive went, the next curve is laid out on the table out of sight (`layAhead` in `trips.ts`), so the button answers at once.
- Free drive starts from the board, next to Watch it, or from the map for the biggest sign's road. It's the drive with `free` set on the visit, so Back, Escape, a reload and the address treat it like any drive.
- Anything that makes someone wait answers within a frame: grey rows while cars or places are looked for, the cloud with its planted sign while the map jumps far, and Watch it stays pressed (`starting`) until the drive is on screen. The map starts diving before the table's code has even arrived (`getLift`).
- A sign only shows where its road can be seen, so none stands on the wrong side of a mountain. The road that was picked makes the same check for each of its points, so it fades behind a ridge as a whole instead of being cut along its length.
- Rounding the map's roads is for drawing only. Every answer comes from the road's own points, so no sign moves.
- The page's address is the link people share. It holds the curve's shape, hills and place, and the choices. It doesn't say when someone was driving: the browser's history does, so a reload stays on the drive and a copied address opens on the table. The history also keeps the place that was searched, for a reload of the map.
- A curve that came by a link isn't on the map yet. `bring` in `main.ts` finds its road behind the table, so "Next curve" stays on that road and Back goes to it.
- The tab's title is the table's own line, read off the page, so the two can't differ.
- Units follow the country of the road someone looks at (`core/road/miles.ts`) until they choose for themselves in "How we know".
- The knob on the map is the fastest they go. A sign on a slower road goes by what people drive there (`usualSpeed` in `route/wholeRoad.ts`), and says so when a mouse or the keyboard is on it.
- Search only leans on the map's place once someone has picked one, and then only for roads.
- `public/preview.jpg` is what other sites show for a link. Its address is in `index.html`. It's a picture of the real map with the name on it, so it needs taking again when the map's look changes much.
- The name at the top of the map is `ui/wordmark.ts`. Screen readers hear "Clinamen"; the drawn word has a dotless i under a small curve sign. The tab's icon is in `index.html`, and the same mark is `public/mark.svg`. `notes/brand.md` has the rules.
- The dial follows the weather, or a gravel road, only until someone turns it. Neither is remembered as their own choice. While the weather sets it, the line that says so stays, with its credit.
- `public/licences.txt` holds the licences of what ships with the page: three.js and the typeface.
- The rain and snow are two pictures the browser slides by itself. They stop after a few seconds, and then the page is completely still.

## Services

| Service | Used for | Rules |
|---|---|---|
| VersaTiles, OpenStreetMap | roads, names, water, woods, fields, towns, search | see `core/road/README.md` |
| Terrain tiles on AWS | heights | credit required |
| [Open-Meteo](https://open-meteo.com/en/terms) | weather where someone searched | Free without a key for sites that don't make money: no ads, no subscriptions. Fewer than 10,000 requests a day. No age rule. Credit next to the weather, with a link, under [CC BY 4.0](https://open-meteo.com/en/licence). It keeps addresses and coordinates in its logs for 90 days, so it only gets a spot rounded to a tenth of a degree. |

Tests: `npx vitest run tests/app`.
