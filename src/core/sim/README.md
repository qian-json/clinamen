# The engine

Every number on screen comes from here. No browser code, no 3D code. It runs in a worker, in Node and in tests, and the same question always gets the same answer.

```ts
import { createSim, makeCurve, mphToMps, stateAt } from '../core/sim';

const sim = createSim();
const road = makeCurve({ radius: 80, angleDeg: 90, lead: 40, left: true });
const setup = { speed: mphToMps(29), grip: 0.12 };
const drive = await sim.crash(road, setup);                       // null means a newer question replaced it
const answer = drive && (await sim.lastChance(road, drive, setup)); // t, way, hopelessFrom, curveAt, leavesAt
const fan = answer && (await sim.futures(road, stateAt(drive, 20), setup, 120, answer.ways));
```

`way` starts at time `t` of the drive. `splice(drive, t / drive.dt, way)` joins the two. To let someone take over, use `takeWheel(road, stateAt(drive, frame), setup)` and call its `drive({ steer, brake, gas }, seconds)` every picture.

On a real road, ask `findCrash` first. At a high speed an earlier bend can throw the car off before it reaches the curve someone picked, and then the story is about that bend.

```ts
const { road, from } = findCrash(pickedRoad, setup); // the same road, about the curve that really gets you, and where to start
const drive = await sim.crash(road, setup, from);    // use this `road` for everything after, too
```

It only takes about a millisecond, so it can run on every slider move. `runUp(road, setup)` is just the starting spot for the road's own curve. `roughChance` answers faster while a slider moves.

**One clock.** Every time in a `Drive` or a `LastChance` counts from that drive's own first frame. Only `CarState.t` keeps counting across drives. So `lastChance(road, player.record(), setup)` counts from the moment the player took over, and `splice(drive, frame, player.record())` gives a drive that counts from the start of the crash. Both are fine to ask about.

## The car

Both front wheels act as one and both rear wheels act as one. It moves and turns on a flat road in steps of 0.01 s.

- **Grip is one budget.** A tyre carrying load N can push at most `grip x N` in total. If braking uses a share k, turning gets at most `sqrt(1 - k²)` of it.
- **Sideways push** follows the magic formula, `sin(1.5 atan(y))`, where y grows with how far the tyre points away from where it's going. It peaks, then drops to about 71% once the tyre really slides. On ice the peak comes at about 4 degrees, on a dry road at about 8.
- **Weight moves forward under braking**: `h / wheelbase x slowing`, so the front gains grip and the rear loses it.
- **Anti-lock brakes** hold braking at 98% of the grip, which leaves about a fifth for steering. The pedal asks for a set slowing (full is 10 m/s²), so a foot that's normal on a dry road asks for far too much on ice.
- **Hands and feet take time**: the front wheels turn at most 0.7 rad/s, and a pedal takes 0.2 s.
- Air drag, rolling drag and engine braking are in. Past the shoulder, deeper and deeper snow pushes back on each axle.

Each step moves the car exactly as a point under constant push would move. That keeps it from gaining energy, and it makes the proof below hold for the simulated car with no rounding to excuse.

## The ordinary driver

Looks about a second ahead and steers for the middle of the lane, as they learned on dry roads. Nobody tells them the grip. When the car turns less than the wheel promises and slips outward toward an edge that's close, for 0.35 s, they steer more, lift, and 0.3 s later stamp on the brake. They never slow down on purpose, because "what if you take it at this speed?" is the question.

## What "saved" means

1. The whole 4.5 m by 1.85 m body stays in the lane the entire time. It may reach 0.15 m past the edge, about the width of a painted line.
2. It doesn't spin.
3. It ends well: stopped, or past the curve in control.

A way out is only reported after that full drive has been recorded and checked.

## The last chance

**Search.** From one moment, a driver with perfect reflexes tries up to about 900 plans. First 64 varied ideas (brake, then use the lane). Then CMA-ES improves the best one. Then it improves what the tyres do moment by moment, with no line in mind. Failing plans cost about 50 microseconds each.

Plans also hold a little gas while braking, about 8% of the pedal on ice. That cancels engine braking, like shifting to neutral. It matters: on ice, engine braking on the front wheels can use up most of the grip they need to steer. Without it the last chance at 29 mph in the table below came out 0.6 s too early.

**Why one last moment makes sense.** If there's a way out now, there was one earlier too: do what this driver did until now, then take it. So the truth switches from yes to no once. We halve the gap, then look harder just after it, until two later moments in a row come up empty. The search can miss something, so the real last chance may be a little later than `t`, never earlier.

**Proof.** `hopelessFrom` is not a search. Replace the car by a point that can push with full grip in any direction at once. After t seconds it is within `½ a t²` of where it would have coasted. If that circle misses the lane, nobody could have stayed in. The sharper version we use also checks an earlier moment against the inside edge. `bound.ts` walks through why each step is safe. The true last chance is between `t` and `hopelessFrom`.

To test the proof, we let the ideal car try to beat it. On 40 random curves it never did. Its own last chance came 0.15 s before the proof in the middle case and 1.1 s in the worst, on a wide, gentle curve. `tests/simBound.test.ts` repeats this on six curves. Most of the rest is real: a car can't change its push in an instant the way a point can.

## Where to brake

Hand formula: `reaction x speed + (speed² - grip g R) / (2 x firmness x grip x g)`. `brakeBy` gives that next to the same distance found by search. The search needs less road, because it steers perfectly and uses the whole lane. A nine-speed map takes about 1.5 s on ice, so `brakeMap` has its own worker and never holds up a last chance.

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
- On one M1 thread: a crash 0.2 ms, 120 futures 12 to 50 ms and up to 85 ms when stopping takes half a minute, a whole last chance 80 to 320 ms on the curve in the table. Random roads took 150 ms in the middle case, over 420 ms in the worst tenth, and 1.7 s at most. In Chrome on a busy machine the 29 mph answer took 400 to 560 ms.
- On the 15 built-in roads at 30 to 55 mph, 27 of 369 crashes never had a way out. In all 27 the stored road starts too close to the curve to slow down in time.

## What it leaves out

Hills, banking, wind, changing grip along the road, left and right wheels on different surfaces, worn or winter tyres (that's what the grip slider stands for), stability control, oncoming cars. Real grip can't be known from a map. Call results the model's limit, never a safe speed.

Tests: `npx vitest run tests/sim`.
