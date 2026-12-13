/** Changing the night: speed, ice, and how tight the curve is. The answer moves along the road while the sliders do. */
import { makeCurve, type Road, type Setup } from '../../core/sim';
import { ahead, type overview } from './camera';
import * as copy from './copy';
import { clearAir, evening } from './looks';
import { brakeTime, momentAt, tellNight, type Night } from './night';
import type { Tale } from './tale';

/** Metres of straight road before the curve the page makes itself. */
const LEAD = 282;
export const madeRoad = (radius: number): Road => makeCurve({ radius, angleDeg: 90, lead: LEAD, left: true, runout: 120 });

/** Where the car waits while the sliders move: at the place to brake, or at the curve when it makes it round. */
const resting = (night: Night) => (night.leaves === null ? night.curveAt : brakeTime(night));

export function makeTuning(tale: Tale, shot: { wide(): ReturnType<typeof overview>; measure(): void }): { tune(): void } {
  const { set, sim, clock, page, line, fan, marks, edges, dials, frame } = tale;
  const { stage } = set;
  let settling = 0, rebuilding = 0;

  function tune(): void {
    tale.enter('tune');
    const { night } = tale;
    marks.only('chance', 'brake');
    tale.guess = null;
    fan.fade(0);
    edges.clearCrossing();
    stage.setDrive(night.drive);
    set.beams = 1.7;
    dials.show(night.setup, night.place ? null : night.road.curve.radius);
    dials.onMove = retell;
    tale.glide(shot.wide(), 2);
    stage.setLook(clearAir, 2);
    page.offer({ label: 'Done', run: () => void finish() });
    show();
  }

  function retell(setup: Setup, bend: number | null, bent: boolean): void {
    const { night } = tale;
    stage.setGrip(setup.grip, 0.25);
    if (bent) {
      clearTimeout(rebuilding);
      rebuilding = window.setTimeout(() => void rebuild(), 800);
    }
    // Both roads are the same up to the curve, so the car and the bars can move before the new one is built.
    const road = bent && bend !== null ? madeRoad(bend) : night.road;
    if (bent) edges.sketch(road);
    change(tellNight(road, setup, night.place));
  }

  /** Builds the world around a bent road. It holds the page up for a tenth of a second, so it waits until everything on screen is still. */
  async function rebuild(): Promise<void> {
    rebuilding = 0;
    const { road } = tale.night;
    if (!(await set.change(road)) || tale.night.road !== road) return;
    stage.setGrip(tale.night.setup.grip);
    stage.setDrive(tale.night.drive);
    show(!tale.night.answer);
    edges.clear();
  }

  function change(next: Night): void {
    tale.night = next;
    tale.friend = null;
    line.set(next);
    shot.measure();
    stage.setDrive(next.drive);
    if (next.leaves !== null) {
      void sim.roughChance(next.road, next.drive, next.setup).then((answer) => {
        if (!answer || tale.night !== next || next.answer) return;
        next.answer = answer;
        show(true);
      });
    }
    clearTimeout(settling);
    settling = window.setTimeout(() => {
      if (tale.night !== next || next.leaves === null) return;
      tale.lookFor(next);
      void tale.answered().then(() => tale.night === next && show());
    }, 260);
    show(true);
  }

  function show(rough = false): void {
    if (tale.act !== 'tune') return;
    const { night } = tale;
    if (night.leaves === null) marks.only();
    else marks.answer(night, { chance: true, brake: true });
    line.reveal();
    const now = momentAt(night.drive, resting(night));
    set.show(now);
    marks.from(now.s);
    page.say({ ...copy.tuned(night, rough), live: true });
  }

  async function finish(): Promise<void> {
    dials.hide();
    clearTimeout(settling);
    if (rebuilding) {
      clearTimeout(rebuilding);
      await rebuild();
    }
    const { night } = tale;
    if (night.leaves !== null) {
      tale.lookFor(night);
      await tale.answered();
    }
    set.beams = 1;
    clock.wind(night.end, resting(night));
    tale.refresh();
    tale.glide(ahead(frame), 1.8);
    stage.setLook(evening, 1.8);
    line.reveal();
    if (night.leaves === null) return tale.go.look(copy.itHolds(night));
    marks.answer(night, { chance: true, brake: true });
    void fan.follow(night, momentAt(night.drive, clock.t), true);
    tale.go.look(copy.tuned(night, false));
  }

  return { tune };
}
