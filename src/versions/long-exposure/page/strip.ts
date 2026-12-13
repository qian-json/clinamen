/**
 * A ruled strip you pull past a needle, like the scale on a lens. Works with a finger, a mouse, the wheel and
 * the arrow keys. It reports while it moves and once more when it has come to rest.
 */
export interface StripOptions {
  label: string;
  least: number;
  most: number;
  /** Where ticks go, in the strip's own units, and which of them get a longer one. */
  ticks: { at: number; long?: boolean }[];
  /** Pixels for one unit. */
  scale: number;
  /** One press of an arrow key. */
  step: number;
  say(value: number): string;
  moved(value: number): void;
  rested(value: number): void;
}

export interface Strip {
  element: HTMLElement;
  value: number;
  set(value: number): void;
  /** Writes the words again, after the units changed. */
  refresh(): void;
  readonly held: boolean;
}

export function makeStrip(options: StripOptions): Strip {
  const { label, least, most, ticks, scale, step, say, moved, rested } = options;
  const element = document.createElement('div');
  element.className = 'strip';
  element.tabIndex = 0;
  element.setAttribute('role', 'slider');
  element.setAttribute('aria-label', label);
  element.setAttribute('aria-valuemin', '0');
  element.setAttribute('aria-valuemax', '100');
  const name = document.createElement('span'), reading = document.createElement('output'), scaleBox = document.createElement('div'), tape = document.createElement('div');
  name.className = 'strip-name';
  name.textContent = label;
  reading.className = 'strip-reading';
  scaleBox.className = 'strip-scale';
  tape.className = 'strip-tape';
  for (const { at, long } of ticks) {
    const tick = document.createElement('i');
    tick.style.left = `${(at - least) * scale}px`;
    if (long) tick.className = 'long';
    tape.append(tick);
  }
  scaleBox.append(tape);
  element.append(name, reading, scaleBox);

  let value = least, speed = 0, press: { id: number; x: number; from: number; at: number; last: number } | null = null, coast = 0, quiet = 0;
  const clamp = (v: number): number => Math.max(least, Math.min(most, v));
  const write = (): void => {
    tape.style.transform = `translateX(${(-(value - least) * scale).toFixed(2)}px)`;
    const words = say(value);
    reading.textContent = words;
    element.setAttribute('aria-valuenow', String(Math.round((100 * (value - least)) / (most - least))));
    element.setAttribute('aria-valuetext', words);
  };
  const move = (to: number): void => {
    const next = clamp(to);
    if (next === value) return;
    value = next;
    write();
    moved(value);
  };
  const rest = (): void => {
    clearTimeout(quiet);
    quiet = window.setTimeout(() => rested(value), 90);
  };
  /** A flick carries on a little. */
  const roll = (): void => {
    speed *= 0.9;
    if (Math.abs(speed) * scale < 0.15 || press) {
      coast = 0;
      if (!press) rest();
      return;
    }
    move(value + speed);
    coast = requestAnimationFrame(roll);
  };

  element.addEventListener('pointerdown', (e) => {
    if (press || e.button > 0) return;
    cancelAnimationFrame(coast);
    clearTimeout(quiet);
    press = { id: e.pointerId, x: e.clientX, from: value, at: performance.now(), last: value };
    speed = 0;
    element.setPointerCapture(e.pointerId);
    element.classList.add('held');
  });
  element.addEventListener('pointermove', (e) => {
    if (press?.id !== e.pointerId) return;
    const now = performance.now(), was = value;
    move(press.from - (e.clientX - press.x) / scale);
    speed = speed * 0.5 + ((value - was) / Math.max(1, now - press.at)) * 16 * 0.5;
    press.at = now;
  });
  const letGo = (e: PointerEvent): void => {
    if (press?.id !== e.pointerId) return;
    if (performance.now() - press.at > 60) speed = 0;
    press = null;
    element.classList.remove('held');
    roll();
  };
  element.addEventListener('pointerup', letGo);
  element.addEventListener('pointercancel', letGo);
  element.addEventListener('wheel', (e) => {
    e.preventDefault();
    move(value + (e.deltaX + e.deltaY) / scale / 3);
    rest();
  }, { passive: false });
  element.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step, PageDown: -5 * step, PageUp: 5 * step }[e.key];
    const to = e.key === 'Home' ? least : e.key === 'End' ? most : by === undefined ? null : value + by;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    move(to);
    rest();
  });
  write();
  return {
    element,
    get value() { return value; },
    get held() { return press !== null || coast !== 0; },
    set(next) {
      value = clamp(next);
      write();
    },
    refresh: write,
  };
}
