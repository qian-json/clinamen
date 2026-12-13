/** A real road's own bend, drawn the way a curve sign would: you come in from below and follow the arrow. */
import type { RealCurve } from '../../core/road';

interface P { x: number; y: number }

/** The line of the curve with a bit of road either side, turned so you enter going up, fitted into a square of size 1. */
export function bendLine({ points, start, end }: RealCurve): P[] {
  const room = Math.max(18, (end - start) * 0.32);
  const along: number[] = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const kept = points.filter((_, i) => along[i] >= start - room && along[i] <= end + room);
  const turn = Math.PI / 2 - Math.atan2(kept[1].y - kept[0].y, kept[1].x - kept[0].x);
  const c = Math.cos(turn), s = Math.sin(turn);
  const turned = kept.map(({ x, y }) => ({ x: x * c - y * s, y: -(x * s + y * c) }));
  const xs = turned.map((p) => p.x), ys = turned.map((p) => p.y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const size = Math.max(right - left, bottom - top);
  return turned.map(({ x, y }) => ({ x: 0.5 + (x - (left + right) / 2) / size, y: 0.5 + (y - (top + bottom) / 2) / size }));
}

/** The arrow's two parts as SVG paths, inside a square of the given side. */
export function bendPaths(curve: RealCurve, side: number, head: number): { line: string; tip: string } {
  const at = bendLine(curve).map(({ x, y }) => ({ x: x * side, y: y * side }));
  const last = at[at.length - 1], before = at[Math.max(0, at.length - 4)];
  const a = Math.atan2(last.y - before.y, last.x - before.x), c = Math.cos(a), s = Math.sin(a);
  const point = (ahead: number, out: number) => `${(last.x + c * ahead - s * out).toFixed(1)} ${(last.y + s * ahead + c * out).toFixed(1)}`;
  return {
    line: `M${at.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}`,
    tip: `M${point(head, 0)}L${point(-head * 0.45, head * 0.8)}L${point(-head * 0.45, -head * 0.8)}Z`,
  };
}

/** A yellow diamond with this road's own bend on it. */
export function bendSign(curve: RealCurve): SVGSVGElement {
  const { line, tip } = bendPaths(curve, 38, 10);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<rect x="16.5" y="16.5" width="67" height="67" rx="6" transform="rotate(45 50 50)" fill="#f7b500"/>
    <rect x="19.5" y="19.5" width="61" height="61" rx="4" transform="rotate(45 50 50)" fill="none" stroke="#14110a" stroke-width="1.8"/>
    <g transform="translate(31 31)"><path d="${line}" fill="none" stroke="#14110a" stroke-width="7.5" stroke-linejoin="round"/><path d="${tip}" fill="#14110a"/></g>`;
  return svg;
}
