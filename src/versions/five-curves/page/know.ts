/** The two reading pages: how the answers are found, and whether playing this teaches anything. */
import { brakingDistance, curveSpeedLimit } from '../../../core/sim';
import { CURVE_CREDIT } from '../../../core/road';
import { habits, type Habit } from '../game/habits';
import { average } from '../game/lessons';
import type { Five } from '../game/five';
import { FIRM, REACTS } from '../game/person';
import { placeAt, type Round, type Truth } from '../game/round';
import { REACH } from '../game/explain';
import { distance, fromCurve, seconds, shortDistance, speed } from '../game/words';
import { find, make } from './dom';

const SOURCES = {
  toronto: ['Viability envelopes, University of Toronto, 2004', 'https://www.dgp.toronto.edu/~mac/research/viability-envelopes/index.html'],
  ice: ['Tests on snow and ice, University of British Columbia, 1996', 'https://saemobilus.sae.org/papers/vehicle-traction-experiments-snow-ice-960652'],
  finland: ['VTT Publications 447, 2001, page 13', 'https://sarjaweb.vtt.fi/pdf/publications/2001/P447.pdf'],
  predict: ['Crouch and others, 2004', 'https://doi.org/10.1119/1.1707018'],
  errors: ['Ivancic and Hesketh, 2000', 'https://pubmed.ncbi.nlm.nih.gov/11191780/'],
  react: ['Green, 2000', 'https://doi.org/10.1207/sthf0203_1'],
  transfer: ['Krasniuk and others, 2024', 'https://pubmed.ncbi.nlm.nih.gov/39998522/'],
} as const;
const cite = (key: keyof typeof SOURCES) => `<a href="${SOURCES[key][1]}" target="_blank" rel="noopener">${SOURCES[key][0]}</a>`;

