# The world

One country road that can be any of five: a dry summer morning, heavy rain, gravel at golden hour, snow at dusk, or ice in the blue hour. Road, land, trees, sky, weather, light trails and camera. It knows nothing about the page around it.

```ts
import '@fontsource-variable/overpass/wght.css'; // the road-sign typeface
import { createCar } from '../../core/car';
import { createStage, days, looks, shots } from '../../core/world';

const stage = createStage(canvas, days.rain);
stage.setSurface('rain', 0);      // 'dry' | 'rain' | 'gravel' | 'snow' | 'ice'. Second argument: seconds to get there, 1.5 unless you say
stage.setRoad(road);              // any Road: a made curve or a real one, up to about 2 km
const car = createCar({ contactShadow: false, changed: () => stage.redraw() }); // the stage draws its own shade
stage.addCar(car.object, car.measures); // the model places itself on flat ground, the stage fits it to this one

stage.setDrive(drive);            // tyre tracks and spray for the whole drive
car.setPose(state);
stage.setCar(state);              // shadow, headlights, reflection, and what the camera follows
stage.setTime(state.t);           // tracks, spray and flakes as they were then. Works backwards too

stage.setFutures(drives, { grow: true });          // light trails. Leave out `grow` while dragging
stage.view.go(shots.crane(), { seconds: 2 });      // glide to another shot
stage.setLook(looks.night, 3);                     // crossfade
```

The canvas takes its size from CSS. The stage draws at full speed only while something is going on. Snow or rain that just falls gets half the pictures, and after 20 seconds without a touch it comes to rest and drawing stops. Change that with `{ restAfter: seconds }`. On a dry or gravel road nothing moves by itself, so it stops at once. A hidden tab draws nothing. If you change something in `stage.scene` yourself, call `stage.redraw()`. To play a drive, use `stage.onFrame((dt) => { ...; return playing; })`.

## The five roads

`setSurface(id, seconds)` changes what lies on the road, what grows beside it, the sky, the light and the weather together. Call it again halfway and it goes on from there. Use 0 seconds before the first picture.

- **Another sky:** call `setLook(look, seconds)` after `setSurface`. It only changes light and weather. The usual ones are in `days`, so `{ ...days.gravel, fog: 0.0005 }` works.
- **Grip:** `setGrip` is the older call. It picks what a *winter* road looks like, from ice to half cleared, and does nothing on the other three. With `setSurface` you don't need it. Better tyres don't change the road, so don't pass their grip on.
- **Side streets and buildings:** `stage.keepClear((x, y) => boolean)` takes the trees, bushes and grass out of the places where it's true. Call it after `setRoad` or `loadRoad`.
- **Heights:** the ploughed bank turns into a verge with a shallow ditch, so the first 5 m beside the road go down by up to 0.8 m without snow. `heightAt` always tells how it is now. The road itself and the land from about 6 m out never move. Signs, posts and the car follow by themselves.
- **A drive that's on show** gets new tracks and spray when the road changes, if it came from `setDrive`. Moments added one by one keep theirs.
- **Your own things:** build them with `Solid` and `solidMaterial`, and the snow on top of them goes away by itself. A part that *is* snow, or sits under a blanket of it, can say what's left: `{ color: '#dfe6ee', bare: '#4f565c' }`. A fourth number on a corner is how far it sinks when the snow melts. In your own shader from `shade.material`, `uWinter` is 1 with snow and 0 without, and `uWet` is 1 in rain.
- **Colours** that the map and the table share are in `palette.ts`. Grass, needles and gravel here come straight from it.

## Anywhere on Earth

Scenery options make the same five roads look like home. They go in with the road, and leaving them out gives the usual hill country.

```ts
import { climateAt } from '../../core/world';

const { pines, dry, trees } = climateAt(lat, lon, altitude);     // a rough guess, without the network
stage.setRoad(road, { leftHand: curve.leftHand, hills: 0.2, pines, dry, trees });
```

