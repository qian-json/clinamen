/** The paper tags: what to do, where you let go, the last chance, where a person has to start, and what a knob says while you turn it. */
import type { Model } from '../model/model';
import { HALF, OTHER } from '../model/land';
import { onBlock, onPieces, spotAt, stepAside } from '../model/place';
import { feet, miles } from '../play/units';
import { roadName } from '../play/weather';
import type { Story } from '../play/types';
import type { Hands } from './hands';

export interface Tags {
  /** A friend's guess. Shown once you've made yours. */
  setFriend(friend: { name: string; needs: number | null } | null): void;
  refresh(): void;
}

type Box = { x0: number; y0: number; x1: number; y1: number };

function makeTag(host: HTMLElement, kind: string) {
  const element = document.createElement('div');
  element.className = `tag ${kind}`;
  const words = document.createElement('span');
  const small = document.createElement('small');
  element.append(words, small);
  host.append(element);
  let size = { w: 0, h: 0 };
  let said = '';
  return {
    say(text: string, more = '') {
      if (said === text + more) return;
      said = text + more;
      words.textContent = text;
      small.textContent = more;
      small.hidden = !more;
      size = { w: element.offsetWidth, h: element.offsetHeight };
    },
    /**
     * Stand over a spot on a stem, higher when another tag is in the way. Off the page it keeps to the edge.
     * `lean` -1 or 1 hangs it to the left or the right of its spot, so two of them fit side by side.
     */
    put(at: { x: number; y: number }, stem: number, taken: Box[], lean = 0) {
      const x = Math.min(innerWidth - size.w / 2 - 8, Math.max(size.w / 2 + 8, at.x + lean * (size.w / 2 - 6)));
      let top = at.y - size.h - stem;
      for (const box of [...taken].sort((a, b) => b.y0 - a.y0)) {
        if (x + size.w / 2 + 6 > box.x0 && x - size.w / 2 - 6 < box.x1 && top + size.h + 6 > box.y0 && top < box.y1) top = box.y0 - size.h - 8;
      }
      top = Math.max(6, top);
      taken.push({ x0: x - size.w / 2, x1: x + size.w / 2, y0: top, y1: top + size.h });
      element.style.transform = `translate(${Math.round(x - size.w / 2)}px, ${Math.round(top)}px)`;
      element.style.setProperty('--stem', `${Math.max(0, Math.round(at.y - top - size.h))}px`);
      element.style.setProperty('--foot', `${Math.round(at.x - x + size.w / 2)}px`);
    },
    /** Lie to the left of a spot, with a line across to it. For a road that runs up the screen. */
    beside(at: { x: number; y: number }, right: number, taken: Box[]) {
      const x = Math.max(6, right - size.w);
      let top = Math.round(at.y - size.h / 2);
      for (const box of [...taken].sort((a, b) => a.y0 - b.y0)) if (x < box.x1 && x + size.w > box.x0 && top < box.y1 + 4 && top + size.h > box.y0) top = Math.round(box.y1 + 6);
      taken.push({ x0: x, x1: x + size.w, y0: top, y1: top + size.h });
      element.style.transform = `translate(${Math.round(x)}px, ${top}px)`;
      element.style.setProperty('--reach', `${Math.max(0, Math.round(at.x - x - size.w))}px`);
    },
    lies: (on: boolean) => element.classList.toggle('lies', on),
    show: (on: boolean) => element.classList.toggle('on', on),
  };
}

