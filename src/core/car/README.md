# The car

A small wagon, about 4.5 m long and 1.85 m wide, that you can pose, light and paint. It works in any three.js scene, with or without fog, tone mapping or an environment map.

```ts
import { createCar } from '../../core/car';

const car = createCar({ paint: '#2f5d7c' });
scene.add(car.object);
car.setPose(state);                         // any CarState from the simulation
car.setLights({ head: 1, day: 1, tail: 1, brake: state.brake });
await car.ready;                            // only if you want to wait until it shows
```

On the winter stage, which makes its own ground shade and only draws when asked:

```ts
const car = createCar({ contactShadow: false, changed: () => stage.redraw() });
stage.addCar(car.object);
```

## Options

| | |
|---|---|
| `paint` | any three.js colour |
| `detail` | `'auto'` (the default) draws a simple car when it is small in the picture. `'high'` and `'low'` force one |
| `contactShadow` | the soft dark patch on the ground. On unless you pass `false` |
| `changed` | runs when the car changes by itself: its shape arrived, or the detail switched |

## Good to know

- **Place:** the car points along +x. Its origin is on the ground under the centre of mass. `height` in the pose lifts it onto a road that isn't flat.
- **Wheels** roll by `u` and `t`, backwards too when time runs backwards. `locked: true` stops them, for hard braking on ice. `spin` sets the angle yourself. `car.wheels` are the four wheel centres, front left first, for tracks and spray.
- **Lean and dive** come from `ax` and `ay`, or are guessed from the pedals and the turn. `roll` and `pitch` take over.
- **Lights** are numbers from 0 to 1: `head`, `day`, `tail`, `brake`, `reverse`, `left`, `right`. Any you leave out go dark. They glow but don't light the road. That is the scene's job.
- **Loading:** nothing shows until the simple shape (20 KB) is here. The full one (117 KB) replaces it when it arrives. If neither loads you get a plain block car, and `ready` gives `false`.
- **Many cars** share one set of shapes. Each has its own paint and lamps. `dispose()` frees what belongs to that car.
- **The ground shade by itself:** `contactShadowTexture(width)` is a texture with the shade in its alpha, `SHADOW` says how big a patch of ground it covers, and `contactShadow()` is a finished mesh.

## How it's made

The page only reads two shape files. They come from `make/`, which models the car in code: curves for the side view, plan and cross-section become one smooth solid, that solid is cut into paint, glass, lamps and trim, and the triangles nobody would miss are removed. After changing anything in there, or the order of the lists in `swatches.ts`, run this from the project root (about a minute):

```
npx vite-node src/core/car/make/bake.ts
```

| | |
|---|---|
| `car.ts`, `body.ts`, `wheels.ts` | the car you use, its meshes, and steering and rolling |
| `materials.ts`, `lamps.ts`, `glow.ts`, `swatches.ts` | paint, glass, lamps, halos, and the list of other surfaces |
| `load.ts`, `unpack.ts`, `standIn.ts` | fetching and reading the shape files, and what shows if that fails |
| `shadow.ts` | the ground shade |
| `make/shape.ts`, `make/regions.ts`, `make/cuts.ts` | the shape, where lamps, doors and windows are, and what each is made of |
| `make/bodywork.ts` | turns those three into triangles |
| `make/fittings.ts`, `cabin.ts`, `wheel.ts`, `lamps.ts`, `plates.ts`, `seams.ts` | everything bolted on |
| `make/mesh.ts`, `sculpt.ts`, `part.ts`, `curves.ts`, `shade.ts`, `place.ts`, `pack.ts` | the tools it's built with |