- **`leftHand`**: people drive on the left. The road's points stay the middle of your own lane, and the other lane is on its right. Lines, worn tracks, verges, marker posts, rail and `addSign` follow. `n` still counts metres to your left, so the paved road runs from `-5.95` to `2.35`.
- **`middle`**: `'yellow'` for two yellow lines, `'white'` for one of dashes. White with `leftHand`, yellow without. Most of the world outside the Americas has white.
- **`hills`**: 0 is flat to a clean horizon, 1 is hill country with mountains far off. Heights in the road itself (`road.z`) are drawn either way, up and down 10% on all five surfaces.
- **`land`**: the shape of the real land, as a function that gives the height in metres for a spot in the simulation's metres, or null. Its zero is the same as `road.z`. Measured heights a few metres off are fine, because the land is moved to meet the road. The road always keeps its own heights, the first 12 m beside it stay nearly level for a car that slides off, and from there the ground climbs in a cutting or falls away in a bank until it meets the land. Where hairpins lie closer together than that, each gets less, and where they'd overlap they end at a wall halfway. Points 10 to 20 m apart are enough. It reaches 900 m from the road, so hills drawn farther out should come up from under it there. `hills` does nothing with it.
- **`town`**: 1 is mown lawns, a kerb, a pavement and street trees, and no marker posts. Give one number, or a function for a spot, and it fades over about 24 m. The pavement shows from about a half.
- **`pines`**: up to 0.1 is only leafy trees, 1 only conifers, 0.5 the usual mix. In winter the leafy ones are bare.
- **`dry`**: 1 is desert: dusty ground, scrub and hardly a tree, on every road that isn't white. `dry` already thins out the trees, and `trees` from the climate goes on top of that.
- **`woods`**: `(x, y) => number`, 0 to 1, for where the map has real woods. Trees stand thick there, right up to the road and inside the bend, and a third as many as usual everywhere else. Leave it out for the usual stands and clearings.
- **`mouths`**: `(x, y) => boolean`, true where side streets come in. No marker post stands there and the rail has a gap.
- **`climateAt`** comes from a map of the world's climates in one-degree squares, packed into 7 KB. With the altitude, mountain roads in dry country get their pines, and above the last trees there are few. It can be wrong near a border between two climates. Show `CLIMATE_CREDIT` wherever it's used. `climate/make.ts` makes the map.
- **The map and the table** can ask `paletteAt(id, dry)` for the same colours.

## Good to know

- **Another car:** `if (await car.setBuild(other)) stage.measureCar(car.measures)`. The measures say where the shade falls, where the lamps shine from, where the tyres mark the road and throw things up, and which posts get hit. Leave them out and the stage takes it for the usual SUV.
- **A frozen moment:** `stage.freeze(true)` hangs the flakes and spray in the air. `setTime` still moves them, so dragging back makes the snow or the rain rise.
- **Someone driving live:** call `stage.addMoment(state)` each step instead of `setDrive`. `stage.cutAfter(t)` forgets what came later, for a second try from an earlier moment.
- **Futures:** up to 200 drives. Saved ones are warm white and unbroken. Lost ones are red and break into pieces after they leave the lane. `highlight: index` makes one stand out. `stage.futureAt(x, y)` says which one is under the pointer.
- **Signs:** `stage.addSign({ s: 24, face: { arrow: 'left', plate: '25 MPH' } })`. Use `words: 'BRAKE\nHERE'` in place of the arrow. The result has `set(face)`, `moveTo(s)` and `dispose()`.
- **HTML labels:** place them in `stage.onDrawn(() => { stage.toPage(x, y, height, out); ... })`. It runs after the camera has moved. In `onFrame` they'd trail one picture behind.
- **Changing roads:** `setRoad` holds up the page for about 0.3 s. `await stage.loadRoad(road)` does it in pieces and keeps the old road up until the new one is ready, so no picture shows half a road. The pieces share 8 ms of each picture's time with all other such work on the page (`turn` in `core/pace.ts`), so nothing that's moving stutters. Set the drive and the car after it. Nothing is drawn before the first road: the trees are grown and every shader is built then, which takes about a second, and `loadRoad` waits for that too. Anything added to `stage.scene` later (houses, hills, paint) gets its shaders from `await stage.compileNew()`, called before the first picture with it in, or that picture waits for each shader in turn.
- **A longer road under a moving car:** `loadRoad(longer, { ...scenery, keepView: true })` keeps the camera, the light and the tracks. Points along it must lie where they did on the shorter one.
- **Getting ready out of sight:** `createStage(canvas, look, { behind: () => boolean })`. While that's true, the stage neither draws nor builds while someone drags, scrolls or types elsewhere on the page.
- **Looks** are plain data. Make your own: `{ ...looks.blueHour, fog: 0.004, snowfall: 0.4 }`. Angles count from the road's direction just before the curve.
- **Scenery:** `stage.setRoad(road, { trees: 0.5, house: false, rail: false, poles: false, seed: 3 })`. Same road and seed, same trees.
- **What a car can hit:** marker posts fold over when the car reaches them, and stand up again when time goes back. The rail, the poles and the trees stand farther out the tighter the bend is, 10 m past the road on an 80 m curve, so a car doing up to 60 mph stops short of them. Faster than that, turn the rail off. Signs from `addSign` don't fold, so keep them out of the way.
- **Pointing:** `stage.roadAt(x, y)` gives the spot on the road under the pointer. `stage.toPage(x, y, height, out)` goes the other way, for placing HTML labels.
- **Camera:** `shots` has `chase`, `orbit`, `crane`, `above`, `driver` and `fixed`. A shot is just a function that fills in where to stand and where to look, so writing your own is easy. Set `out.inside = true` in a shot from inside the car, so dragging turns the head. `view.handOver(canvas)` lets people drag to look around. Call `view.settle()` after the car jumps to a new place. The camera stays out of snow and trees by itself.
- **Calm:** with reduced motion turned on, nothing moves unless you move it.
- **Detail:** picked from the graphics chip. Force it with `{ detail: 'low' }`. Either way the number of pixels drops when the graphics chip can't keep up: in one step, at a cut or a pause if one comes along soon. A browser that only draws 30 times a second is left alone. `stage.stats()` shows what is going on.