export function createTags(model: Model, story: Story, hands: Hands): Tags {
  const host = document.getElementById('pins')!;
  const [car, you, pal, own, answer, person, gap, dial] = ['car', 'you', 'pal', 'own', 'answer', 'person', 'gap', 'dial'].map((kind) => makeTag(host, kind));
  let friend: { name: string; needs: number | null } | null = null;

  /** Stand the answer over the lane, or on a phone beside the road so the red stays clear. */
  function putAnswer(before: number, taken: Box[]): void {
    const { block } = model;
    const tall = block.shape === 'tall' && block.other === 1 && block.road.curve.left;
    answer.lies(tall);
    const s = block.road.curve.start - before;
    const [spot, edge] = [spotAt(block, s), spotAt(block, s, HALF + OTHER + 1)];
    if (!tall) return answer.put(model.toPage(spot.x, spot.y, 0.3), 46, taken);
    answer.beside(model.toPage(spot.x, spot.y, 0.2), model.toPage(edge.x, edge.y, 0.2).x, taken);
  }

  const top = (thing: { object: { position: { x: number; y: number; z: number } }; top: number }) => {
    const { x, y, z } = thing.object.position;
    return model.toPage(x, -z, y + thing.top);
  };

  function refresh(): void {
    const { answer: found, stage, guess, phase } = story;
    const taken: Box[] = [];
    const away = phase === 'driving' || phase === 'waiting';
    const out = stage !== 'ask' && story.crashes && !away;

    const { holding } = hands;
    const turning = holding === 'speed' || holding === 'heat' || holding === 'bend';
    dial.show(turning);
    if (turning) {
      const { knob, knobSize, cold, warm } = model.tray;
      if (holding === 'speed') dial.say(miles(story.mph));
      else if (holding === 'heat') dial.say(`${Math.round(story.degrees)}°F`, `${roadName(story.degrees)}, grip ${story.setup.grip.toFixed(2)}`);
      else dial.say(`Radius ${feet(story.road.curve.radius)}`);
      const { x, y } = spotAt(model.block, story.road.curve.start + 24);
      const at = holding === 'speed' ? model.toPage(knob.x, -knob.z + knobSize, knob.y + 4)
        : holding === 'heat' ? model.toPage(cold.x + (warm.x - cold.x) * Math.min(1, story.degrees / 50), -cold.z, cold.y + 2) : model.toPage(x, y, 2);
      dial.put(at, 26, taken);
    }

    const ideal = found?.t != null ? story.before(found.t) : null;
    const marked = out && (stage === 'found' || stage === 'answer' || stage === 'all') && ideal !== null;
    const spot = spotAt(model.block, story.road.curve.start - (ideal ?? 0));
    const here = onBlock(model.block, spot.x, spot.y, 0.5) || onPieces(model.block, model.laid.joined, story.road.curve.start - (ideal ?? 0), 0);
    answer.show(marked && here);
    if (marked && here) {
      answer.say('Last chance', ideal > 1 ? `${feet(ideal)}, perfect driver` : ideal > -1 ? 'the start of the curve' : `${feet(-ideal)} into the curve`);
      putAnswer(ideal, taken);
    }

    const standing = stage === 'all' && out && model.sign.object.visible;
    person.show(standing);
    if (standing) {
      const { joined } = model.laid;
      const far = !story.cut && story.person > story.road.curve.start - model.block.entry + joined * model.block.piece;
      // The sign itself says how far. On a small phone the long words would run into the blue tag.
      person.say(model.block.shape === 'tall' && innerHeight < 720 ? 'For a person' : 'A person starts here', far ? 'We ran out of road' : '');
      person.put(top(model.sign), 10, taken);
    }
    const skipped = standing && story.cut > 0;
    gap.show(skipped);
    if (skipped) {
      const { block, laid } = model;
      const step = stepAside(block, laid.joined);
      // Written on the table, just past whichever side of the gap is nearer to you.
      const [a, b] = block.reach.map((n) => {
        const end = spotAt(block, block.entry - laid.joined * block.piece, n);
        return model.toPage(end.x + step.x / 2, end.y + step.y / 2, model.tray.table);
      });
      gap.say(`${feet(story.cut)} left out`);
      if (block.shape === 'tall') gap.put(a.x < b.x ? a : b, -12, taken, -1);
      else gap.put(a.y > b.y ? a : b, -30, taken, block.road.curve.left ? 1 : -1);
    }

    const flagged = out && !!guess;
    const palled = !!friend && out;
    you.show(flagged);
    pal.show(palled);
    // Two guesses close together hang to either side of their flags.
    const [mine, theirs] = [top(model.flag), top(model.friend)];
    const lean = flagged && palled && Math.abs(mine.x - theirs.x) < 110 && Math.abs(mine.y - theirs.y) < 60 ? (mine.x < theirs.x ? -1 : 1) : 0;
    if (flagged) {
      you.say('Your guess');
      you.put(mine, 6, taken, lean);
    }
    if (friend && palled) {
      // On a small phone there's only room for the name.
      pal.say(friend.name, friend.needs === null || (model.block.shape === 'tall' && innerHeight < 720) ? '' : `needed about ${feet(friend.needs)}`);
      pal.put(theirs, 6, taken, -lean);
    }

    const best = story.runs.findLast((run) => run.cause === 'kept' && run.braked === story.kept);
    const flag = best && stage === 'all' && out ? model.tries.find(best.number) : null;
    own.show(!!flag);
    if (flag) {
      own.say(story.sure ? 'Your own last chance' : 'You got round from here');
      const at = top(flag);
      const aside = model.block.shape === 'tall' && model.block.other === 1;
      own.lies(aside);
      if (aside) own.beside({ x: at.x, y: at.y + 8 }, at.x - 46, taken);
      else own.put(at, 6, taken);
    }

    const inHand = phase === 'held' && story.crashes && stage === 'ask';
    const resting = phase === 'rest' && stage === 'ask' && story.crashes && !turning;
    car.show(inHand || resting);
    if (inHand || resting) {
      const left = (story.crash.leftLaneAt ?? 0) - story.now;
      car.say(resting ? 'Pull me back' : left > 0.05 ? `${left.toFixed(1)} s before it left its lane` : 'Already out of its lane');
      car.put(model.toPage(story.where.x, story.where.y, 2), 24, taken);
    }
  }
  model.onDrawn(refresh);

  return {
    setFriend(next) {
      friend = next;
      refresh();
    },
    refresh,
  };
}
