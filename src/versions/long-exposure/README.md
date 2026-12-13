# Long exposure

One photo that holds a whole drive and a couple of thousand ways it could have gone, as light trails. A photo squashes time flat, so it can't show when it was too late. Lift time out of it and a curtain of light stands on the road. It gets thinner toward the top until one line is left, then none.

## What you do

1. **The photo.** The shutter opens, the car drives, its lights draw the road. You drag the car back to the last moment you could still save it.
2. **The sculpture.** Time lifts up. Higher means acting later. A cut falls from the crash to the last line that stays, then the lines of perfect hands turn orange, so you can see ordinary drivers run out long before they do. Your guess is judged against an ordinary person first.
3. **Pull the strips.** Speed, grip and the curve itself reshape everything under your finger. Your guess stays on its spot on the road, so you can watch it fall behind. Drag up and down to cut through time and count who makes it from there, sideways to turn it, scroll to press it flat.
4. **Take the wheel.** Only headlights. Your drive becomes a blue line in the picture.
5. **Your own road**, and **keep the photo** as a 4500 by 3000 print (smaller on a phone), or send the drive to a friend with your guess in it.

## What a line is

Every line is one simulated drive with the car from `core/sim`. From each of 52 moments, 40 tries (36 and 32 on a phone), and all of them act at that very moment:

- **Ordinary drivers**, six in ten. Their foot takes 0.7 to 1.5 seconds to reach the brake, they use 35 to 75% of the grip, and one in four steers for the wrong place. White when they keep the whole car in its lane.
- **Perfect hands**, the rest. They act at once, know the grip, and try ways like the ones the search found. White in the first photo, orange once the answer is out.

Red ones leave the lane, and they break into dashes where they do. If every one of the perfect hands misses before the last chance, one of them looks harder, because there really is a way out from there. The counts are out of these tries. They aren't anyone's odds, and the page says so.

In the sculpture each try is drawn from a little later on its way than the one before it, so it has a height of its own. That's why the curtain is as dense as there are ways left. Moments with many ways also glow a bit more, which "How we know" says too.

The two places that matter:

- **A person has to brake here.** By hand: one second to react, then 60% of the grip in a straight line until the car is slow enough for the curve. `exposure/facts.ts`.
- **The last line that stays.** Found by the search. It may be a little early, never late. "Too late for any car" is the proof, which is a little later still.

The brightness is physical where it can be: light adds up, a slow car burns brighter than a fast one, and lines light the snow and shine in the ice. The film then fills up one colour at a time, which is why strong red turns orange and yellow. Cold blue light is always you.

## How it fits together

| | |
|---|---|
| `exposure/develop.ts` | drives in, rows of points out. Runs in the workers |
| `exposure/tries.ts` | who tries what from one moment |
| `exposure/facts.ts` | what a photo says, in metres before the curve |
| `exposure/lab.ts` | the workers: newest wish first, spare work when they're idle |
| `picture/studio.ts` | puts the scene together and runs the loop. It only draws when something changes |
| `picture/night.ts` | the shared winter world, with the light of the lines written into its materials |
| `picture/lines.ts` | the lines, drawn from two textures at once so one photo can melt into another |
| `picture/strokes.ts`, `glints.ts` | straight strokes and points of light for the marks |
| `picture/film.ts` | glow, film colour and grain |
| `picture/eye.ts`, `framing.ts` | the camera as a few numbers, and where it stands for each view |
| `picture/fit.ts` | how far back it has to stand so nothing is cut off or behind the words |
| `picture/plainRoad.ts` | a strip of road that bends live while the curve is pulled |
| `picture/press.ts` | the big print, piece by piece |
| `story/show.ts` | what's on the wall: which photo, how far time is lifted, where it's cut |
| `story/story.ts` | the visit from first photo to last |
| `story/hands.ts`, `pulling.ts`, `turn.ts` | dragging the picture, pulling the strips, driving |
| `story/neighbours.ts` | photos taken just beside this one, so a strip follows the finger exactly |
| `story/marks.ts`, `labels.ts` | the marks, and their names on the page |
| `story/place.ts`, `motion.ts` | the roads and where a drive starts, gliding numbers |
| `page/boxes.ts`, `arrange.ts` | where the page's own words are, and a free place for every label |
| `page/` | words, buttons, strips, the wheel, the panels, and a still for when there's no WebGL |

## Good to know

- A row and a point always mean the same try at the same share of its way. That's what makes melting work between different speeds, grips and roads.
- The made-up road has 300 m of straight before the curve. A drive starts as far back as a person would need, so the icier it gets, the farther back it starts. At the wildest settings even that isn't enough, and the page says so next to the distance.
- While a strip moves, the distance a person needs is worked out from the strip itself, so it's always right. The lines come from quick searches and sit between two photos, and the last line has no number until they've caught up. When the strip rests, the full search runs.
- `story/labels.test.ts` hangs the real labels on every bundled road, in four window sizes, at three grips and from three sides, and fails if any two pieces of text touch. The sizes of the page's own words are estimates there.
- In a window under 460 px tall only the essential labels are shown, and the words stay on the left.
- Real roads get no house, and the credit says the scenery is made up.
- `picture/night.ts` adds to the shared materials by replacing a few lines of their shader text. If those lines change in `core/world/shade.ts`, look there first.
- The mirror in the ice gets its own camera in `night.ts`, because the shared one doesn't expect a picture that's shifted up or cut into pieces.
- `page/still.jpg` is a screenshot of the opening photo. Take a new one if the look changes.
- With reduced motion turned on, nothing glides or turns by itself.
- Road shapes © OpenStreetMap contributors. The map itself is served by VersaTiles.