## How it fits together

| | |
|---|---|
| `stage.ts` | puts everything together and runs the loop |
| `looks.ts`, `place.ts`, `palette.ts` | the skies as data, what each road and its land are made of, and the colours everyone shares |
| `shade.ts` | the one set of light rules every surface shares |
| `ground/` | road line and its bends, one height formula for everything, the land around roads that climb, road strip, terrain, and their material |
| `plants/` | trees and bushes, their pictures for far away, where they stand, and the blades of grass |
| `climate/` | what grows where in the world, and the script that packs the map of it |
| `props/`, `sign.ts` | posts that fold, rail, poles, wires, house, signs |
| `effects/` | flakes, rain, beams, tracks and spray, light trails |
| `mirror.ts`, `shadows.ts`, `surroundings.ts` | what ice and wet asphalt show, what blocks the sun, what the car's paint reflects |
| `pieces.ts` | doing long work a piece at a time |
| `resolution.ts`, `detail.ts` | how many pixels and how much detail this machine can manage |
| `camera.ts`, `carriage.ts`, `carSize.ts` | shots and gliding between them, sitting the car on uneven ground, and how big it is |

Six things worth knowing before changing it.

- The road strip and the wide terrain overlap and wear the same material, which depends only on world position, so you can't see where one ends.
- That material exists five times: one for each kind of ground with everything else left out, and one that can mix them, used only while the road is changing. All are built before the first picture, in the background, because building one later holds up the page.
- Anything that takes longer than a few milliseconds while a road is built is a generator that pauses with `yield` (`pieces.ts`). Keep it that way, and swap in what it made only at the very end of `build`.
- Bends tighter than 25 m are wider. `ground/edges.ts` says where the paving ends, from the simulation's `laneAt`, and the world, the drive and its paint all ask there. The other lane gets less, because it's farther out. The shader still thinks every road has its usual width: each corner is told the place it would have on one (`asUsual`), so lines and kerbs keep their size. Use `edgeAt` and `pastEdge`, not `path.left` and `path.right`, for anything beside the road.
- Anything that lies on the ground must get its height from `ground/heights.ts`. With real land that's `ground/land.ts` underneath, which works out a fine grid beside the road once and then only reads from it. The last 5 m of the strip and the fields lie on top of each other, so there the fields stay 0.3 m lower and have smaller cells. Without that, a field's big flat cells cut across the strip's hollows.
- Grass and splashes have no places of their own. They look up where they stand in a small picture of the strip (`stripMap`), so they cost the processor nothing and a new road needs no new ones.

Rain is the slowest of the five: the road is drawn twice for its reflections, the lamps are on, and spray covers spray. Time that one, sliding, from the chase shot, before adding anything. The tests are in `tests/world.test.ts`.
