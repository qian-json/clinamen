# The engine

Every number on screen comes from here. No browser code, no 3D code. It runs in a worker, in Node and in tests, and the same question always gets the same answer.

## Where to slow down

```ts
import { createSim, gripOn, mphToMps, paceFor, roughSlowDown } from '../core/sim';

const sim = createSim();
const setup = { speed: mphToMps(45), grip: gripOn('snow', 'winter'), surface: 'snow', car: mine.spec, step: mphToMps(5) };
show(roughSlowDown(road, setup));             // at once, while a knob turns. Every answer is kept, per road
void sim.roughAhead(road, setups);            // the ones a knob will ask for next, worked out off the page and kept
const sign = await sim.slowDown(road, setup); // the full answer. null means a newer question replaced it
if (sign?.kind === 'slow') {
  // sign.start: start slowing here. sign.speed: be down to this when the curve begins. sign.tooLate: the last spot.
  const speedAt = paceFor(road, setup, sign);  // what to be doing at any spot, bends on the way included
}
```

Use the road's real shape and hills. All spots are metres along the road, the same as `road.curve.start`.

- **`bend`** is there when an earlier bend is the reason `start` is where it is. `start` is before that bend, `bend.start` and `bend.end` say where your speed is too much for it, and `bend.speed` is what to be down to when it begins. `speed` is still for our own curve, and can be higher than `bend.speed`.
- **`start` can be below 0.** Then the stretch of road you have is too short: the place to start slowing is that many metres before it begins. `tooLate` can be below 0 for the same reason.
- **`tooLate` equal to `road.curve.start`** means they'd stay in their lane without slowing at all.
- **`fine`** means this speed already suits the curve and the last seconds before it. `speed` is what a sign would say, never less than they're doing.
- **`parts`** says what the metres from `start` to our curve are for: `notice` (2.5 seconds, less when there's little to slow down), `slowing` on a usual day, `spare` for a worse day, and `after`, from an earlier bend to our curve. They add up to exactly that distance. `spare` is usually 0 on a dry road, where comfort asks for more than the worst day does.
- **`unsure`** means there's nothing to put on a sign that would hold on the worst day. `why` is `tooSlippery` when the tyres can't do it, as on a hill nearly as steep as the worst ice can hold a car on, and `notFound` when it's something else: the simulated car kept leaving its lane, or the map draws it tighter than that car can turn. `nobody` is true when even a perfect foot on the brake 1.5 km ahead wouldn't get the car round that day. `usual` is the answer for a usual day, if there is one, and `worksAt` is the highest lower speed that has a real answer. Often there's none: slower doesn't help on a hill the tyres can't hold.
- **`setup.step`** puts every speed on a sign at the nearest of its steps, at least one, and the whole answer is worked out for that speed. When the nearest one doesn't work out on a bad day it's the step below. `start` still moves smoothly as the speed they come with changes.

`sim.ignoring(road, setups, from)` says how it ends for someone who holds their speed and only steers, once for each setup: `round`, `wide` (a wheel over the line) or `crash` (half the car out of its lane, or sliding sideways). Give it one setup for each surface, with the same speed, and the `from` of the real drive.

### How the spot is worked out

A sensible driver, not a perfect one. `sensible.ts` has the numbers.

**Speed for the curve.** Two limits, rounded off where they meet. What feels normal: a side push of 0.26 of your weight up to 20 mph, 0.23 at 27.5 and 0.19 from 35 up. Those are the ball-bank limits US curve signs are set with (16, 14 and 12 degrees [1, 2]). And what the tyres allow: 80% of the grip on the worst day this surface has. On a dry road the first one decides, on ice the second.

A sign rounds to the nearest step, like real ones, as long as that uses no more than 88% of the worst grip. Holding a lane with a hand's width to spare stops working at about 90%, so there isn't more to be had. Before a 5 mph sign goes up, the simulated car drives the curve at 10 on the worst day, and only when that fails it's 5. That leaves bends under about 25 m radius and a few steep ones, on ice.

**Where to start.** The earlier of two spots:

- *A normal day.* 2.5 seconds to notice and get a foot on the brake, the time US road designers allow [3]. Then slowing at up to 10 ft/s² (3.05 m/s²), which is what US curve warning signs are placed for [2], or 60% of what the tyres and the hill allow when that's less.
- *A bad day.* The road is as slippery as that surface gets (`least`), they act the whole 2.5 seconds late, and then stamp on the brake. They still have to be down to the curve's speed half a second before it begins, with 85% of what the brakes could do.

As a check, the official rule for placing curve signs [2] gives 286 ft for slowing from 45 to 30 mph (our sum, from its 2.5 s and 10 ft/s²). Ours on a dry road is 318 ft, to 29.3 mph, done half a second before the curve.

For a change of only a few mph the 2.5 seconds shrink, down to nothing for no change, so a sign grows out of the curve instead of popping up 40 m away.

**Earlier bends.** We walk back from the curve, letting the speed rise as fast as braking could bring it down, and never above what a bend allows. The spot is where that reaches the speed they come with, and where the 3.5 seconds before it can be driven at that speed too. Otherwise the next bend back is part of the same story and the walk goes on. In bends only the tyres count, not comfort, and braking counts for much less, because a tyre that turns has little left. So on a winding road the answer can jump when a speed first makes an earlier bend matter. On a single curve it never jumps or turns back (`tests/simSlowDown.test.ts` turns every knob).

**Hills.** Heights come from surveys with a point every 10 to 30 m, a few metres off, so a slope is taken over 120 m of road and capped at 10%. Every way down counts in full. A climb counts as level: it would help, but not surely enough to shorten a warning. The drive itself feels both.

**The full answer** lets the simulated car drive it: a sensible driver on a usual day and on the worst one, and the late one who stamps on the brake. All of them must stay in their lane with 20 cm to spare, and the sensible one has to be down to the sign's speed when the curve begins, give or take 2 mph. If that fails, it's worked out again: a step less on the sign, a little less speed in the bends before, or a little less trust in the brakes, whichever went wrong. The instant answer is the same formulas without the drive.

**Hairpins.** Real tight bends are built wider than the road before them, so the lane is too: 25 / radius metres, less 1, between 25 m and 5 m of radius, and back to 3.6 m over 25 m of road. That's always a bit less than French road design gives [15, 16]. From a radius of 25 m up nothing is different. `laneAt(road, s)` gives the width, and everything that asks who's still in their lane uses it. In bends like that people look less far ahead, and the wheels turn as far as real ones do [17, 18]. Where the map draws a lane tighter than 80% of the car's own tightest turn, no number would mean anything, and the answer is `notFound`.

### What moves it

Flat curve of 80 m radius, middle car of the five. Metres before the curve to start slowing, with exact speeds (no `step`):

| At 45 mph | Dry | Rain | Gravel | Snow | Ice |
| --- | --- | --- | --- | --- | --- |
| All-season | 97 | 102 | 106 | 146 | 390 |
| Winter | 97 | 104 | 106 | 122 | 292 |
| Worn | 97 | 117 | 108 | 166 | 427 |
| *Speed for the curve, all-season* | 29 mph | 29 | 29 | 25 | 14 |

| All-season | Dry | Rain | Gravel | Snow | Ice |
| --- | --- | --- | --- | --- | --- |
| 30 mph | 3 | 7 | 7 | 58 | 175 |
| 40 mph | 77 | 81 | 83 | 113 | 312 |
| 60 mph | 167 | 179 | 189 | 262 | 654 |

**Speed and the road move it most, then tyres.** From dry to ice at 40 mph is 235 m. From 30 to 60 mph on a dry road is 164 m. On ice, winter tyres save 98 m, and in rain worn ones cost 15 m.

**The car itself hardly matters.** From small car to van the spot moves 0 m on dry, rain, gravel and snow and 8 m out of 390 on ice. `tooLate` moves 1 to 3 m, because a wider body runs out of lane sooner. A heavy car needs more push to slow it but also presses its tyres down harder, and the two cancel. In AAA's wet tests a pickup on new tyres stopped in 198 ft and a family car in 209 [4].

### Checked on real roads

197 curves: the 15 built-in ones, 58 on a Colorado pass and 124 around Montpelier, Duluth and Asheville. Each flat and with its real heights, at eight speeds from 25 to 60 mph, all-season tyres, an SUV and signs in steps of 5 mph. The car sets off 3 seconds before `start` and obeys, once on a usual day and once on the worst that surface gets.

| Surface | Answers | Left the lane | `unsure` | Instant and full answer more than 10 m and 5% apart | Signs at 5 mph |
| --- | --- | --- | --- | --- | --- |
| Dry | 3152 | 0 | 0 | 0% | 0 |
| Rain | 3152 | 0 | 0 | 0.2% | 0 |
| Gravel | 3152 | 0 | 0 | 2.5% | 0 |
| Snow | 3152 | 0 | 0 | 3.0% | 0 |
| Ice, flat | 1576 | 0 | 8 | 4.2% | 36 of 1529 |
| Ice, with hills | 1576 | 0 | 285 | 3.8% | 51 of 1263 |

Every `unsure` one is `tooSlippery`. In 269 runs on the worst ice the car couldn't climb the hill and slid back down, which no sign can help. `tooLate` is rougher in the instant answer: on ice it's more than 15 m off in about a third of them. The number on the sign changes between the two in about 2% on gravel, snow and ice.

The same again for other cars and tyres, on 60 of those curves at 25, 35, 45 and 60 mph, with the road, the question and the start of the drive made by the site's own code: a small car, a pickup and a van, each on all-season, winter and worn tyres. 21,600 answers, 42,638 drives, none out of the lane. 281 were `tooSlippery`, all on icy hills.

### Checked against real signs

Utah's road agency surveyed the signs on its highways. At 154 of its curve signs, drawn at random, our dry-road sign is within 5 mph of the real one 136 times (88%), and on average 0.2 mph lower. Always guessing the same speed gets at most 40%. The rules for which sign belongs to which curve, and what's left out, were written down before any result was seen, and nothing in the model was changed after. On a smaller set from OpenStreetMap, 32 signs in Vermont and Pennsylvania, it's 25 of 32 (78%), about 4 mph too high on average, and "10 under the limit" does as well there. This tests the speed on the sign, not the distance before it, and not snow or ice. `check/` has the rules, the worst misses, every sign and the script. It isn't part of the site.

### Checked on hairpins

159 bends tighter than 30 m on Lombard Street, Snake Alley, the Stelvio, Trollstigen and the Transfagarasan, both ways, with their real heights. Coming at 60 km/h, an SUV gets an answer at 146 of them on dry road and in rain, and at 145 on snow. At the other 13, all on the inside of hairpins on the Stelvio, the map draws the lane at a radius of 1 to 3 m, and the answer is `notFound`. In 4,240 answers on all five surfaces, flat and with hills, for an SUV, a small car and a pickup, nobody who obeys leaves the lane on a usual day or the worst one.

## Too late, and the last chance

To let someone drive, use `takeWheel(road, startState(road, setup, from), setup)` and call its `drive({ steer, brake, gas }, seconds)` every picture. Its `ending` says how it went: `cleared`, `stopped`, `left` or `spun`. Stopping before the curve counts as `saved`, so check for `cleared` before saying someone made it round. `holdSpeed(speed, now, grade)` gives the pedals that keep a speed, up and down hills.

`sim.hopeless(road, player.record(), setup)` says from when on nobody could have kept that car in its lane: `t` in seconds and `s` in metres along the road. It's the proof below and nothing else, so it's quick. Only the last stretch inside the lane counts. Someone who puts a wheel over the line and comes back starts fresh.

`sim.lastChance(road, drive, setup)` also searches for the last moment that still had a way out, and gives it: `t`, `way`, `hopelessFrom`, `curveAt`, `leavesAt`. That's a perfect driver's last chance. `slowDown(...).tooLate` is the ordinary one's, and comes sooner.

**If the worker doesn't answer.** When it can't start, or hasn't said anything 5 seconds after it was first needed, the same work moves to the page and the waiting questions get their answers there.

**One clock.** Every time in a `Drive`, a `Hopeless` or a `LastChance` counts from that drive's own first frame. Only `CarState.t` keeps counting across drives.

## The car

Both front wheels act as one and both rear wheels act as one. It moves in steps of 0.01 s.

- **Grip is one budget.** A tyre carrying load N can push at most `grip x N` in total. If braking uses a share k, turning gets at most `sqrt(1 - k²)` of it.
- **Sideways push** follows the magic formula, `sin(1.5 atan(y))`, where y grows with how far the tyre points away from where it's going. It peaks, then drops to about 71% once the tyre really slides. On ice the peak comes at about 4 degrees, on a dry road at about 8.
- **Any car.** `Setup.car` sets the axle distances, weight split, height of the centre of mass, body size and air drag, worked out once per car in `machine.ts`. Turning inertia follows the axle distances. Every car is taken to have brakes and an engine to match its weight. Without a car it's the usual one, and the numbers are the same to the last digit as before cars could be chosen.
- **Weight moves forward under braking**: `h / wheelbase x slowing`, so the front gains grip and the rear loses it.
- **Anti-lock brakes** hold braking at 98% of the grip, which leaves about a fifth for steering. The pedal asks for a set slowing (full is 10 m/s²), so a foot that's normal on a dry road asks for far too much on ice.
- **Hands and feet take time**: the front wheels turn at most 0.7 rad/s, and a pedal takes 0.2 s.
- Air drag, rolling drag and engine braking are in. Past the shoulder, deeper and deeper snow pushes back on each axle, or grass and dirt, which hold far less.
- **Hills** pull the car along the road. The slope is read from the heights over 120 m and never taken as steeper than 10%.

Each step moves the car exactly as a point under constant push would move. That keeps it from gaining energy, and it makes the proof below hold for the simulated car with no rounding to excuse.

## Roads and tyres

| | Grip | On a day like that | Why |
| --- | --- | --- | --- |
| Dry | 0.8 | 0.7 to 0.9 | Dry concrete measured 0.77 to 1.01 [5]. Finland's road-safety agency counts on 9 m/s², about 0.92 [6]. |
| Rain | 0.55 | 0.4 to 0.65 | 12 sets of new all-season tyres on 1 mm of water: 209 ft from 60 mph for a car is 0.58, and 0.51 to 0.54 sideways [4]. |
| Gravel | 0.5 | 0.4 to 0.6 | See below. Was 0.45. |
| Snow | 0.28 | 0.2 to 0.35 | Packed snow at -6 °C: 0.35 braking, 0.38 cornering [7]. Another study: 0.10 to 0.30 on snow and ice together [8]. We stay under the first. |
| Ice | 0.12 | 0.06 to 0.18 | 0.09 on bare ice at -6 °C [7], 0.06 to 0.13 worked out from stops on glare ice [9], 0.15 used by [6]. 0.12 is at the kind end of what was measured, which is why the sign plans for 0.06. |

| Tyres, next to all-season | Dry | Rain | Gravel | Snow | Ice |
| --- | --- | --- | --- | --- | --- |
| Winter | 0.93 | 0.95 | 1 | 1.3 | 1.4 |
| Worn to about 4/32 inch | 1 | 0.7 | 0.95 | 0.85 | 0.9 |

- **Worn in rain** is well measured: 43% longer stops and a third less side grip [4]. Was 0.75.
- **Winter on snow**: 35% shorter stops would be 1.54 [10]. In one small test new winter tyres stopped in 27 m and new all-seasons in 31 m, which is 1.15 [11]. 1.3 is between them.
- **Winter on ice** is the least certain. One study found winter and all-season tyres "very similar" on smooth ice, and that temperature alone changes grip about twofold [8]. Two shop tests we only saw quoted came out at 1.5 and 1.9. With 1.4, winter tyres get 0.17, close to the 0.165 worked out from stops on a frozen lake. Was 1.3.
- **Worn on snow**: all-seasons worn 75% stopped in over 34 m where new ones took 31 m, about 0.9 [11]. We take a bit less. Was 0.75, which was too harsh.
- **Winter on dry and wet roads**: a test found they brake a bit worse than all-seasons [12]. 0.93 and 0.95 are our guesses at how much. So are the gravel column and worn tyres on ice.

**Gravel** is more than a number. In NHTSA's tests of nine cars, loose gravel was the one surface where anti-lock brakes made stops longer, by 27% on average [13], and another study found the same every time [14]. A locked wheel piles up stones in front of it. NHTSA's locked-wheel stops on graded gravel came out at 0.59 to 0.66 (we only saw that quoted). Taking off the 27% leaves 0.46 to 0.52. So the model has 0.5, anti-lock brakes that reach 92% of it, tyres that slide 60% further before they push their hardest, and lose little by sliding on. The last two are our estimates.

**Beside the road** there's snow in winter, as before, and otherwise grass and dirt with a steady drag of 1.2 m/s² and 25 to 50% less grip than the road. Those are estimates too. They only decide where a car that's already off ends up.

## The ordinary driver

Looks about a second ahead and steers for the middle of the lane, as they learned on dry roads. Nobody tells them the grip. When the car turns less than the wheel promises and slips outward toward an edge that's close, for 0.35 s, they steer more, lift, and 0.3 s later stamp on the brake. They never slow down on purpose, because "what if you take it at this speed?" is the question. On a hill they use the pedals to hold their speed.

`carefulDriver(grip)` is the same person when they know the road is slippery: they look further ahead, up to 1.6 s on ice, steer more softly and don't panic. The slowing-down answers use that one. While braking it keeps a touch of gas on, which takes the engine's drag off the front wheels. Many newer cars do that by themselves. The ordinary one starts to weave on the slickest ice in long curves, however slow they go.

## What "saved" means

1. The whole body, 4.5 m by 1.85 m for the usual car, stays in the lane the entire time. It may reach 0.15 m past the edge, about the width of a painted line.
2. It doesn't spin.
3. It ends well: stopped, or past the curve in control. On a hill the tyres must be able to hold it there.

A way out is only reported after that full drive has been recorded and checked.

## The last chance

**Search.** From one moment, a driver with perfect reflexes tries up to about 900 plans. First 64 varied ideas (brake, then use the lane). Then CMA-ES improves the best one. Then it improves what the tyres do moment by moment, with no line in mind. Failing plans cost about 50 microseconds each.

Plans also hold a little gas while braking, about 8% of the pedal on ice. That cancels engine braking, like shifting to neutral. It matters: on ice, engine braking on the front wheels can use up most of the grip they need to steer. Without it the last chance at 29 mph in the table below came out 0.6 s too early.

**Why one last moment makes sense.** If there's a way out now, there was one earlier too: do what this driver did until now, then take it. So the truth switches from yes to no once. We halve the gap, then look harder just after it, until two later moments in a row come up empty. The search can miss something, so the real last chance may be a little later than `t`, never earlier.

**Proof.** `hopelessFrom` is not a search. Replace the car by a point that can push with full grip in any direction at once. After t seconds it is within `½ a t²` of where it would have coasted. If that circle misses the lane, nobody could have stayed in. The sharper version we use also checks an earlier moment against the inside edge. `bound.ts` walks through why each step is safe. The true last chance is between `t` and `hopelessFrom`.

To test the proof, we let the ideal car try to beat it. On 40 random curves it never did. Its own last chance came 0.15 s before the proof in the middle case and 1.1 s in the worst, on a wide, gentle curve. `tests/simBound.test.ts` repeats this on six curves. Most of the rest is real: a car can't change its push in an instant the way a point can.

**The proof on a hill.** The pull of the hill is added to the circle: it's centred on where the car would roll, and grows by however much the pull can differ over the road it could reach. The car may also get faster than it is now, up to what the drop ahead can add. All of that only makes the proof more careful, so on a way down the gap between the two answers grows. At 28 mph on grip 0.14, 80 m radius: 0.2 s on the flat, 0.6 s at 2% down, 1.1 s at 4% and 2.1 s at 6%. The same ideal car attacks it on five hills and one that changes on the way, and hundreds of drives in five different cars have never beaten it.

## Measured

| Check | Formula | This engine |
| --- | --- | --- |
| Stop from 29 mph, grip 0.12 | 71.3 m | 71.5 m |
| Stop from 29 mph, grip 0.8 | 10.7 m | 11.7 m (the pedal takes 0.2 s) |
| Fastest through 80 m radius, grip 0.12 | 21.7 mph | 21.6 mph |
| Fastest through 80 m radius, grip 0.8 | 56.1 mph | 55.3 mph |
| Lane exit at 29 mph with a quarter of the time step | | moves 0.005 s |

80 m radius, 40 m straight first:

| Speed, grip | Curve starts | Last way out found | Proven hopeless | Leaves the lane |
| --- | --- | --- | --- | --- |
| 25 mph, 0.12 | 3.6 s | 3.1 s | 3.4 s | 5.6 s |
| 29 mph, 0.12 | 3.1 s | 1.7 s | 2.0 s | 4.5 s |
| 33 mph, 0.12 | 2.7 s | 0.2 s | 0.6 s | 3.8 s |
| 36 mph, 0.12 | 2.5 s | never | 0 s | 3.4 s |
| 60 mph, 0.8 | 1.5 s | 1.4 s | 1.7 s | 2.5 s |
| 36 mph, 0.8 | 2.5 s | no crash | | |

- The gap between the two answers was 0.30 s in the middle of 160 random roads, over 0.58 s in the worst tenth, and 1.3 s at most.
- On 90 random crashes we looked again up to 0.4 s later with about four times the effort. The answer was more than 0.1 s early on 8 of them, 6 of those with grip under 0.1, and 0.2 s early at worst.
- No way out was ever found after a moment proven hopeless.
- On one M1 thread: a crash 0.2 ms, a whole last chance 80 to 320 ms on the curve in the table. Random roads took 150 ms in the middle case, over 420 ms in the worst tenth, and 1.7 s at most. In Chrome on a busy machine the 29 mph answer took 400 to 560 ms.
- `hopeless` on 642 crashes on real roads at 35 to 65 mph: 3 ms in the middle case on the flat and 10 ms with hills, 28 ms in the worst twentieth, 107 ms at most. `ignoring` for five surfaces: 7 ms, 17 at most.
- `roughSlowDown`: 0.1 to 0.3 ms usually, up to 6 ms. `slowDown` on real roads at 25 to 60 mph: 5 to 15 ms in the middle case and under 75 ms in the worst tenth, and on ice 30 to 45 ms and up to 100. The slowest of 15,760 took 395 ms.

## What it leaves out

Banking, wind, changing grip along the road, left and right wheels on different surfaces, deep standing water, stability control, oncoming cars. Tyre size, all-wheel drive and how good a car's own tyres and brakes are: every car gets the same grip on the same road. Real grip can't be known from a map. Call results the model's limit, never a safe speed.

A curve's bank isn't on any map we have, so every curve counts as flat. Most real ones are banked a little, which makes the speeds here a bit low on dry roads.

## Sources

All opened in December 2026. For 8, 13 and 14 only the abstract. 1, 5, 7 and 9 were read for the project's fact sheet.

1. MUTCD 11th edition, 2023, section 2C.59: ball-bank limits for curve signs. https://mutcd.fhwa.dot.gov/pdfs/11th_Edition/Chapter2c.pdf
2. Bonneson and others, Texas Transportation Institute report 0-5439-1, 2007. Table 2-6 turns ball-bank degrees into side push. Chapter 3: drivers were seen to accept up to about 0.35. Appendix B: curve signs are placed for 2.5 s and 10 ft/s². https://library.ctr.utexas.edu/hostedPDFs/tti/0-5439-1.pdf
3. Stopping sight distance in the TxDOT Roadway Design Manual, 4.11.1: 2.5 s and 11.2 ft/s², which about 90% of drivers exceed and which keeps steering on wet roads. https://www.txdot.gov/manuals/des/rdw/chapter-4--basic-design-criteria/4-11-sight-distance/4-11-1-stopping-sight-distance.html
4. AAA, All-Season Tire Testing, 2018. https://newsroom.aaa.com/wp-content/uploads/2019/06/Tire-Study-Report.pdf
5. NCHRP Report 774, reprinting Moyer 1934. https://www.me.psu.edu/toboldlygo/Publications/Reports/nchrp_rpt_774.pdf
6. Liikenneturva stopping distance calculator. https://extrat.liikenneturva.fi/pysahtymismatka-auto/en/
7. Navin, Macnabb and Nicolletti, SAE 960652, 1996. https://saemobilus.sae.org/papers/vehicle-traction-experiments-snow-ice-960652
8. Ice, ABS, and Temperature, SAE 940724, 1994. https://saemobilus.sae.org/content/940724
9. National Safety Council tests of 1946 and 1947. https://onlinepubs.trb.org/onlinepubs/hrbproceedings/27/27-034.pdf
10. Woodrooffe, University of Michigan SWT-2016-10, reporting a 2012 review. https://public.websites.umich.edu/~umtriswt/PDF/SWT-2016-10.pdf
11. Kal Tire's test from 30 km/h, in AutoTrader.ca, 2016. https://www.autotrader.ca/editorial/car-tech/comparing-winter-tires-with-all-seasons-new-and-used/
12. Tyre Reviews at Test World, republished by Wheel-Size. https://www.wheel-size.com/articles/testing-winter-summer-and-all-season-tires-different-temperatures/
13. Forkenbrock, Flick and Garrott, SAE 1999-01-1287. https://saemobilus.sae.org/content/1999-01-1287
14. Braking on Dry Pavement and Gravel With and Without ABS, SAE 2010-01-0066. https://saemobilus.sae.org/content/2010-01-0066
15. Ciampa and Olita, Mountain Roads' Geometric Design, Infrastructures 7(9), 2022, quoting the French standards for hairpins: a lane of 3.5 + 25 / radius metres, and 30 instead of 25 from 10 m down to 5. https://www.mdpi.com/2412-3811/7/9/112
16. WSDOT Design Manual, chapter 1240: widening tapers of 1:25 up to 6 ft and 1:15 above. https://wsdot.wa.gov/publications/manuals/fulltext/M22-01/1240.pdf
17. Toyota RAV4 technical specifications, 2024: 5.5 m at the tyre, wheelbase 2.69 m. https://media.toyota.co.uk/wp-content/uploads/sites/5/pdf/241127-RAV4-Tech-Specs.pdf
18. Ford F-150 technical specs, 2024: 47.8 ft with the 145.4 inch wheelbase. https://fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2024/specs/2024-Ford-F-150-Technical-Specs.pdf

Tests: `npx vitest run tests/sim`.
