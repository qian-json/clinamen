# The car

Five cars you can pose, light, paint and swap: a small hatchback, a sedan, an SUV, a pickup and a minivan. They work in any three.js scene, with or without fog, tone mapping or an environment map.

```ts
import { createCar } from '../../core/car';

const car = createCar({ shape: 'pickup', paint: '#2f5d7c' });
scene.add(car.object);
car.setPose(state);                         // any CarState from the simulation
car.setLights({ head: 1, day: 1, tail: 1, brake: state.brake });
await car.ready;                            // only if you want to wait until it shows
```

With a `spec` it takes on a real car's length, width, height and wheelbase. An `OwnCar` from `core/cars` has both parts:

```ts
const [mine] = await findCars('2015 f150');
const car = createCar({ ...mine, paint: '#d01512' });
await car.setBuild(other);                  // becomes another car, in the same place
```

On the winter stage, which makes its own ground shade and only draws when asked:

```ts
const car = createCar({ contactShadow: false, changed: () => stage.redraw() });
stage.addCar(car.object);
```

## Options

| | |
|---|---|
| `shape` | `'hatch'`, `'sedan'`, `'suv'` (the default), `'pickup'` or `'van'` |
| `spec` | a `CarSpec`. Without one the car has the size it was modelled in |
| `paint` | any three.js colour |
| `detail` | `'auto'` (the default) draws a simple car when it is small in the picture. `'high'` and `'low'` force one |
| `contactShadow` | the soft dark patch on the ground. On unless you pass `false` |
| `changed` | runs when the car changes by itself: its shape arrived, or the detail switched |

## Good to know

- **Place:** the car points along +x. Its origin is on the ground under the centre of mass, so a spec with more weight in front sits further back. `height` in the pose lifts it onto a road that isn't flat.
- **Changing cars:** `setBuild({ shape, spec })` leaves the old car standing until the new one has loaded, then swaps them between two pictures. It gives `true` once the new car shows, and `false` if it couldn't load or you asked for another meanwhile. Paint, lights, pose and detail carry over. `preloadCar(shape)` fetches one ahead of time.
- **Sizes:** `car.measures` has the ends of the car, its width and height, axles, track, tyre radius and where each lamp glows, all for the car that is showing. It is right from the first moment, before anything has loaded.
- **Stretching** is even at first, wheels included. The rest goes into the doors, the ends and the part above the wheels, never into the metal round a wheel. The wheels stay round and in the middle of their arches.
- **Wheels** roll by `u` and `t`, backwards too when time runs backwards. `locked: true` stops them, for hard braking on ice. `spin` sets the angle yourself. `car.wheels` are the four wheel centres, front left first, for tracks and spray. They stay the same four objects when the car changes.
- **Lean and dive** come from `ax` and `ay`, or are guessed from the pedals and the turn. `roll` and `pitch` take over.
- **Lights** are numbers from 0 to 1: `head`, `day`, `tail`, `brake`, `reverse`, `left`, `right`. Any you leave out go dark. They glow but don't light the road. That is the scene's job.
- **Loading:** only the shape you ask for is fetched. Nothing shows until its simple version (about 20 KB) is here. The full one (about 115 KB) replaces it when it arrives. If neither loads you get a plain block car in the right size, and `ready` gives `false`.
- **Many cars** share one set of shapes. Each has its own paint and lamps. `dispose()` frees what belongs to that car.
- **The ground shade by itself:** `contactShadowTexture(width, measures)` is a texture with the shade in its alpha, `shadowSize(measures)` says how big a patch of ground it covers, and `contactShadow(measures)` is a finished mesh. Without `measures` you get the SUV's.

## How it's made

The page only reads the files in `shapes/`. They come from `make/`, which models the cars in code. Each car is one description in `make/designs/`: curves for the side view, plan and cross-section, and outlines for its lamps, windows, doors and trim. The rest of the folder turns a description into a car. The curves become one smooth solid, that solid is cut into paint, glass, lamps and trim, and the triangles nobody would miss are removed. A new car is a new file in `designs/`.

After changing anything in there, or the order of the lists in `swatches.ts`, run this from the project root. It takes about a minute for each car. Name one or more to bake only those.

```
npx vite-node src/core/car/make/bake.ts pickup van
```

The designs are our own and stand for a kind of car, not a brand. Their proportions follow the middle of the common cars of each kind in the list that `core/cars` uses.

| | |
|---|---|
| `car.ts`, `body.ts`, `wheels.ts` | the car you use, its meshes, and steering and rolling |
| `fit.ts`, `sizes.ts` | stretching to a real car, and how big each shape is |
| `materials.ts`, `lamps.ts`, `glow.ts`, `swatches.ts` | paint, glass, lamps, halos, and the list of other surfaces |
| `load.ts`, `unpack.ts`, `standIn.ts` | fetching and reading the shape files, and what shows if that fails |
| `shadow.ts` | the ground shade |
| `make/design.ts`, `make/designs/` | what a description holds, and the five of them |
| `make/shape.ts`, `regions.ts`, `cuts.ts` | the solid, where lamps, doors and windows are on it, and what each is made of |
| `make/bodywork.ts` | turns those three into triangles |
| `make/fittings.ts`, `cabin.ts`, `wheel.ts`, `lamps.ts`, `plates.ts`, `seams.ts` | everything bolted on |
| `make/mesh.ts`, `sculpt.ts`, `part.ts`, `curves.ts`, `draw.ts`, `shade.ts`, `place.ts`, `measure.ts`, `model.ts`, `pack.ts` | the tools it's built with |
