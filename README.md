# Clinamen

Learn the curves on your own roads.

Everyone says to slow down before a curve. The advice we found doesn't say how far before. Clinamen shows you, on a road you really drive, in your car, on a dry day or in rain, gravel, snow or ice. It's made for new drivers learning their own roads.

Say it KLY-nuh-men. It's Latin, from Lucretius: the tiny swerve of an atom that changes everything after it. `notes/brand.md` has the name, the mark and the colours.

1. **Find your road.** Search a town or a street. A yellow sign stands where you'd start slowing down for each curve. Turn the dial and the signs walk back up the road.
2. **Set it up.** Your curve lifts out of the map onto a wooden board. Set your speed, the road, your car and your tires, and watch the sign move.
3. **Watch it, or drive it.** A car shows you the curve, slowing at the sign. Take the wheel and drive it yourself: slow down at the sign and you make it. If you slide off, time runs back to the spot where nothing could have saved it. Free drive lets you drive the whole road.

## Run it

```
npm install
npm run dev
npm test
npm run build
```

There's no server, key or account. `dist` works on any static host.

## How the answer is found

- A small car model drives the real curve: weight moving onto the front wheels, tires that share their grip between braking and turning, hills when the road has them.
- The driver is an ordinary one. They get 2.5 seconds to notice the sign, then slow down gently to a speed that feels normal in the curve. It also has to work if they're late and the road is worse than usual.
- What moves the sign most is speed and the road, then the tires. The size of the car hardly matters: a heavier car needs more push to stop, but also presses its tires down harder.
- "You'd already crashed here" is painted where a proof says that not even an ideal car with the same grip could have stayed in its lane from there on.

## Checked against real signs

Utah's road agency surveyed the signs on its highways. At 154 of its curve signs, drawn at random, our dry-road speed is within 5 mph of the posted one 136 times (88%). Always guessing the same speed gets at most 40%. The rules were written down before any result was seen, and nothing in the model changed after. On a smaller set from OpenStreetMap, 32 signs mostly in Pennsylvania, it's 78%, and "10 under the limit" does as well there.

This tests the speed on the sign. It doesn't test the distance before it, or snow and ice, because no sign says those. `src/core/sim/check/` has the rules, every sign, the worst misses and the script.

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
- Curve signs in Utah: [Sign Faces](https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/Sign_Faces/FeatureServer), Utah Department of Transportation, for information only and without warranty.
- Weather by [Open-Meteo](https://open-meteo.com), CC BY 4.0.
- Car sizes and weights: Canadian Vehicle Specifications, Transport Canada. Contains information licensed under the Open Government Licence – Canada.
- Finding points of no return by searching many short futures goes back to [viability envelopes](https://www.dgp.toronto.edu/~mac/research/viability-envelopes/index.html) (University of Toronto, 2004).

MIT licence, see `LICENSE`.
