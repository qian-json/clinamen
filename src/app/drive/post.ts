/** The table's road sign, full size at the roadside. */
import type { Scene } from 'three';
import type { Road } from '../../core/sim';
import { speedNumber, speedUnit } from '../units';
import { makeSign } from '../table/model/sign';
import { pointOn } from './path';

/** The table's sign is in board units. This makes its diamond about 2.6 metres across. */
const SIZE = 0.32;
/** Metres from the middle of your lane. */
const ASIDE = 4.3;

export interface Post {
  stand(sign: { road: Road; s: number; speed: number; left: boolean; leftHand: boolean }, heightAt: (x: number, y: number, near: number) => number): void;
  hide(): void;
  /** True while it's still coming up. */
  step(seconds: number): boolean;
  dispose(): void;
}

export function createPost(scene: Scene): Post {
  const sign = makeSign(16);
  sign.size = SIZE;
  scene.add(sign.object);
  return {
    stand({ road, s, speed, left, leftHand }, heightAt) {
      const at = pointOn(road, s, leftHand ? ASIDE : -ASIDE);
      sign.say(speedNumber(speed), speedUnit(), left);
      sign.stand(at.x, at.y, heightAt(at.x, at.y, s), at.psi, Math.PI / 2 - at.psi);
      sign.show(true);
    },
    hide: () => sign.show(false),
    step: (seconds) => sign.step(seconds),
    dispose() {
      sign.object.removeFromParent();
      sign.dispose();
    },
  };
}
