/** The two things everything depends on, as the same two sliders on the map and on the road. */
import * as say from '../units';
import { createSlider, type Slider } from './slider';

/** m/s. 15 to 60 mph. */
export const SPEEDS = { least: 6.7, most: 26.9, usual: 17.9 };
export const GRIPS = { least: 0.06, most: 0.2, usual: 0.12 };

const within = (value: number, { least, most }: { least: number; most: number }) => Math.max(least, Math.min(most, value));
export const aSpeed = (value: number) => within(value, SPEEDS);
export const aGrip = (value: number) => within(value, GRIPS);

/** Words for a grip between wet ice and rough ice. */
export const iceName = (grip: number): string => (grip < 0.09 ? 'Wet ice' : grip < 0.15 ? 'Ice' : 'Rough ice');

export const speedSlider = (onInput: (speed: number) => void): Slider => createSlider({
  label: 'Your speed', min: SPEEDS.least, max: SPEEDS.most, value: SPEEDS.usual,
  say: (value) => [say.speedNumber(value), say.speedUnit()],
  onInput,
});

export function iceSlider(onInput: (grip: number) => void): Slider {
  const slider = createSlider({
    label: 'The ice', min: GRIPS.least, max: GRIPS.most, value: GRIPS.usual, ends: ['Wet', 'Cold and rough'],
    say: (value) => [iceName(value), ''],
    onInput,
  });
  slider.element.classList.add('wordy');
  return slider;
}
