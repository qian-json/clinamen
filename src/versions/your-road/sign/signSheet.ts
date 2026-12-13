/** The sign, big, to print, save or send. */
import { encodeShare, LONGEST_FIRST_NAME, LONGEST_ROAD_NAME, tidyName, type Point, type RealCurve } from '../../../core/road';
import { spotWords, type Landmark } from '../drive/verdict';
import { iceName } from '../ui/controls';
import { button, el, icon } from '../ui/dom';
import * as say from '../units';
import { paintSign, signFont, type SignText } from './face';
import { paintPoster } from './poster';

export interface SignOrder {
  curve: RealCurve;
  /** Which of its road's curves it is, in words. */
  place: string;
  text: SignText;
  /** m/s. */
  speed: number;
  grip: number;
  /** Metres before the curve: where the person said they'd brake, where the sign stands, the last chance, and the sign on wet ice. */
  guess: number;
  braking: number;
  last: number;
  onWet: number | null;
  /** A street just before the sign, to start braking at. */
  landmark: Landmark | null;
  /** The road around the sign, and where the sign stands, in metres. */
  path: readonly Point[];
  sign: Point;
}

export interface SignSheet {
  readonly element: HTMLDialogElement;
  open(order: SignOrder): void;
}

export function createSignSheet(): SignSheet {
  const picture = el('div', 'sheet-sign');
  const about = el('p');
  const road = el('input', { type: 'text', maxlength: `${LONGEST_ROAD_NAME}`, autocomplete: 'off', id: 'sign-road' });
  const name = el('input', { type: 'text', maxlength: `${LONGEST_FIRST_NAME}`, autocomplete: 'given-name', id: 'sign-name', placeholder: 'Optional' });
  const status = el('p', { class: 'sheet-status', role: 'status' });
  const printed = el('div', { class: 'print', 'aria-hidden': 'true' });
  document.body.append(printed);
  let order: SignOrder | null = null;

  const element = el('dialog', { class: 'sheet', 'aria-labelledby': 'sheet-title' },
    button(icon('close'), 'round sheet-close', () => element.close(), 'Close'),
    picture,
    el('div', 'sheet-side',
      el('h2', { id: 'sheet-title' }, 'Your sign'),
      about,
      el('p', '', 'Print it for the fridge, or send the link: they guess first, then see where you braked.'),
      el('label', { for: 'sign-road' }, 'Road', road),
      el('label', { for: 'sign-name' }, 'Your first name', name),
      button('Send the link', 'main', () => void send()),
      el('div', 'sheet-more', button('Print', 'plain', print), button('Save picture', 'plain', () => void save())),
      status));
  element.addEventListener('click', (event) => {
    if (event.target === element) element.close();
  });

  const roadName = () => tidyName(road.value, LONGEST_ROAD_NAME) || 'My road';

  function link(): string {
    const { curve, speed, grip, guess } = order!;
    const code = encodeShare({ road: curve.id ?? { ...curve, name: roadName() }, speed, grip, guess, from: name.value });
    return `${location.href.split('#')[0]}#${code}`;
  }

  async function send(): Promise<void> {
    const url = link();
    const text = 'I braked here. Where would you?';
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: roadName(), text, url });
        return;
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = 'Link copied. Paste it in a message.';
    } catch {
      // Some browsers don't let a page copy. Show the link, ready to copy by hand.
      const box = el('input', { type: 'text', readonly: '', 'aria-label': 'Your link', value: url });
      status.replaceChildren('Copy this link: ', box);
      box.select();
    }
  }

  const poster = () => {
    const { text, place, speed, grip, braking, last, landmark, onWet, path, sign } = order!;
    return paintPoster(1700, { text, road: roadName(), place, speed, ice: iceName(grip).toLowerCase(), braking, last, landmark, onWet, path, sign });
  };

  function print(): void {
    const image = el('img', { alt: '', src: poster().toDataURL('image/png') });
    document.querySelectorAll('.print').forEach((other) => other.replaceChildren());
    printed.replaceChildren(image);
    image.decode().then(() => window.print(), () => window.print());
  }

  async function save(): Promise<void> {
    const blob = await new Promise<Blob | null>((done) => poster().toBlob(done, 'image/png'));
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    el('a', { href: url, download: `${roadName().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || 'My road'} sign.png` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    status.textContent = 'Saved as a picture.';
  }

  return {
    element,
    open(next) {
      order = next;
      road.value = next.curve.name;
      status.textContent = '';
      about.textContent = `${next.landmark ? `On ${iceName(next.grip).toLowerCase()} at ${say.speed(next.speed)}, start braking at ${next.landmark.name}.` : `For ${say.speed(next.speed)} on ${iceName(next.grip).toLowerCase()}.`} The sign gives you 1.5 seconds to react. The last chance is ${spotWords(next.last)}.`;
      void signFont().then(() => {
        const canvas = paintSign(900, next.text);
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', `Yellow road sign with the shape of your curve. On ice, brake here, down to ${next.text.speed} ${next.text.unit}. Curve in ${next.text.distance}.`);
        picture.replaceChildren(canvas);
      });
      element.showModal();
    },
  };
}
