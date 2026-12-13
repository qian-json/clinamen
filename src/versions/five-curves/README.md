# Five curves

A short game with one rule: stop the car while it can still be saved. Each curve is a winter travel poster of a real road. You press once. The last chance is painted on the road, and your miss in seconds comes up from behind the mountains. Then the camera keeps backing up, to where a person with ordinary hands has to start slowing.

Open it at `/src/versions/five-curves/`.

## How it plays

- The first curve is already running when the page opens, and it runs again until somebody presses.
- A press is told in two shots. First the camera stays right behind the car. Too late, and the tries shoot out one after another while the sky counts them, each leaves a stake where it left the lane, and the car goes the same way. Then it backs up the road, past you, past the last chance, to "Start here".
- The truth is always a stretch, never a point. For the last chance it runs from the last way out the search found to the moment a perfect car is lost too. A press inside it counts as right, and then the car is let go from the bar and holds. Early and late are measured from the two ends.
- After that comes one reason, drawn as solid bars side by side on the same road.
- The order matters. Ice, then the same ice and speed on a tighter bend, then fast on packed snow, then very fast on a wide icy bend, then slow in the dark. The last chances run from about 30 to 300 feet before the bend, so no single distance or count gets you through.
- The second five are new roads and a question people can use: where would you have to start slowing?
- "Drive it yourself" is one short beat. The sky shows your speed falling until the bend holds it. Then the same road without the bar: you find the spot, and see how far off you were.
- The ending lines up your five cars on five roads drawn to one scale, with the bends in a row. It says what it counted, doesn't call five presses progress, and never tells anybody off for a press that was soon enough for a real driver. The link gives a friend the same five with your car next to theirs.
- "For a class": two to six teams call out, somebody taps their number or presses 1 to 6.
- "Your road": a map, fifteen stored curves or one you make up, with sliders. Both marks follow the sliders, but only after a first guess. The weather follows the surface.

## How it's put together

| | |
|---|---|
| `main.ts` | wires everything and makes sure only one part runs at a time |
| `game/curves.ts` | the ten curves: road, speed, surface, poster, camera |
| `game/round.ts` | one run and how a press is judged |
| `game/person.ts` | real hands: the hand formula, a model driver who does the same, and the foot and steering that help whoever takes the wheel |
| `game/film.ts` | which drive plays after a press, so it never says one thing and shows another |
| `game/show.ts`, `explain.ts`, `driving.ts` | what moves on the road: the run and the truth, the reasons, somebody at the wheel |
| `game/five.ts`, `room.ts`, `own.ts` | one player, a class, your own road |
| `game/why.ts`, `tell.ts`, `lessons.ts`, `habits.ts` | the reasons, the words about a press, what five misses say, and lazy habits to compare with |
| `scene/inks.ts` | every colour. A poster is a handful of flat inks, lit or shaded, nothing between |
| `scene/shade.ts` | the light rules all surfaces share: one hard shadow edge, haze in steps, a wedge of headlight |
| `scene/camera.ts`, `shots.ts` | a lens that slides instead of tilting, so the horizon stays put and trees stay upright, and where to stand |
| `scene/trails.ts`, `stakes.ts` | tyre marks, the tries, and the stakes they leave behind |
| `scene/sky.ts`, `backdrop.ts`, `drawing.ts` | sky, the giant words, and the ridges that stand in front of them |
| `page/` | the paper strip, flags, sliders, the map, pictures to keep, and the two reading pages |

## Good to know

- Numbers about a curve come from the engine each time the page runs. Only the list of checks in `page/know.ts` is written down, copied from the engine's README.
- Real hands take 0.7 to 1.5 seconds to react (Green, 2000) and brake with 60% of the grip. The distance is worked out by hand and by driving the car model, and everything shows the longer of the two. The model driver needs less road, because the first metres of a bend are still gentle. The stripes after the bar end where only a quick model driver still makes it.
- `habits.ts` also finds the luckiest single distance, count and speed rule for each set. A test keeps them all at least 0.9 seconds off.
- When you drive, the car keeps its lane by itself for as long as the tyres can, and hands turn the wheels on top of that. Let go and it comes back, hold on for a second and a half and it's out. Holding the brake gives you a steady foot that eases off once the bend holds your speed. Tests check on all ten curves that braking at the bar and holding on always works.
- The tries on the road are up to 56 drives from the engine's `futures`. The number in the sky is how many the search really tried from that moment.
- The map, the class game and the reading pages are fetched quietly after the first picture, so they also open without a network.
- In CSS, don't put a `font-stretch` after a `font` shorthand. The build folds them into a rule browsers throw away.
- Words for the sky use `|` where a tall screen may break the line. The ridge may cut into the name of a place, never into a verdict.
- The engine has no hills, so there's no downhill curve.
- Headlights reach 40 m because that's how they're drawn. The night reason depends on it, and the page says so.
- On "Your road", a road that starts too close to its bend gets a straight piece in front. At the very top of both sliders the bar can still lie before that piece begins.
- Scenery is drawn and doesn't match the real places. Road shapes are real, © OpenStreetMap contributors.

Tests: `npx vitest run src/versions/five-curves`.