function openSheet(sheet: HTMLDialogElement, html: string) {
  sheet.className = 'reading';
  sheet.innerHTML = `<button type="button" class="link shut">Close</button><article tabindex="-1">${html}</article>`;
  find('.shut', sheet).addEventListener('click', () => sheet.close());
  sheet.addEventListener('close', () => sheet.replaceChildren(), { once: true });
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

export function openKnow(sheet: HTMLDialogElement, round: Round, teach: () => void): void {
  openSheet(sheet, `
    <h2>How we know</h2>
    <p class="lead">Nothing here was filmed or guessed. A model car drives the real shape of the road, and a search looks for a way out at every moment.</p>
    <section class="sum" id="sum"></section>
    <h3>The car</h3>
    <p>One front axle, one rear axle, and a tyre that can only push so hard. Braking and turning share that push. It moves in steps of a hundredth of a second. The driver you watch holds their speed, notices late, and brakes too hard, the way dry roads teach people to.</p>
    <h3>The last chance</h3>
    <p>From one moment, a driver with perfect reflexes tries up to about 900 ways to stay in the lane. If one works, we look later. If none do, we look again, harder. The last moment with a way out is the “last chance” bar.</p>
    <p>A search can miss something, so the answer is a range. The far end of the stripes is a proof, not a search: from there, not even a car that could push with full grip in every direction at once would stay in its lane. The truth is somewhere in between, so any press in between counts as right.</p>
    <p>The way out is careful braking with perfect hands. It shows what the car could still do. It isn’t advice on how to drive a slide.</p>
    <h3>Real hands</h3>
    <p>Nobody drives like the search, so there’s a second answer for ordinary people: take a moment to react, then brake steadily with 60% of the grip there is, and be done before the bend starts. We work it out twice, by hand and with a second model driver who does exactly that.</p>
    <p>The model driver usually gets away with a bit less road, because the first metres of a bend are still gentle. You shouldn’t count on that, so every sign, poster and message here uses the longer of the two.</p>
    <p>Getting a foot to the brake takes about ${REACTS.quick} s when you expect it and about ${REACTS.slow} s when you’re really surprised (${cite('react')}). The bar leaves time for a surprised driver. Where its stripes end, only a quick one still makes it.</p>
    <p>When you drive it yourself, the car keeps its lane for as long as the tyres can, and you steer on top of that. Holding the brake gives you the same steady foot, which eases off once the car is slow enough for the bend. When you press is up to you.</p>
    <h3>What we checked</h3>
    <ul>
      <li>Stopping from 29 mph at grip 0.12: the formula says 71.3 m, the model car takes 71.5 m.</li>
      <li>Fastest through an 80 m bend at the same grip: the formula says 21.7 mph, the car manages 21.6.</li>
      <li>We let an ideal car try to beat the proof on 40 random curves. It never did.</li>
      <li>On 90 random crashes we searched again with four times the effort. The bar was more than 0.1 s early on 8 of them, and 0.2 s early at worst.</li>
    </ul>
    <h3>What it leaves out</h3>
    <p>Hills, banked roads, wind, patches of ice, stability control, worn tyres and other cars. Real grip can’t be read off a map. Bare ice at −6°C measured 0.09 and packed snow about 0.35 (${cite('ice')}). Our ice is 0.12, a bit kinder than that, and our snow is 0.32. So these are the model’s limits, never a safe speed.</p>
    <p>Curves are real roads with radii that are about right. Every lane is 3.6 m wide here. When you pick your own road and it’s too short to slow down on, we put a straight piece in front. Mountains, trees, towns and the lighthouse are drawn, not copied. At night the headlights reach ${REACH} m because we drew them that way.</p>
    <p>Finding the edge where a crash can’t be avoided any more is an old idea in robotics. Ours comes from ${cite('toronto')}.</p>
    <p><a href="${CURVE_CREDIT.url}" target="_blank" rel="noopener">${CURVE_CREDIT.text}</a>. Map tiles and search by <a href="https://versatiles.org" target="_blank" rel="noopener">VersaTiles</a>.</p>
    <button type="button" class="block" id="to-teach">Does playing this teach anything?</button>`);
  find('#to-teach', sheet).addEventListener('click', teach);
  byHand(find('#sum', sheet), round);
}

/** The question answered by hand, with the search's answer next to it once that isn't giving anything away. */
function byHand(box: HTMLElement, { curve, drive, truth, told, leaves }: Round) {
  const { start, radius } = curve.road.curve, { speed: v, grip } = curve.setup, limit = curveSpeedLimit(radius, grip), braking = brakingDistance(v, limit, grip);
  const row = (name: string, value: string, note: string) => {
    const line = make('div', 'row');
    line.append(make('span', '', name), make('b', '', value), make('small', '', note));
    return line;
  };
  const before = (t: number) => fromCurve(placeAt(drive, t), start);
  box.append(
    make('h3', '', `${curve.full}, at ${speed(v)}`),
    row('Speed the bend holds', speed(limit), `By hand: square root of grip ${grip.toFixed(2)} × 9.81 × radius ${Math.round(radius)} m`),
    row('Start braking, by hand', braking > 0 ? `${shortDistance(braking)} before the curve` : 'no need', `(${v.toFixed(1)}² − ${limit.toFixed(1)}²) ÷ (2 × ${grip.toFixed(2)} × 9.81), full grip, all of it before the bend`),
  );
  if (leaves === null) box.append(make('p', 'wait', 'At this speed the model car gets round, so there’s nothing to search for.'));
  else if (!truth || !told) box.append(make('p', 'wait', 'Guess first. Then the search’s answer goes here, next to the one by hand.'));
  else box.append(...bySearch(truth, before));
  function bySearch(found: Truth, at: typeof before) {
    const byFormula = REACTS.slow * v + brakingDistance(v, limit, grip * FIRM);
    return [
      row('Last way out, by search', found.t === null ? 'none found' : at(found.t), `${found.tried.toLocaleString('en-US')} drives tried. It can brake later than the formula because it uses the whole lane and keeps slowing in the bend`),
      row('Past saving, by proof', found.hopelessFrom === null ? 'never' : at(found.hopelessFrom), 'For any car with this grip, however good the driver'),
      row('Real hands, by hand', fromCurve(start - byFormula, start), `${REACTS.slow} s × ${v.toFixed(1)} m/s to react, then (${v.toFixed(1)}² − ${limit.toFixed(1)}²) ÷ (2 × 60% × ${grip.toFixed(2)} × 9.81)`),
      row('Real hands, by model driver', at(found.hands.driven), 'The same moment to react and the same braking, driven. Signs and posters use the longer of these two'),
    ];
  }
}

export function openTeach(sheet: HTMLDialogElement, five: Five, know: () => void): void {
  openSheet(sheet, `
    <h2>Does this teach anything?</h2>
    <p class="lead">We don’t know yet. Nobody has tested it on a class. Here is why it might, how to find out, and what your own five presses say.</p>
    <section class="sum" id="habits"><h3>Are you reading the road, or just guessing?</h3><p>Somebody with one fixed habit would be this far off on average. The “luckiest” ones are tuned on these very curves with the answers in hand, so they’re the hardest to beat. To say you read the road, you have to beat every one of them.</p><div id="bars"><p class="wait">Working out ten curves.</p></div></section>
    <h3>The wrong idea it goes after</h3>
    <p>It’s easy to think a car is fine until it starts to slide, and that skill takes over from there. On ice the last chance is usually gone before anything looks wrong. In a Finnish study, only 14% of drivers on slippery roads said the road was slippery (${cite('finland')}, reporting a 1994 study).</p>
    <h3>Why it’s built like this</h3>
    <ul>
      <li>You guess first. In physics classes, people who predicted a result before seeing it understood it better than people who just watched (${cite('predict')}).</li>
      <li>You get it wrong yourself. In a driving simulator, making your own mistakes helped with new situations and lowered overconfidence. Watching someone else’s didn’t lower it (${cite('errors')}).</li>
      <li>Each curve breaks the habit from the last one. Tighter means sooner, snow means later, speed means sooner again, and a slow drive in the dark means later than you fear.</li>
      <li>You can try it with your own hands. After one drive with the bar on the road it’s gone, and you have to find the spot. The page says how many feet off you braked, so that can be written down too.</li>
      <li>It ends on something you can use. After the first five, the question changes from “when is it lost?” to “where would I have to start?”</li>
    </ul>
    <h3>How to test it in a class</h3>
    <ol>
      <li>Everybody plays the first five alone, with no talking. Write down each miss.</li>
      <li>Half the class sees this game’s reasons. The other half gets the same facts on paper.</li>
      <li>A week later, everybody plays the second five. Compare the two halves on those, because nobody has seen them and both halves get the same question.</li>
      <li>Ask each person how sure they are before and after. Better and less sure is a good result. Surer and no better is a bad one.</li>
    </ol>
    <h3>What would fool you</h3>
    <ul>
      <li>Playing the same five twice. That tests memory.</li>
      <li>Five presses are very few. One lucky press moves the average a lot, and some curves are simply easier. That’s why the ending gives your numbers and doesn’t call it progress.</li>
      <li>The second five ask a different question. More presses that come soon enough for real hands may only mean you were asked for it. Two groups can tell that apart. One person can’t.</li>
      <li>Getting better at a screen isn’t driving better. A 2024 review of 15 studies says it’s unclear whether even full simulators help on real roads (${cite('transfer')}).</li>
    </ul>
    <button type="button" class="block" id="to-know">How the answers are worked out</button>`);
  find('#to-know', sheet).addEventListener('click', know);
  void Promise.all([five.all(0), five.all(1)]).then((sets) => {
    const box = sheet.querySelector<HTMLElement>('#bars');
    if (!box) return;
    box.replaceChildren(...sets.flatMap((known, set) => {
      const mine = five.played(set), list: (Habit & { you?: boolean })[] = habits(known, { distance, seconds });
      if (mine) list.push({ name: 'You', miss: average(mine), you: true });
      list.sort((a, b) => b.miss - a.miss);
      const rows = list.map((h) => {
        const row = make('div', h.you ? 'habit you' : 'habit'), bar = make('i');
        bar.style.width = `${(h.miss / list[0].miss) * 100}%`;
        row.append(make('span', '', h.name), make('b', '', `${h.miss.toFixed(1)} s`), bar);
        return row;
      });
      return [make('h4', '', set === 0 ? 'The first five: the last chance' : 'The second five: where real hands start'), ...rows, ...(mine ? [] : [make('p', 'wait', 'Finish these five and your own bar shows up here.')])];
    }));
  });
}
