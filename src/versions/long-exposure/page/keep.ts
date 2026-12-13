/** Keeping the photo as a print, or sending the curve to someone as a dare. */
import { encodeShare } from '../../../core/road';
import { STUDIO_ROAD } from '../story/place';
import type { Story } from '../story/story';
import type { Studio } from '../picture/studio';
import { make, makeButton } from './dom';
import { makePrint } from './print';
import { makeSheet, type Sheet } from './sheet';

let sheet: Sheet | null = null, url = '', turn = 0;

/** The address of this very photo, with your guess in it. Nothing in it says where a picked road is. */
function address(story: Story, from: string): string {
  const { visit: { place, setup, guess } } = story, { real } = place;
  const code = encodeShare({
    road: real ? (real.id ?? real) : `${STUDIO_ROAD}${Math.round(place.road.curve.radius)}`,
    speed: setup.speed, grip: setup.grip, from,
    ...(guess === null ? {} : { guess }),
  });
  return `${location.href.split('#')[0]}#${code}`;
}

export function openKeep(studio: Studio, story: Story): void {
  const mine = ++turn;
  sheet ??= makeSheet('Keep the photo', 'keep', () => {
    turn++;
    URL.revokeObjectURL(url);
    url = '';
  });
  const wall = make('div', 'wall', make('p', 'note', 'Printing it at full size.'));
  const save = make('a', 'main', 'Save the photo'), size = make('span', 'size');
  save.setAttribute('aria-disabled', 'true');

  const name = make('input');
  name.placeholder = 'Your first name, if you like';
  name.maxLength = 20;
  name.autocomplete = 'given-name';
  name.setAttribute('aria-label', 'Your first name, if you like');
  const told = make('p', 'note');
  told.setAttribute('role', 'status');
  const copy = makeButton('Copy the link', 'second', () => {
    const text = address(story, name.value);
    void navigator.clipboard.writeText(text).then(() => {
      told.textContent = 'Copied. It opens this same drive.';
    }, () => {
      // Some browsers only let people copy by hand.
      const box = make('input', 'by-hand');
      box.readOnly = true;
      box.value = text;
      told.replaceChildren('Copy this: ', box);
      box.select();
    });
  });
  sheet.body.replaceChildren(
    wall,
    make('div', 'save', save, size),
    make('h3', '', 'Send it to a friend'),
    make('p', '', story.visit.guess === null ? 'They get the same drive and make their own guess.' : 'They make their own guess first. Then they see yours.'),
    make('div', 'send', name, copy), told,
  );
  sheet.open();

  void makePrint(studio, story).then(async ({ canvas, words }) => {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.94));
    if (!blob || mine !== turn) return;
    url = URL.createObjectURL(blob);
    const image = make('img');
    image.src = url;
    image.alt = words;
    wall.replaceChildren(image);
    save.href = url;
    save.download = 'already-crashed.jpg';
    save.removeAttribute('aria-disabled');
    size.textContent = `${canvas.width} × ${canvas.height} pixels`;
  }, () => {
    if (mine === turn) wall.replaceChildren(make('p', 'note', 'This browser ran out of room for the big print. A screenshot still works.'));
  });
}
