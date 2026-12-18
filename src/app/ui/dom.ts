/** A small helper for building the page: a tag with classes, some attributes, and what goes inside. */
import '../style/plates.css';
type Inside = Node | string | null | false | undefined;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, about: string | (Partial<Record<string, string>> & { class?: string }) = '', ...inside: Inside[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (typeof about === 'string') {
    if (about) element.className = about;
  } else {
    for (const [name, value] of Object.entries(about)) if (value !== undefined) element.setAttribute(name, value);
  }
  for (const part of inside) if (part) element.append(part);
  return element;
}

export function button(text: string | Node, className: string, press: () => void, label?: string): HTMLButtonElement {
  const made = el('button', { class: className, type: 'button', ...(label ? { 'aria-label': label } : {}) }, text);
  made.addEventListener('click', press);
  return made;
}

/** Small drawings for buttons, all in one line weight. */
const PATHS = {
  back: 'M14.5 5L7.5 12l7 7',
  first: 'M6.5 5v14M17.5 5L10.5 12l7 7',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20',
  close: 'M6 6l12 12M18 6L6 18',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  share: 'M12 15V4M7.500 8L12 3.500 16.500 8M6 12v8h12v-8',
} as const;

export function icon(name: keyof typeof PATHS): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}
