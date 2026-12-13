/** Going to another road. A squall blows through, and when it clears you're somewhere else. */
import type { Setup } from '../../core/sim';
import { toRoad, type RealCurve } from '../../core/road';
import { ahead, film, waiting } from './camera';
import * as copy from './copy';
import { evening } from './looks';
import { momentAt, tellNight, type Night } from './night';
import type { Squall } from './squall';
import { wait, type Tale } from './tale';

/** Where the drive begins when it plays by itself. Nobody needs more calm road than this before the curve. */
const opens = ({ curveAt }: Night) => Math.max(0, curveAt - 5);

export function makeTravel(tale: Tale, squall: Squall): { visit(place: RealCurve): Promise<void> } {
  const { set, clock, page, line, fan, marks, edges, dials, frame } = tale;
  const { stage } = set;

  async function visit(place: RealCurve): Promise<void> {
    const gone = tale.enter('travel');
    page.say(null);
    page.offer(null);
    dials.hide();
    delete document.body.dataset.start;
    await squall.blow();
    if (gone()) return;

    // From here until it lifts, nobody can see anything but snow.
    const setup: Setup = { speed: place.speedLimit ?? 17.9, grip: 0.12 }, road = toRoad(place);
    marks.only();
    edges.clear();
    edges.clearCrossing();
    fan.clear();
    stage.setLook(evening, 0);
    if (!(await set.change(road)) || gone()) return;
    tale.friend = tale.guess = null;
    tale.losses = 0;
    tale.night = tellNight(road, setup, place);
    set.beams = 1;
    page.credit(true);
    stage.setGrip(setup.grip);
    stage.setDrive(null);
    clock.wind(tale.night.end, opens(tale.night));
    set.show(momentAt(tale.night.drive, clock.t));
    tale.cut(waiting(tale.night, clock, frame));
    squall.lift();
    await wait(0.45);
    if (gone()) return;

    tale.enter('pace');
    page.say(copy.askPace(place.name));
    dials.show(setup, null);
    dials.onMove = (next) => {
      stage.setGrip(next.grip, 0.25);
      tale.night = tellNight(road, next, place);
      clock.wind(tale.night.end, opens(tale.night));
      set.show(momentAt(tale.night.drive, clock.t));
    };
    page.offer({ label: 'Let it run', run: () => void play() }, { label: 'Another road', run: () => tale.openRoads() });
  }

  /** The crash, forwards, once. */
  async function play(): Promise<void> {
    const gone = tale.enter('watch'), { night } = tale;
    dials.hide();
    page.say(null);
    page.offer(null);
    tale.lookFor(night);
    line.set(night);
    stage.setDrive(night.drive);
    clock.wind(night.end, opens(night));
    tale.refresh();
    tale.glide(film(night, clock, frame), 0.6);
    if (!(await clock.roll(night.end, night.end - clock.t, true)) || gone()) return;
    if (night.leaves !== null) return tale.go.film(copy.replayed(night));
    tale.glide(ahead(frame), 1.6);
    tale.go.look(copy.itHolds(night));
  }

  return { visit };
}
