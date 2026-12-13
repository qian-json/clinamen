import {
  brakingDistance, curveSpeedLimit, driveSeconds, formatSpeed, G, makeCurve, metresToFeet, run, startState, stateAt,
  type Road, type Setup,
} from '../../../core/sim';
import { CURVE_CREDIT, MAP_CREDIT } from '../../../core/road';
import { far, onSurface } from '../words';
import { openPanel, wirePanel } from './open';

/** Distances before the curve, in metres. `working` while the search is still running. */
export interface Found { last: number | null; hopeless: number | null; brakes: number | null; tried: number; working?: boolean }

export interface Manual {
  /** The numbers drop in when they're ready. Null keeps them a secret, for someone who hasn't guessed yet. */
  open(road: Road, setup: Setup, found: Promise<Found> | null): void;
}

/** A fact, where it came from, and the page that was read. */
const FACTS: [string, string, string][] = [
  ['In a Finnish study, only 14% of drivers on slippery roads said the road was slippery.', 'VTT, 2001, reporting a 1994 study', 'https://sarjaweb.vtt.fi/pdf/publications/2001/P447.pdf'],
  ['In 1946 and 1947 tests, a car needed 107 to 238 feet to stop from 20 mph on glare ice. On dry concrete it needed 17.', 'National Safety Council tests', 'https://onlinepubs.trb.org/onlinepubs/hrbproceedings/27/27-034.pdf'],
  ['Curves have about three times the crash rate of other road sections.', 'US Federal Highway Administration', 'https://highways.dot.gov/safety/rwd/keep-vehicles-road/horizontal-curve-safety'],
  ['In a driving simulator, people who made the mistakes themselves did better later, and felt less sure of themselves. Watching someone else’s mistakes didn’t change how sure they were.', 'Ivancic and Hesketh, 2000', 'https://pubmed.ncbi.nlm.nih.gov/11191780/'],
];

const NOTHING: Found = { last: null, hopeless: null, brakes: null, tried: 0 };
const feet = (metres: number) => `${Math.round(metresToFeet(metres))} ft`;

