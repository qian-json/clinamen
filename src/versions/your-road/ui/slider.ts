/** A slider that looks like a road: yellow line down the middle, and a white plate that says the value as you drag. */

export interface Slider {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
  value: number;
  /** Redraws the plate, after the units changed. */
  refresh(): void;
}

export interface SliderOptions {
  label: string;
  min: number;
  max: number;
  value: number;
  step?: number;
  /** What the plate says: a big part and a small part. */
  say(value: number): [big: string, small: string];
  /** What each end means, for people who can see it. */
  ends?: [string, string];
  onInput(value: number): void;
}

export function createSlider(options: SliderOptions): Slider {
  const element = document.createElement('label');
  element.className = 'slider';
  const name = document.createElement('span');
  name.className = 'slider-name';
  name.textContent = options.label;
  const track = document.createElement('span');
  track.className = 'slider-track';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = `${options.min}`;
  input.max = `${options.max}`;
  input.step = `${options.step ?? 'any'}`;
  input.value = `${options.value}`;
  const plate = document.createElement('span');
  plate.className = 'slider-plate';
  plate.setAttribute('aria-hidden', 'true');
  const [big, small] = [document.createElement('b'), document.createElement('i')];
  plate.append(big, small);
  track.append(input, plate);
  element.append(name, track);
  if (options.ends) {
    const ends = document.createElement('span');
    ends.className = 'slider-ends';
    ends.setAttribute('aria-hidden', 'true');
    for (const text of options.ends) ends.append(Object.assign(document.createElement('span'), { textContent: text }));
    element.append(ends);
  }

  const refresh = () => {
    const value = input.valueAsNumber;
    [big.textContent, small.textContent] = options.say(value);
    input.setAttribute('aria-valuetext', options.say(value).join(' ').trim());
    track.style.setProperty('--at', `${(value - options.min) / (options.max - options.min)}`);
  };
  input.addEventListener('input', () => {
    refresh();
    options.onInput(input.valueAsNumber);
  });
  // Arrow keys should move by something you can notice.
  input.addEventListener('keydown', (event) => {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[event.key];
    if (!way) return;
    event.preventDefault();
    input.value = `${input.valueAsNumber + (way * (options.max - options.min)) / 50}`;
    refresh();
    options.onInput(input.valueAsNumber);
  });
  refresh();

  return {
    element, input, refresh,
    get value() {
      return input.valueAsNumber;
    },
    set value(next) {
      input.value = `${next}`;
      refresh();
    },
  };
}
