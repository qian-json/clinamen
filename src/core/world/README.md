# The winter world

A country road after snowfall: road, snow, trees, sky, weather, light trails and camera. Every version of the product stands on it. It knows nothing about the page around it.

```ts
import '@fontsource-variable/overpass/wght.css'; // the road-sign typeface
import { createCar } from '../../core/car';
import { createStage, looks, shots } from '../../core/world';

const stage = createStage(canvas, looks.blueHour);
stage.setRoad(road);              // any Road: a made curve or a real one, up to about 2 km
stage.setGrip(0.12);              // ice. 0.3 is packed snow, 0.8 a dry road. Second argument: seconds to slide there
const car = createCar({ contactShadow: false, changed: () => stage.redraw() }); // the stage draws its own shade
stage.addCar(car.object);         // the model places itself on flat ground, the stage fits it to the snow

stage.setDrive(drive);            // tyre tracks and spray for the whole drive
car.setPose(state);
stage.setCar(state);              // shadow, headlights, reflection, and what the camera follows
stage.setTime(state.t);           // tracks, spray and flakes as they were then. Works backwards too

stage.setFutures(drives, { grow: true });          // light trails. Leave out `grow` while dragging
stage.view.go(shots.crane(), { seconds: 2 });      // glide to another shot
stage.setLook(looks.night, 3);                     // crossfade
```

The canvas takes its size from CSS. The stage draws at full speed only while something is going on. Snow that just drifts by gets half the pictures, and after 20 seconds without a touch it comes to rest and drawing stops. Change that with `{ restAfter: seconds }`. `clearDay` has no moving snow, so it stops at once. A hidden tab draws nothing. If you change something in `stage.scene` yourself, call `stage.redraw()`. To play a drive, use `stage.onFrame((dt) => { ...; return playing; })`.

## Good to know

- **A frozen moment:** `stage.freeze(true)` hangs the flakes and spray in the air. `setTime` still moves them, so dragging back makes the snow rise.
- **Someone driving live:** call `stage.addMoment(state)` each step instead of `setDrive`. `stage.cutAfter(t)` forgets what came later, for a second try from an earlier moment.
- **Futures:** up to 200 drives. Saved ones are warm white and unbroken. Lost ones are red and break into pieces after they leave the lane. `highlight: index` makes one stand out. `stage.futureAt(x, y)` says which one is under the pointer.
- **Signs:** `stage.addSign({ s: 24, face: { arrow: 'left', plate: '25 MPH' } })`. Use `words: 'BRAKE\nHERE'` in place of the arrow. The result has `set(face)`, `moveTo(s)` and `dispose()`.
- **HTML labels:** place them in `stage.onDrawn(() => { stage.toPage(x, y, height, out); ... })`. It runs after the camera has moved. In `onFrame` they'd trail one picture behind.
- **Changing roads:** `setRoad` holds up the page for about 0.1 s on a single curve and 0.5 s on 2 km of hills. `await stage.loadRoad(road)` does it in pieces and keeps the old road up until the new one is ready. Set the drive and the car after it.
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
| `looks.ts`, `shade.ts` | the looks as data, and the one set of light rules every surface shares |
| `ground/` | road line and its bends, one height formula for everything, the land around roads that climb, road strip, terrain, and their material |
| `plants/` | trees, their pictures for far away, and where they stand |
| `props/`, `sign.ts` | posts that fold, rail, poles, wires, house, signs |
| `effects/` | flakes, beams, tracks and spray, light trails |
| `mirror.ts`, `shadows.ts`, `surroundings.ts` | what the ice shows, what blocks the sun, what the car's paint reflects |
| `resolution.ts`, `detail.ts` | how many pixels and how much detail this machine can manage |
| `camera.ts`, `carriage.ts` | shots and gliding between them, and sitting the car on uneven ground |

Two things worth knowing before changing it. The road strip and the wide terrain overlap and wear the same material, which depends only on world position, so you can't see where one ends. And anything that lies on the ground must get its height from `ground/heights.ts`.

Spray is the one effect that can cost real time, because its puffs cover each other. Before adding more of them, time a 36 mph crash from the chase shot, about 2 s after the car leaves the lane. The tests are in `tests/world.test.ts`.
