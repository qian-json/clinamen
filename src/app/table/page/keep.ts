/** Something to keep: a photo of the model with the distance on it, and a link that asks a friend the same question. */
import { encodeShare, decodeShare, builtInCurve, CURVE_CREDIT, tidyName, type Challenge } from '../../../core/road';
import { mphToMps, mpsToMph } from '../../../core/sim';
import type { Model } from '../model/model';
import { spotAt, stepAside } from '../model/place';
import { COBALT, FLAG, INK } from '../palette';
import { TIGHTEST, WIDEST } from '../play/course';
import type { Story } from '../play/types';
import { feet, miles } from '../play/units';
import { degreesFor, roadName } from '../play/weather';
import { photoShot } from './shots';

const TOY = /^toy-(\d+(?:\.\d+)?)$/;

export interface Friend {
  name: string;
  /** Their guess, in metres before the curve, if they made one. */
  before: number | null;
  /** Where they found they have to start slowing, in metres before the curve, if they drove it enough to know. */
  needs: number | null;
}

/** Between the packed curve and the sender's own last chance. */
const THEN = '~';

/** Opens a friend's link. Null when there's no link or it's damaged. */
export function openLink(story: Story): Friend | null {
  const code = location.hash.startsWith('#c=') ? location.hash.slice(3) : '';
  const [packed, needs] = code.split(THEN);
  const sent = packed ? decodeShare(packed) : null;
  if (!sent) return null;
  const toy = typeof sent.road === 'string' ? TOY.exec(sent.road) : null;
  if (toy) story.setCourse({ kind: 'bend', radius: Math.min(WIDEST, Math.max(TIGHTEST, +toy[1])) });
  else {
    const curve = typeof sent.road === 'string' ? builtInCurve(sent.road) : sent.road;
    if (!curve) return null;
    story.setCourse({ kind: 'real', curve });
  }
  story.setDegrees(degreesFor(sent.grip));
  story.setSpeed(Math.min(45, Math.max(10, mpsToMph(sent.speed))));
  return { name: sent.from || 'A friend', before: sent.guess ?? null, needs: needs && +needs > 0 && +needs < 1000 ? +needs : null };
}

const roadLabel = ({ course }: Story): string => (course.kind === 'real' ? course.curve.name : 'A toy curve');

export interface Keep {
  /** Take the picture again. */
  refresh(): void;
}

