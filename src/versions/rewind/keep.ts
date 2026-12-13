/** Something to take home: this road as a road sign, with the one distance you can use on it, and a link that dares a friend. */
import { CURVE_CREDIT, LONGEST_FIRST_NAME, LONGEST_ROAD_NAME, tidyName, type RealCurve } from '../../core/road';
import type { Stage } from '../../core/world';
import { conditions } from './copy';
import { sendLink } from './link';
import { chanceAt, type Night } from './night';
import { bendPaths } from './shape';
import { make, makeSheet, type Sheet } from './sheet';
import type { Story } from './story';
import { distanceText, shortDistance } from './units';

const WIDE = 1200, TALL = 1500, PICTURE = 700, STRIP = 112;
const FONT = '"Overpass Variable", sans-serif';
const YELLOW = '#f7b500', INK = '#14110a';

let sheet: Sheet | null = null;

export async function openKeep(story: Story, stage: Stage, another: () => void): Promise<void> {
  const { night } = story, { place } = night;
  if (!place || !night.answer || night.answer.t === null) return;
  const picture = await snapshot(stage);
  sheet ??= makeSheet('Keep this sign', 'keep');
  fill(sheet, story, night, place, picture, another);
  sheet.open();
}

/** The picture on screen, copied in the moment after it's drawn, because it's gone right after. */
function snapshot(stage: Stage): Promise<HTMLCanvasElement> {
  return new Promise((done) => {
    const stop = stage.onDrawn(() => {
      stop();
      const from = stage.renderer.domElement, copy = make('canvas');
      copy.width = WIDE;
      copy.height = PICTURE;
      const size = Math.max(WIDE / from.width, PICTURE / from.height), w = WIDE / size, h = PICTURE / size;
      copy.getContext('2d')!.drawImage(from, (from.width - w) * 0.62, (from.height - h) * (from.height > from.width ? 0.65 : 0.45), w, h, 0, 0, WIDE, PICTURE);
      done(copy);
    });
    stage.redraw();
  });
}

function fill(into: Sheet, story: Story, night: Night, place: RealCurve, picture: HTMLCanvasElement, another: () => void): void {
  const { brake } = night, chance = night.road.curve.start - chanceAt(night);
  let name = place.name;

  const card = make('canvas', 'card');
  card.width = WIDE;
  card.height = TALL;
  card.setAttribute('role', 'img');
  const draw = () => {
    paintCard(card, picture, { place, name, when: conditions(night), brake, chance });
    card.setAttribute('aria-label', `A yellow road sign for ${name}. ${conditions(night)}. Brake by ${distanceText(brake)} before the curve. Perfect driver, ${distanceText(chance)} ${chance > 0 ? 'before' : 'into'} the curve.`);
  };
  draw();

  const explain = make('p', '', `A second to react, then firm braking down to what the curve can hold. All of that takes about ${distanceText(brake)} at this speed. It’s a sum, not a promise, so sooner is better.`);

  const save = make('button', 'plate', 'Save the picture');
  save.type = 'button';
  save.addEventListener('click', () => card.toBlob((blob) => {
    if (!blob) return;
    const a = make('a');
    a.href = URL.createObjectURL(blob);
    a.download = `brake by, ${name.replace(/[^\p{L}\p{N} ]+/gu, '')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png'));

  const who = make('input', 'field'), road = make('input', 'field');
  who.maxLength = LONGEST_FIRST_NAME;
  who.placeholder = 'Optional';
  who.autocomplete = 'given-name';
  road.maxLength = LONGEST_ROAD_NAME;
  road.value = name;
  road.addEventListener('input', () => {
    name = tidyName(road.value, LONGEST_ROAD_NAME) || 'My road';
    draw();
  });

  const said = make('p', 'note');
  said.setAttribute('role', 'status');
  const send = make('button', 'plain', 'Send to a friend');
  send.type = 'button';
  send.addEventListener('click', () => void sendLink(story, who.value.trim(), { ...place, name }).then((what) => {
    said.textContent = `${what}. They’ll see your sign only after they plant theirs.`;
  }));

  const roads = make('button', 'plain', 'Another road');
  roads.type = 'button';
  roads.addEventListener('click', () => {
    into.close();
    another();
  });

  const side = make('div', 'keep-side',
    explain, make('div', 'keep-acts', save, send, roads), said,
    make('label', '', 'Your first name', who),
    make('label', '', 'What the road is called', road),
    make('p', 'fine', 'The link holds the shape of the road, its name, the speed, the ice, your sign and your first name if you typed one. It doesn’t say where the road is.'),
  );
  into.body.replaceChildren(make('div', 'keep-grid', card, side));
}

interface Sign {
  place: RealCurve;
  name: string;
  when: string;
  /** Metres before the curve, for a real person and for a perfect driver. */
  brake: number;
  chance: number;
}

/** Laid out like the real thing: one arrow, one number you can read from a moving car, and the small print on a strip of its own. */
function paintCard(canvas: HTMLCanvasElement, picture: HTMLCanvasElement, { place, name, when, brake, chance }: Sign): void {
  const g = canvas.getContext('2d')!, left = 84;
  const write = (text: string, y: number, size: number, weight: number, room: number) => {
    let fits = size;
    do g.font = `${weight} ${fits}px ${FONT}`; while (g.measureText(text).width > room && (fits -= 2) > 16);
    g.fillText(text, left, y);
  };
  g.drawImage(picture, 0, 0);
  g.fillStyle = YELLOW;
  g.fillRect(0, PICTURE, WIDE, TALL - PICTURE);
  g.strokeStyle = g.fillStyle = INK;
  g.lineWidth = 10;
  g.beginPath();
  g.roundRect(26, PICTURE + 26, WIDE - 52, TALL - PICTURE - STRIP - 52, 30);
  g.stroke();

  const { line, tip } = bendPaths(place, 230, 58);
  g.save();
  g.translate(WIDE - 366, PICTURE + 124);
  g.lineWidth = 44;
  g.lineJoin = 'round';
  g.stroke(new Path2D(line));
  g.fill(new Path2D(tip));
  g.restore();

  g.textBaseline = 'alphabetic';
  write(name, PICTURE + 122, 58, 720, 660);
  write('BRAKE BY', PICTURE + 250, 118, 830, 690);
  write(shortDistance(brake).toUpperCase(), PICTURE + 450, 232, 860, 690);
  write(`before the curve, at ${when}`, PICTURE + 544, 58, 680, 1030);

  g.fillRect(0, TALL - STRIP, WIDE, STRIP);
  g.fillStyle = YELLOW;
  write('One second to react, then firm braking. A sum, not a safe speed.', TALL - STRIP + 50, 29, 600, 1040);
  write(`Perfect driver: ${shortDistance(chance)} ${chance > 0 ? 'before' : 'into'}.  ${CURVE_CREDIT.text}`, TALL - STRIP + 90, 26, 500, 1040);
}
