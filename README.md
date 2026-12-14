# Already Crashed

Everyone says to slow down before a curve. The advice we found doesn't say how far before. This site shows you: on a road you really drive, in your car, on a dry day or in rain, gravel, snow or ice.

1. **Find your road.** Search a town or a street. A yellow sign stands where you'd start slowing down for each curve. Turn the dial and the signs walk back up the road.
2. **Set it up.** Your curve lifts out of the map onto a wooden board. Set your speed, the road, your car and your tyres, and watch the sign move.
3. **Drive it.** Slow down at the sign and you make it. If you slide off, time runs back to the spot where nothing could have saved it.

## Run it

```
npm install
npm run dev
npm test
npm run build
```

There's no server, key or account. `dist` works on any static host.

## How the answer is found

- A small car model drives the real curve: weight moving onto the front wheels, tyres that share their grip between braking and turning, hills when the road has them.
- The driver is an ordinary one. They get 2.5 seconds to notice the sign, then slow down gently to a speed that feels normal in the curve. It also has to work if they're late and the road is worse than usual.
- What moves the sign most is speed, then the road, then the tyres. The size of the car hardly matters: a heavier car needs more push to stop, but also presses its tyres down harder.
- The spot where it was too late comes from a search through hundreds of ways to drive, plus a proof that not even an ideal car could have stayed on after it.

`src/core/sim/README.md` has the model, the sources for every grip number, how well it matches the hand formulas, and what it leaves out.

It's a model. Real grip can't be known from a map, so drive for the road you see.

## Where things are

| | |
|---|---|
| `src/core/sim` | the car, the road surfaces and where to slow down |
| `src/core/world` | the 3D road in five kinds of weather |
| `src/core/car`, `src/core/cars` | five car shapes, and the sizes of about 1,100 real cars |
| `src/core/road` | real roads from map data |
| `src/app` | the site: map, table and drive |

## Credits

- Roads and places © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), served by [VersaTiles](https://versatiles.org).
- Heights: [Mapzen, USGS and others](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
- Weather by [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- Car sizes and weights: Canadian Vehicle Specifications, Transport Canada. Contains information licensed under the Open Government Licence – Canada.
- Finding points of no return by searching many short futures goes back to [viability envelopes](https://www.dgp.toronto.edu/~mac/research/viability-envelopes/index.html) (University of Toronto, 2004).

MIT licence, see `LICENSE`.
