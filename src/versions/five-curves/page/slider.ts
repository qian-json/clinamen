import { make } from './dom';

interface Options { label: string; min: number; max: number; step: number; value: number; tell(v: number): string; change(v: number): void }

/** A smooth slider with its value spelled out above it. */
export function slider({ label, min, max, step, value, tell, change }: Options): HTMLElement {
  const box = make('label', 'slider'), name = make('span', '', label), said = make('b', '', tell(value)), input = make('input');
  input.type = 'range';
  Object.assign(input, { min: String(min), max: String(max), step: String(step) });
  input.value = String(value);
  const show = () => {
    const v = Number(input.value);
    said.textContent = tell(v);
    input.setAttribute('aria-valuetext', tell(v));
    input.style.setProperty('--at', `${((v - min) / (max - min)) * 100}%`);
  };
  input.addEventListener('input', () => {
    show();
    change(Number(input.value));
  });
  show();
  box.append(name, said, input);
  return box;
}
