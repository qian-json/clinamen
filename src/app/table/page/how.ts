/** The written part: the model, the same answer by hand, the checks, the limits and the sources. */
import { CURVE_CREDIT } from '../../../core/road';
import {
  brakingDistance, curveSpeedLimit, driveWith, mpsToMph, ordinaryDriver, startState, F, STRIDE, type Setup,
} from '../../../core/sim';
import { makeAsker } from '../play/asker';
import { GENTLE, lineUp, personNeeds, REACTION } from '../play/course';
import type { Story } from '../play/types';
import { feet, miles } from '../play/units';
import { where } from './words';

const link = (url: string, text: string): string => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`;

export interface How {
  /** Fill in the numbers for the curve on the table. */
  refresh(): void;
}

export function createHow(story: Story): How {
  const page = document.querySelector<HTMLElement>('#how .paper')!;
  page.innerHTML = `
    <h2>How we know</h2>
    <p class="intro">The car on the table obeys the same rules of grip as a real one. To find the last chance, we try thousands of ways to steer and brake from each moment, and see which ones stay in the lane.</p>

    <div class="part"><h3>A perfect driver and a person</h3><div>
      <p><b>The blue tag</b> is the last spot where our search found any way out. It steers and brakes with perfect reflexes, and it knows exactly how slippery the ice is.</p>
      <p><b>The yellow sign</b> is for a person. It allows ${REACTION} seconds to notice and move a foot, then braking with ${GENTLE * 100}% of the grip, to be slow enough when the curve starts. The ${REACTION} seconds is a common figure for a real surprise. The ${GENTLE * 100}% is our own choice. It’s a model result, not a promise.</p>
      <p>How late <b>you</b> can leave it comes from your own drives. A drive only counts when the car gets round the curve in its lane, or as far round as the table goes. Each flag stands where the car really began to slow. Once a drive that worked and one that didn’t are within about 50 ft of each other, we say what you need.</p></div></div>

    <div class="part"><h3>The same curve, by hand</h3><div>
      <p>Grip sets how fast a curve can be taken. Any speed above that has to be gone before you get there, and stopping power on ice is small.</p>
      <p class="formula">distance = (speed² − grip × g × radius) ÷ (2 × grip × g)</p>
      <table class="sums"><thead><tr><th scope="col">This curve, now</th><th scope="col">Distance before it</th></tr></thead><tbody>
        <tr><th scope="row">Found by search, perfect driver</th><td id="sum-search"></td></tr>
        <tr><th scope="row">By hand, all the grip, no reaction time</th><td id="sum-hand"></td></tr>
        <tr><th scope="row">By hand, for a person</th><td id="sum-person"></td></tr>
        <tr><th scope="row">Fastest steady speed round it</th><td id="sum-limit"></td></tr></tbody></table>
      <p>The search needs less road than the formula. It uses the full width of the lane and keeps slowing inside the curve.</p></div></div>

    <div class="part"><h3>If the ice is different</h3><div>
      <p>Nobody can read grip off a map, and ice varies a lot. Here’s the same curve at the same speed on slicker and on grippier ice.</p>
      <table class="sums"><thead><tr><th scope="col">Grip</th><th scope="col">Perfect driver</th><th scope="col">A person</th></tr></thead><tbody id="sum-ice"></tbody></table></div></div>

    <div class="part"><h3>Stripes and solid red</h3><div>
      <p><b>Stripes</b> mean we searched and every way we tried left the lane. That isn’t proof. The search can be up to about 0.2 seconds early.</p>
      <p><b>Solid red</b> is proof, inside this model. We swap the car for a point that can push in any direction with all its grip at once. If even that can’t stay in the lane, no car with that grip can. The true last chance is somewhere in the stripes.</p>
      <p>The way out it finds is gentle braking with a touch of gas, steered by someone with perfect reflexes. It shows what the car could still do. It isn’t advice on how to drive a slide.</p></div></div>

    <div class="part"><h3>Where it stops being true</h3><div><ul>
      <li>No hills, banked curves, wind, stability control or other cars. Grip is the same everywhere on the road.</li>
      <li>The thermometer is a simple rule. Ice at one temperature still varied by nearly two times in old tests.</li>
      <li>From across the table, the car and the flags are drawn much bigger than they should be, so you can get hold of it. Up close it’s the right size, and the sums always use its real size.</li>
      <li>When you drive, the wheel and the brake are set up for the ice, so you can press gently with a key or a thumb. The brake also lets go by itself a little under the speed the curve holds, and the steering is steadied a little so the car doesn’t weave. That leaves one thing to get right: where you start slowing. A real car won’t do that for you.</li>
      <li>On a long road, some of it is left out before the yellow sign. The gap says how much.</li>
      <li>Curves from a map are measured from the drawing on the map. Read every radius as “about”.</li>
      <li>These are the model’s limits, not safe speeds. We haven’t tested whether it makes anyone a better driver.</li></ul></div></div>

    <details class="part"><summary><h3>What the car is</h3></summary><div><ul>
      <li>Front and rear tires that share one budget of grip between braking and turning, and lose some once they slide.</li>
      <li>Weight that moves forward when you brake, anti-lock brakes, a driver’s hands and feet that need time, and snow that drags past the edge of the road.</li>
      <li>The driver in the crash holds their speed, steers for the middle of the lane, and brakes hard once it feels wrong. They aren’t told it’s icy.</li>
      <li>“Saved” means the whole car stays in its lane, doesn’t spin, and ends up stopped or past the curve in control.</li></ul></div></details>

    <details class="part"><summary><h3>Checks</h3></summary><div>
      <table class="sums"><thead><tr><th scope="col">Check</th><th scope="col">Formula</th><th scope="col">Our car</th></tr></thead><tbody>
        <tr><th scope="row">Stop from 29 mph on ice, grip 0.12</th><td>71.3 m</td><td>71.5 m</td></tr>
        <tr><th scope="row">Stop from 29 mph on a dry road, grip 0.8</th><td>10.7 m</td><td>11.7 m</td></tr>
        <tr><th scope="row">Fastest round an 80 m curve, grip 0.12</th><td>21.7 mph</td><td>21.6 mph</td></tr>
        <tr><th scope="row">Fastest round an 80 m curve, grip 0.8</th><td>56.1 mph</td><td>55.3 mph</td></tr></tbody></table>
      <p>On a dry road the real car needs a bit longer to stop because the brake pedal takes 0.2 seconds to go down. In testing, no way out ever turned up after a moment marked as proven.</p></div></details>

    <details class="part"><summary><h3>Where it comes from</h3></summary><div><ul>
      <li>Ice near melting is the slipperiest, and cars took “just about double” the distance to stop at 32°F as at 0°F: National Safety Council tests, 1940, reported with the 1946–47 tests. ${link('https://onlinepubs.trb.org/onlinepubs/hrbproceedings/27/27-034.pdf', 'Paper')}, ${link('https://web.archive.org/web/20240410144642/https://onlinepubs.trb.org/Onlinepubs/hrbproceedings/27/27-034.pdf', 'archived copy')}</li>
      <li>Grip of 0.09 measured on bare ice at 21°F, and 0.35 on packed snow: University of British Columbia tests, 1993–94. ${link('https://saemobilus.sae.org/papers/vehicle-traction-experiments-snow-ice-960652', 'Abstract')}</li>
      <li>About 1.5 seconds to get a foot to the brake after a real surprise: Green, 2000. Other researchers argue for a bit less. ${link('https://doi.org/10.1207/sthf0203_1', 'Abstract')}</li>
      <li>You guess before you see the answer because students who predicted a result understood it better than students who only watched: Crouch and others, 2004. ${link('https://doi.org/10.1119/1.1707018', 'Paper')}</li>
      <li>You drive it yourself because people who made their own mistakes in a simulator came out less overconfident: Ivancic and Hesketh, 2000. ${link('https://pubmed.ncbi.nlm.nih.gov/11191780/', 'Abstract')}</li>
      <li>Fans of possible futures and “points of no return” go back to the viability envelopes work at the University of Toronto, 2004. ${link('https://www.dgp.toronto.edu/~mac/research/viability-envelopes/index.html', 'Project page')}</li></ul></div></details>

    <p class="foot">${link(CURVE_CREDIT.url, CURVE_CREDIT.text)}. Map tiles and search by ${link('https://versatiles.org', 'VersaTiles')}. What you type in the map search goes to VersaTiles, and to Photon if that doesn’t answer. The map servers can tell which squares of the map you looked at. Nothing else leaves this page. A shared link holds the shape and name of the road, your settings, your guess, what you needed, and a first name if you typed one.</p>`;

  const cell = (id: string) => document.getElementById(id)!;
  const sim = makeAsker();
  let asked = '';

  async function otherIce(): Promise<void> {
    const { road, setup, course } = story;
    const key = `${road.curve.start} ${road.curve.radius} ${setup.speed} ${setup.grip}`;
    if (key === asked) return;
    asked = key;
    const rows = [['A quarter slicker', 0.75], ['As set', 1], ['A third grippier', 4 / 3]] as const;
    cell('sum-ice').innerHTML = rows.map(([name, k]) => `<tr><th scope="row">${name}, ${(setup.grip * k).toFixed(2)}</th><td>Working it out</td><td></td></tr>`).join('');
    const cells = [...cell('sum-ice').querySelectorAll('tr')].map((row) => [...row.querySelectorAll('td')]);
    for (let i = 0; i < rows.length; i++) {
      const other: Setup = { speed: setup.speed, grip: setup.grip * rows[i][1] };
      const { road: about, from } = lineUp(road, course, other);
      const drive = driveWith(about, startState(about, other, from), other, ordinaryDriver);
      const found = drive.leftLaneAt === null ? undefined : await sim.lastChance(about, drive, other);
      if (key !== asked) return;
      const [ideal, person] = cells[i];
      person.textContent = found === undefined ? '' : `${feet(personNeeds(about, other))} before`;
      if (found === undefined) ideal.textContent = 'The car gets round';
      else if (found?.t == null) ideal.textContent = 'Already gone before the road we have';
      else ideal.textContent = where(about.curve.start - drive.data[Math.round(found.t / drive.dt) * STRIDE + F.s]);
    }
  }

  return {
    refresh() {
      const { road, setup, answer, crashes } = story;
      const limit = curveSpeedLimit(road.curve.radius, setup.grip);
      cell('sum-limit').textContent = miles(mpsToMph(limit));
      const back = (metres: number) => (metres > 0 ? feet(metres) : 'No need');
      cell('sum-hand').textContent = back(brakingDistance(setup.speed, limit, setup.grip));
      cell('sum-person').textContent = back(story.person);
      cell('sum-search').textContent = !crashes ? 'The car gets round' : !answer ? 'Working it out' : answer.t === null ? 'No way out found' : where(story.before(answer.t));
      void otherIce();
    },
  };
}
