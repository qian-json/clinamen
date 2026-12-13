# Your road

Type your town and see which curves near it stop holding on ice. Plant a flag where you'd brake, watch three cars try it, and leave with a road sign that says where braking has to start.

## The flow

1. **Map.** Opens on Loveland Pass, kept with the page, so the first view makes no requests. Search for a town and `route/nearby.ts` looks over every road around it, then stands signs on the worst curves it finds. Both sliders work every curve out again on every move.
2. **Curve.** The map's camera and the stage's camera share one description of where they stand (`drive/framing.ts`), so one turns into the other.
3. **Answer.** One driver, one hard press of the brake, three surfaces (`drive/brakeAt.ts`). First comes the last chance: the last spot where that driver still stays in the lane on ice, and where braking sooner works too. The sign stands sooner than that. From the sign you can react 1.5 seconds late, slow down 2 mph too much and have ice with 0.02 less grip, all at once, and still stay (`sign/margin.ts`). If no spot passes, there's no sign. If a named street comes just before the sign, the page says to start there. On the road, yellow is too late for an ordinary driver, stripes start where the search found its last way out, and black is proven too late.
4. **Keep it.** Print or save the sign, send a link, or print the whole road as a list.

## How it fits together

| | |
|---|---|
| `main.ts` | the map page |
| `home/` | Loveland Pass: heights, roads, woods and lakes, packed small |
| `map/` | the winter map: land, roads, names, signs standing on it, and the walk along a road |
| `route/` | a whole road and its curves in driving order, the curves around a town, and the list of either |
| `trips.ts` | going from the map into a curve and back, as one camera move |
| `drive/room.ts` | the 3D page and its modes: guess, play, answer, wheel |
| `drive/scene.ts`, `horizon.ts` | the road in 3D and the real mountains behind it |
| `drive/neighbourhood.ts`, `town.ts` | the real side streets, buildings and woods around the curve |
| `drive/trees.ts` | takes out trees that stand in a street or block the view |
| `drive/flag.ts`, `pins.ts`, `paint.ts`, `words.ts` | what stands and lies on the road |
| `drive/replay.ts`, `ghost.ts`, `trail.ts` | watching the three cars |
| `drive/turn.ts`, `wheel.ts` | driving one yourself |
| `drive/verdict.ts` | what the page says afterwards |
| `sign/` | the sign's face, and the sheet to print, save or send it |
| `ui/` | search, sliders, the "how we know" panel |

## Good to know

- Numbers on the map and in the list are hand formulas, so they can follow a slider. Everything on the curve's own page comes from the simulation.
- A curve is met from a straight (`drive/approach.ts`). The bends before it are other curves' stories, and the panel says so.
- Three spots, three names. The sign is where to start braking. The last chance is where the yellow paint starts, and it's what your flag is measured against. "Be slow by here" is the plate where the curve begins.
- The map's list uses a hand formula with the same room to react, so it lands close to the sign on the curve's own page. It says "about".
- In a town, every curve is tried at your speed, or at the speed people usually drive that kind of road if that's slower.
- The road into a curve is drawn straight, so everything beside it is moved along with it. A side street still meets the road just as far from the curve as it really does. Building heights are a guess.
- The land behind the road is the real land, raised where it really rises. The road and the ground around it are flat, because that's how the cars are worked out.
- `drive/brakeAt.test.ts` checks what a sign promises on all the curves that come with the page. It takes about 30 seconds.
- Colours mean what they mean on a road. Yellow is the answer, orange is your guess, green says where you are.
- Roads and places © OpenStreetMap contributors, served by VersaTiles. Heights: Mapzen, USGS and others.
