# Your own car

Finds the car somebody drives and gives its real size, weight and balance, for the simulation and for the 3D model.

```ts
import { CAR_CREDIT, findCars, STARTERS } from '../../core/cars';

await findCars('2015 f150');   // [{ name: '2015 Ford F-150 crew cab', shape: 'pickup', spec }, ...]
await findCars('rav 4');       // [{ name: 'Toyota RAV4, 2026 to 2027', ... }, { name: 'Toyota RAV4, 2019 to 2025', ... }, ...]
STARTERS;                      // one of each shape, for people who don't look theirs up
```

- At most 8, best first. A year picks that year's car. Without one, the newest of each comes first.
- It puts up with spaces, dashes, nicknames ("chevy", "vw"), engine names ("328i", "rx350"), trim names it doesn't know, and small slips ("toyta corola").
- The list (28 KB) is fetched the first time somebody types. The site never calls the service the data came from.
- Nothing found gives an empty list. It rejects only when the list can't be loaded, and the next search tries again.

## Credit

Show `CAR_CREDIT.text` where cars from the list are used, linked to `CAR_CREDIT.licence`:

> Car sizes and weights: Canadian Vehicle Specifications, Transport Canada. Contains information licensed under the Open Government Licence – Canada.

The second sentence is the one the [licence](https://open.canada.ca/en/open-government-licence-canada) (version 2.0) asks for. It also says not to suggest that the government backs us.

## Where the numbers come from

**Sizes, weight and balance** are Transport Canada's [Canadian Vehicle Specifications](https://open.canada.ca/data/en/dataset/913f8940-036a-45f2-a5f2-19bde76c1252), read through the US road safety agency's [vPIC service](https://vpic.nhtsa.dot.gov/api/) on 13 December 2026: 24,425 versions of cars from model years 2000 to 2027. Trims of one car are merged, and the version closest to the middle speaks for all of them. Crew cab pickups use the short bed, because most have it. Years where little changed are one entry. It covers cars sold in Canada, so a few sold only in the US are missing. Supercars and police cars are left out. Where the data doesn't give the balance, we assume the middle for that shape.

**Height of the centre of mass** isn't in that data. `heights.ts` works it out from the roof, the kind of car, and whether it runs on a battery. The share was fitted to 1,282 cars for which NHTSA published a static stability factor, which is track / (2 x height). Error for nine in ten of those cars:

| | Share of roof height | Within | Cars |
|---|---|---|---|
| hatch, sedan | 0.374 | 2.6 cm | 376 |
| SUV | 0.382 | 3.6 cm | 741 |
| pickup | 0.380 | 4.4 cm | 98 |
| van | 0.376 | 5.2 cm | 33 |
| battery-electric | 0.342 | 8.3 cm | 34 |

**The starters** are the middle of the common cars of each kind sold from 2015 on.

## Building the list again

```
npx vite-node src/core/cars/make/build.ts <folder>
```

It asks for one year at a time, five seconds apart, and keeps the answers in the folder so it never asks twice. Names are in `make/nameplates.ts`, most common first. Anything not named there is left out, and the script prints what that was.
