import { encodeShare, type RealCurve } from '../../../core/road';
import { formatSpeed, type Setup } from '../../../core/sim';
import { FONT } from '../cabin/dial';
import { far, onSurface } from '../words';
import { openPanel, wirePanel } from './open';

export interface Sendable {
  /** A real curve, or the made-up road with its radius. */
  road: RealCurve | { radius: number; name: string };
  setup: Setup;
  /** They've seen the answer, so the sign can show it. */
  known: boolean;
  /** Metres before the curve: the last chance found, and their own guess. */
  metres: number | null;
  /** Where holding the brake is still enough. */
  brakes: number | null;
  guess: number | null;
}

export interface Send { open(what: Sendable): void }

/** Made-up roads travel as a word and a radius, where a real one sends its shape. */
export const madeUp = (radius: number): string => `bend-${Math.round(radius)}`;
export const radiusOf = (id: string): number | null => {
  const found = /^bend-(\d{2,3})$/.exec(id);
  return found ? Math.max(30, Math.min(200, Number(found[1]))) : null;
};

/** The sign to keep and the link to send. Nothing is uploaded: the link holds it all after the #. */
export function makeSend(): Send {
  const dialog = document.getElementById('send') as HTMLDialogElement;
  const picture = dialog.querySelector('canvas')!, line = dialog.querySelector('p')!, from = document.getElementById('from') as HTMLInputElement;
  const copy = document.getElementById('copy') as HTMLButtonElement, save = document.getElementById('save') as HTMLButtonElement;
  wirePanel(dialog);
  let what: Sendable | null = null;

  const link = () => {
    const { road, setup, guess } = what!;
    const code = encodeShare({
      road: 'radius' in road && !('points' in road) ? madeUp(road.radius) : (road as RealCurve).id ?? (road as RealCurve),
      speed: setup.speed, grip: setup.grip, guess: guess ?? undefined, from: from.value,
    });
    return `${location.origin}${location.pathname}#${code}`;
  };
  const done = (button: HTMLButtonElement, words: string) => {
    const was = button.textContent;
    button.textContent = words;
    setTimeout(() => { button.textContent = was; }, 1800);
  };

  copy.addEventListener('click', async () => {
    const url = link(), text = what!.guess === null ? 'When would it be too late on this road?' : 'I said I could still save it here. Where would you brake?';
    if (matchMedia('(pointer: coarse)').matches && navigator.share) return void navigator.share({ url, text }).catch(() => {});
    try {
      await navigator.clipboard.writeText(url);
      done(copy, 'Copied');
    } catch {
      prompt('Copy this link', url);
    }
  });
  save.addEventListener('click', () => picture.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'last-chance-sign.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }));
  from.addEventListener('input', () => what && draw(picture, what, from.value));

  return {
    open(next) {
      what = next;
      copy.textContent = matchMedia('(pointer: coarse)').matches && 'share' in navigator ? 'Send the link' : 'Copy the link';
      line.textContent = !next.known
        ? 'The link opens this same road, speed and ice for a friend. Guess the last chance yourself first, and your sign gets its number.'
        : next.guess === null
          ? 'The link puts a friend on this same road, at this speed, on this ice. They guess before they see the answer.'
          : 'The link puts a friend on this same road, at this speed, on this ice. They guess first, then they see your mark.';
      draw(picture, next, from.value);
      openPanel(dialog);
    },
  };
}

/** The sign at night in the headlights, big enough to print. */
function draw(canvas: HTMLCanvasElement, { road, setup, known, metres, brakes }: Sendable, name: string) {
  const g = canvas.getContext('2d')!, size = 1200;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const sky = g.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, '#060c17');
  sky.addColorStop(0.72, '#1a2a45');
  g.fillStyle = sky;
  g.fillRect(0, 0, size, size);
  // Snow on the ground, lit from the left like it is by your own lamps.
  const snow = g.createRadialGradient(430, 1150, 20, 600, 1180, 760);
  snow.addColorStop(0, '#ffeccb');
  snow.addColorStop(0.4, '#8f93a3');
  snow.addColorStop(1, '#1d2d4b');
  g.fillStyle = snow;
  g.beginPath();
  g.moveTo(0, 1010);
  g.bezierCurveTo(300, 940, 520, 1030, 760, 985);
  g.bezierCurveTo(930, 955, 1080, 985, 1200, 960);
  g.lineTo(1200, 1200);
  g.lineTo(0, 1200);
  g.fill();

  let seed = 11;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 260; i++) {
    g.globalAlpha = 0.25 + next() * 0.6;
    g.fillStyle = '#eaf1fb';
    g.beginPath();
    g.arc(next() * size, next() * size, 1 + next() ** 3 * 8, 0, 7);
    g.fill();
  }
  g.globalAlpha = 1;

  g.fillStyle = '#7d868c';
  g.fillRect(586, 250, 28, 800);
  g.save();
  g.translate(600, 420);
  g.rotate(Math.PI / 4);
  const yellow = g.createRadialGradient(120, 160, 40, 0, 0, 420);
  yellow.addColorStop(0, '#ffc526');
  yellow.addColorStop(1, '#e2a000');
  g.fillStyle = yellow;
  g.strokeStyle = '#0d0c0a';
  g.beginPath();
  g.roundRect(-262, -262, 524, 524, 36);
  g.fill();
  g.lineWidth = 10;
  g.beginPath();
  g.roundRect(-246, -246, 492, 492, 28);
  g.stroke();
  g.restore();
  g.fillStyle = '#0d0c0a';
  g.textAlign = 'center';
  g.font = `800 122px ${FONT}`;
  g.fillText('LAST', 600, 402);
  g.fillText('CHANCE', 600, 518);

  const plate = !known ? '? FT' : metres !== null && metres > 1.5 ? far(metres).toUpperCase() : null;
  if (plate) {
    g.fillStyle = '#f2b00f';
    g.beginPath();
    g.roundRect(410, 790, 380, 176, 20);
    g.fill();
    g.lineWidth = 8;
    g.beginPath();
    g.roundRect(421, 801, 358, 154, 14);
    g.stroke();
    g.fillStyle = '#0d0c0a';
    g.font = `800 98px ${FONT}`;
    g.fillText(plate, 600, 914);
  }
  // Snow caught on the two upper edges of the diamond.
  g.strokeStyle = '#eef3f9';
  g.lineWidth = 22;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(352, 176 + 110);
  g.quadraticCurveTo(480, 150, 600, 42);
  g.quadraticCurveTo(720, 150, 848, 286);
  g.stroke();

  g.fillStyle = '#0c1524';
  g.fillRect(0, 1082, size, 118);
  g.fillStyle = '#f3f7fd';
  g.font = `640 40px ${FONT}`;
  const place = road.name || 'This curve', who = name.trim() ? `, sent by ${name.trim()}` : '';
  g.fillText(`${place}, ${formatSpeed(setup.speed)} ${onSurface(setup.grip)}${who}`, 600, 1135, 1120);
  g.fillStyle = '#a9bad3';
  g.font = `480 27px ${FONT}`;
  g.fillText(`Before the curve starts.${brakes === null ? '' : ` Just braking takes ${far(brakes)}.`} A model’s limit, not a safe speed. Already Crashed`, 600, 1176, 1120);
}
