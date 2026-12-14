# Checked against posted signs

Yellow curve signs carry a speed that a road agency worked out on site, usually by driving the curve with a ball-bank indicator. Our dry and rain speeds come from the same comfort limits, but from nothing more than the shape of the road on a map. So posted signs are a fair test: nothing in the model was set by looking at one.

## Rules, written down before any result was seen (14 December 2026)

### Signs on OpenStreetMap

**Where the signs come from.** OpenStreetMap, where people map the advisory speed as `maxspeed:advisory` on the piece of road it applies to. Twelve states, picked in advance for different land and different agencies: Vermont, Pennsylvania, West Virginia, North Carolina, Tennessee, Minnesota, Missouri, Texas, Colorado, Arizona, Oregon, Washington.

**What counts as one sign.** Tagged ways that touch end to end, on the same road (same `ref`, or same `name` when there's no `ref`), with the same speed, are one stretch and one sign. From each state at most 40 stretches that pass rules 1 to 3 below, drawn at random with a fixed seed, so no state and no busy mapper decides the outcome. Rules 4 and 5 are applied to those.

**Dropped before comparing**, each counted:

1. Not a normal two-way road people drive: motorways, ramps and links, roundabouts, service roads, tracks, unpaved surfaces. One-way carriageways too. Ramps and motorways are banked far more than we can know.
2. The speed isn't a whole 5 mph between 10 and 60.
3. The stretch is longer than 1,200 m. Then the tag describes a piece of road, not a curve.
4. Our map code finds no curve on the stretch. Then the sign is about something else, or the map's line is too coarse.
5. The road can't be followed 40 m beyond the curve on both sides, so its shape can't be judged.

**Which curve the sign is about.** The one our model gives the lowest speed, among the curves whose tightest part lies on the tagged stretch. Agencies sign for the worst curve too.

**What's compared.** The speed on our sign, in steps of 5 mph, for the usual car on all-season tyres, dry and in rain, with the road level and unbanked, because no map says otherwise. Same code as the site: `core/road` for the shape, `core/sim` for the speed.

### Changed before any result was seen

The map servers were overloaded and answered in full for only two of the twelve states, Vermont and Pennsylvania. The rules stay the same for those two. The other ten weren't checked. To have enough signs we added a second source.

### Signs surveyed by Utah's road agency

**Where the signs come from.** The Utah Department of Transportation surveyed every sign along its highways in 2023. 1,954 of them are advisory speed plates (W13-1P).

**What counts as one sign.** A plate on the same post as exactly one arrow for a single turn or curve that says which way it goes (W1-1L, W1-1R, W1-2L, W1-2R), and no other plate. 200 of them, drawn at random with a fixed seed. Arrows for two or more curves are left out, because the speed could be about any of them.

**Which curve the sign is about.** We pick the road at the sign the way the site does for a tap on the map. The sign stands on the right of the traffic it's for, which gives the direction. The curve has to bend the way the arrow says and begin between 30 m before the sign and 250 m after it. If there's more than one, it's the one our model gives the lowest speed, as above.

**Dropped before comparing**, each counted:

1. The speed isn't a whole 5 mph between 10 and 60.
2. No road within 30 m, or it's a motorway, a ramp, a service road or one-way.
3. The sign is less than 2 m from the map's line, so we can't tell which side it's on.
4. The site finds no such curve.

### For both

**What's reported.** How many, the share within 5 mph, the average difference (ours minus posted), and the same for two guesses that know nothing about the road's shape: always the most common posted speed, and 10 mph under the speed limit where that's mapped. If we don't clearly beat those, the model adds nothing. Then the ten worst misses, each looked at by hand.

**What we won't do.** Change the model, the rules or the sample after seeing the result. If a rule turns out to be wrong, the result under these rules still gets reported first.

## Result

| | Utah's survey | OpenStreetMap |
| --- | --- | --- |
| Signs found, drawn, compared | 1,954, 200, 154 | 3,627 ways, 46, 32 |
| Our dry sign within 5 mph | **136 of 154 (88%)** | 25 of 32 (78%) |
| Exactly the same | 66 (43%) | 14 (44%) |
| Within 10 mph | 150 (97%) | 29 (91%) |
| Ours minus posted, on average | -0.2 mph | +3.8 mph |
| Our rain sign within 5 mph | 132 (86%) | 25 (78%) |
| Guess: always the most common speed | 49 (32%) | 16 (50%) |
| Guess: always 40, the best single number in hindsight | 62 (40%) | 19 (59%) |
| Guess: 10 under the limit | not in the survey | 22 of 27 (81%) |

On Utah's signs the model clearly knows something: it's right more than twice as often as any single guess. On the 32 from OpenStreetMap it can't be told apart from "10 under the limit", which does as well on the 27 where the limit is mapped (ours: 20 of 27). That sample is small, nearly all Pennsylvania, and every miss of more than 5 mph there is ours being too high.

Dropped in Utah: 19 with no normal two-way road there, 15 where the site finds no such curve, 11 without a readable speed and 1 too close to the line. On OpenStreetMap: 2,786 ways on ramps, motorways and other one-way roads, 2 odd speeds, 13 stretches over 1,200 m, 12 with no curve and 2 at the end of a road.

The survey also says which way each sign faces. We didn't use that to pick the side, so it's a check: it agrees for 153 of the 154.

### The worst misses in Utah

Looked at on the map, next to the other signs around them. We didn't visit any.

| Road | Posted | Ours | Probably |
| --- | --- | --- | --- |
| UT 65 | 15 | 40 | The survey. The signs around it say 20 and 25, and the curve at this one is gentle. |
| US 40 | 55 | 35 | Our map. A 20 degree bend, drawn tighter than it can be on that highway. |
| UT 95 | 45 | 60 | Our rule. The sign stands 14 m into a gentle bend. The next one the same way, at 306 m, gives 45, and we only looked as far as 250. |
| UT 150 | 45 | 30 | The survey. Three plates close by say 30. |
| US 191 | 55 | 65 | A careful sign on a wide curve. |
| UT 158, UT 228, US 89 | 35, 30, 35 | 45, 40, 45 | Careful signs, or something a map doesn't show, like a short view. |
| UT 20, UT 36 | 55 | 45 | Banking. We take every road as flat, and highway curves lean. |

### What this does and doesn't show

It shows that the speed on our sign is close to what an agency puts up, from nothing but a map. It doesn't test the distance to start slowing, or snow and ice, because no sign says those. And it's mostly one state.

`signs.json` has every sign that was compared. Road shapes and the signs in Vermont and Pennsylvania are © OpenStreetMap contributors, under the [Open Database License](https://www.openstreetmap.org/copyright), and so is that file. The signs in Utah are from [Sign Faces](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Sign_Faces/FeatureServer) by the Utah Department of Transportation, which gives them for information only and without warranty.

To run it again: `npx vite-node src/core/sim/check/signs.ts <folder for the map data>`. The road shapes in Utah come from today's map, so a few numbers can move.