export function createKeep(model: Model, story: Story): Keep {
  const paper = document.querySelector<HTMLCanvasElement>('#print canvas')!;
  const words = document.getElementById('keep-words')!;
  const done = document.getElementById('keep-done')!;
  const name = document.getElementById('keep-name') as HTMLInputElement;

  /** The perfect driver's spot, once it's out. Null when there isn't one. */
  const perfect = (): number | null => (story.crashes && story.answer?.t != null ? story.before(story.answer.t) : null);

  /** A paper tag drawn into the photo, standing on a stem over a spot. */
  function tag(pen: CanvasRenderingContext2D, at: { x: number; y: number }, stem: number, text: string, paper: string, ink: string): void {
    pen.font = type(30, 750);
    const wide = pen.measureText(text).width + 32;
    const left = Math.min(pen.canvas.width - wide - 20, Math.max(20, at.x - wide / 2));
    pen.fillStyle = paper;
    pen.fillRect(at.x - 2, at.y - stem, 4, stem);
    pen.fillRect(left, at.y - stem - 50, wide, 52);
    pen.fillStyle = ink;
    pen.fillText(text, left + 16, at.y - stem - 14);
  }
  const type = (size: number, weight: number) => `${weight} ${size}px "Overpass Variable", sans-serif`;

  function refresh(): void {
    const ideal = perfect();
    const surface = roadName(story.degrees).toLowerCase();
    const asking = story.crashes && story.stage === 'ask';
    const person = feet(story.person);
    const mine = story.kept === null ? '' : story.sure ? ` You need about ${feet(story.kept)} yourself.` : ` You got round from ${feet(story.kept)}.`;
    words.textContent = asking
      ? 'A photo of this curve, and a link so a friend can make their own guess.'
      : !story.crashes ? `At ${miles(story.mph)} on ${surface}, the car gets round this one.`
        : `At ${miles(story.mph)} on ${surface}, start slowing ${person} before this curve. ${ideal === null ? '' : `A perfect driver has until ${feet(Math.max(0, ideal))}.`}${mine} That’s this model’s limit, so leave more room than that.`;

    const pen = paper.getContext('2d')!;
    const [w, h] = model.block.shape === 'wide' ? [1200, 1080] : [1080, 1350];
    if (paper.width !== w) [paper.width, paper.height] = [w, h];
    const { road } = model.block;
    const line = spotAt(model.block, road.curve.start - (ideal ?? 0));
    const { object, top } = model.sign;
    const { laid, block } = model;
    const end = spotAt(block, block.entry - laid.joined * block.piece);
    const step = stepAside(block, laid.joined);
    const post = { x: object.position.x, y: -object.position.z, height: object.position.y + top };
    const { picture, spots: [edge, sign, gap] } = model.photo(photoShot(model, story, w / h), w, h, [{ ...line, height: 0.3 }, post, { x: end.x + step.x / 2, y: end.y + step.y / 2, height: 0 }]);
    pen.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--paper');
    pen.fillRect(0, 0, w, h);
    pen.drawImage(picture, 0, 0);

    pen.fillStyle = INK;
    pen.textBaseline = 'alphabetic';
    pen.letterSpacing = '-0.03em';
    const headline = asking ? 'Where was its last chance?' : !story.crashes ? 'The car gets round' : story.sure ? `I need about ${feet(story.kept!)}` : `Start slowing ${person} back`;
    let size = 92;
    do pen.font = type(size, 850);
    while (pen.measureText(headline).width > w - 120 && (size -= 4) > 40);
    pen.fillText(headline, 60, 130);
    pen.letterSpacing = '0px';
    pen.font = type(38, 600);
    pen.fillText(`${roadLabel(story)}. ${miles(story.mph)}, ${surface}.`, 60, 192);
    if (!asking && story.crashes) {
      const { guess } = story;
      const own = guess ? ` I guessed ${guess.before > 1 ? feet(guess.before) : 'after the curve began'}.` : '';
      const line = ideal === null ? 'We found no way out on the road we have.' : `A perfect driver has until ${feet(Math.max(0, ideal))}.${own}`;
      for (let small = 38; pen.measureText(line).width > w - 120 && small > 20; small--) pen.font = type(small - 1, 600);
      pen.fillText(line, 60, 242);
      if (ideal !== null && edge.x > 0 && edge.x < w) tag(pen, edge, 70, 'Last chance', COBALT, '#fff');
      if (object.visible) tag(pen, sign, 16, person, FLAG, INK);
      if (story.cut > 0) {
        pen.font = type(24, 600);
        pen.textAlign = 'center';
        pen.fillStyle = INK;
        pen.fillText(`${feet(story.cut)} left out`, gap.x, gap.y - 8);
        pen.textAlign = 'left';
      }
    }

    pen.fillStyle = INK;
    pen.font = type(24, 600);
    pen.fillText('Already Crashed', 60, h - 36);
    if (story.course.kind === 'real') {
      pen.font = type(20, 500);
      pen.textAlign = 'right';
      pen.fillText(CURVE_CREDIT.text, w - 60, h - 36);
      pen.textAlign = 'left';
    }
  }

  document.getElementById('keep-photo')!.addEventListener('click', () => {
    paper.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = Object.assign(document.createElement('a'), { href: url, download: `${roadLabel(story).replace(/[^\p{L}\p{N}]+/gu, '-').toLowerCase()}.png` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      done.textContent = 'Saved.';
    }, 'image/png');
  });

  document.getElementById('keep-link')!.addEventListener('click', () => {
    const { course, guess } = story;
    const from = tidyName(name.value, 20);
    const challenge: Challenge = {
      road: course.kind === 'bend' ? `toy-${course.radius}` : course.curve.id ?? course.curve,
      speed: mphToMps(story.mph),
      grip: story.setup.grip,
      ...(guess ? { guess: guess.before } : {}),
      ...(from ? { from } : {}),
    };
    const url = `${location.origin}${location.pathname}#c=${encodeShare(challenge)}${story.sure ? `${THEN}${story.kept!.toFixed(1)}` : ''}`;
    navigator.clipboard.writeText(url).then(
      () => void (done.textContent = guess ? 'Copied. They guess first, then see yours.' : 'Copied. They get this curve, at this speed, on this ice.'),
      () => {
        // Some browsers keep the clipboard shut. Let them copy it by hand.
        done.textContent = '';
        done.append(Object.assign(document.createElement('input'), { value: url, readOnly: true, ariaLabel: 'Link to copy' }));
        done.querySelector('input')!.select();
      },
    );
  });

  return { refresh };
}