/** The owner's manual in the glovebox: how the car is worked out, checked by hand, and where it's wrong. */
export function makeManual(): Manual {
  const dialog = document.getElementById('manual') as HTMLDialogElement, page = dialog.querySelector('article')!;
  wirePanel(dialog);
  return {
    open(road, setup, found) {
      write(road, setup, found && { last: null, hopeless: null, brakes: null, tried: 0, working: true });
      page.scrollTop = 0;
      openPanel(dialog);
      void found?.then((now) => write(road, setup, now));
    },
  };

  function write(road: Road, setup: Setup, found: Found | null) {
      const { last, hopeless, brakes, tried, working } = found ?? NOTHING;
      const { speed, grip } = setup, { radius } = road.curve;
      const limit = curveSpeedLimit(radius, grip), slow = brakingDistance(speed, limit, grip);
      const stop = brakingDistance(speed, 0, grip), tested = stopTest(setup);
      page.innerHTML = `
        <h2 id="manual-title">Owner’s manual</h2>
        <p class="lead">Every number on the road comes from a small car simulation running in this page. Here is how it works, how we checked it, and where it stops being true.</p>

        <h3>Checked by hand, for this drive</h3>
        <figure>${curveFigure()}<figcaption>You at ${formatSpeed(speed)} ${onSurface(grip)}, grip ${grip.toFixed(2)}, in a curve of ${feet(radius)} radius.</figcaption></figure>
        <p>Tires can only push so hard sideways. The fastest steady speed in a curve is the square root of grip × gravity × radius.</p>
        <p class="sum">√(${grip.toFixed(2)} × ${G} × ${radius.toFixed(0)} m) = ${formatSpeed(limit)}</p>
        <p>${speed > limit
          ? `You came in at ${formatSpeed(speed)}. Braking down to ${formatSpeed(limit)} with every bit of grip takes (v² − limit²) ÷ (2 × grip × gravity).`
          : 'You came in slower than that, so this curve holds.'}</p>
        ${speed <= limit ? '' : !found ? '<p>Take your guess on the road first. After that, the answer for this drive shows up here next to the formula.</p>' : `<table>
          <tr><th scope="row">Formula, all braking done before the curve</th><td>${far(slow)}</td></tr>
          <tr><th scope="row">This car, foot on the brake and hands off the wheel</th><td>${working ? 'searching' : brakes === null ? 'none found' : far(brakes)}</td></tr>
          <tr><th scope="row">Search, last way out with perfect hands</th><td>${working ? 'searching' : last === null ? 'none found' : far(last)}</td></tr>
          <tr><th scope="row">Proof, where even an ideal car is done</th><td>${working ? 'searching' : hopeless === null ? 'from the first moment' : far(hopeless)}</td></tr>
        </table>
        <p>${last !== null && last < slow ? 'The search gets closer to the curve than the formula, because it steers perfectly, uses the whole lane, and keeps slowing down inside the curve.' : 'The two land close together, and they should.'}</p>`}

        <h3>How the last chance is found</h3>
        <p>From one moment, the computer drives the rest of the road hundreds of different ways: braking early, braking late, using all of the lane. If one keeps the whole car in its lane, there was still a chance. Then it moves later and tries again. ${tried ? `For this drive it tried ${tried.toLocaleString('en-US')} ways.` : ''}</p>
        <p>A search can miss something, so it can’t prove there was no way. For that we swap the car for an ideal one that can push in any direction at once with the same grip. When even that can’t stay in the lane, nothing can. The true last chance is between those two marks.</p>
        <p>“Watch perfect hands” plays that way out move for move. The way out is what a car could still do with perfect hands. It isn’t advice on how to drive a slide.</p>

        <h3>The car</h3>
        <p>It’s a flat two-wheel model, the kind used in engineering classes: one tire in front, one behind, sharing one budget of grip between slowing down and turning. Weight moves forward under braking, the tires let go past their peak, and the brakes have anti-lock. It moves in steps of a hundredth of a second.</p>
        <p>A quick check, run just now: stopping from ${formatSpeed(speed)} at this grip should take ${feet(stop)} by formula. This car took ${feet(tested)}.</p>
        <p>Your hands get some help, because a mouse is blunter than a steering wheel. The car follows its lane, steering moves it from side to side inside that lane, it catches small slides, and it eases the brake while you turn. Only running out of grip takes you off the road. It isn’t as good as the search, so you need more room than the perfect hands do. It never brakes for you. Once you’re slow enough to get around, it drives the rest by itself.</p>

        <h3>What it leaves out</h3>
        <p>On a road from the map, only the bend is real. The trees, the snow, the house and the two lanes are ours. Hills, banked curves, wind, other cars, patches of different grip, winter tires and stability control. Nobody can know the real grip from a map. So this is the model’s limit and never a safe speed. A real road on a real night can be better or worse.</p>

        <h3>What’s known about real drivers</h3>
        <ul>${FACTS.map(([fact, who, link]) => `<li>${fact} <a href="${link}" target="_blank" rel="noopener">${who}</a></li>`).join('')}</ul>
        <p>Road agencies say to slow down before an icy curve. The advice we found doesn’t say how far before. That’s the gap this page is about. We haven’t tested whether it changes how anyone drives.</p>

        <h3>Credits</h3>
        <p>The idea of mapping points of no return, with a fan of possible futures, comes from <a href="https://www.dgp.toronto.edu/~mac/research/viability-envelopes/index.html" target="_blank" rel="noopener">viability envelopes</a>, University of Toronto, 2004. The rhyming boards are a nod to the old Burma-Shave signs.</p>
        <p><a href="${CURVE_CREDIT.url}" target="_blank" rel="noopener">${CURVE_CREDIT.text}</a>. Map: ${creditLine()}. What you type in the search goes to VersaTiles and nowhere else, unless it’s down, then to Photon.</p>`;
  }
}

function creditLine(): string {
  const credits = [MAP_CREDIT].flat() as { text: string; url: string }[];
  return credits.map(({ text, url }) => `<a href="${url}" target="_blank" rel="noopener">${text}</a>`).join(', ');
}

/** Full braking on a long straight, with the same car. */
function stopTest(setup: Setup): number {
  const road = makeCurve({ radius: 1000, angleDeg: 1, lead: 600, left: true });
  const drive = run(road, startState(road, setup), setup, (_c, _chi, _time, _dt, ask) => { Object.assign(ask, { steer: 0, brake: 1, gas: 0 }); }, { seconds: 60 });
  return stateAt(drive, driveSeconds(drive) / drive.dt).s;
}

/** The forces, drawn plainly: a car in a bend, where it wants to go, and what the tires can do about it. */
const curveFigure = () => `<svg viewBox="0 0 420 170" role="img" aria-label="A car entering a curve. It carries on straight unless the tires push it sideways.">
  <path d="M0 118H190A130 130 0 0 0 312 34L330 0" fill="none" stroke="#cfd6d8" stroke-width="44"/>
  <path d="M0 118H190A130 130 0 0 0 312 34L330 0" fill="none" stroke="#8b9699" stroke-width="1.5" stroke-dasharray="10 8"/>
  <path d="M216 116 372 132" stroke="#a3201a" stroke-width="3" fill="none"/><path d="m372 132-13-6-1 10z" fill="#a3201a"/>
  <path d="M210 110 201 62" stroke="#14314a" stroke-width="3" fill="none"/><path d="m201 62-4 13 10-2z" fill="#14314a"/>
  <g transform="rotate(5 206 116)"><rect x="182" y="106" width="48" height="20" rx="6" fill="#2f5d7c"/><rect x="204" y="108.5" width="10" height="15" rx="2" fill="#dfe7ea"/></g>
  <text x="418" y="160" text-anchor="end" fill="#a3201a">where the car wants to go</text><text x="104" y="50" fill="#14314a">what the tires can push</text>
</svg>`;
