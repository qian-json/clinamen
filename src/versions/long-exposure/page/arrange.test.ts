import { describe, expect, it } from 'vitest';
import { arrange, touch, type Put, type Sheet, type Want } from './arrange';

const page = { left: 10, right: 990, top: 10, bottom: 590 };
const sheet = (more: Partial<Sheet> = {}): Sheet => ({ page, taken: [], bright: [], high: 20, away: 40, ...more });
const want = (name: string, x: number, y: number, wide = [200, 90]): Want => ({ name, x, y, wide, left: true });
const boxes = (put: Map<string, Put>) => [...put.values()].map(({ box }) => box);

describe('a place for every label', () => {
  it('is right beside its spot when there is room', () => {
    expect(arrange([want('a', 500, 300)], sheet()).get('a')).toMatchObject({ left: true, wording: 0, box: { left: 260, right: 460, top: 290, bottom: 310 } });
  });
  it('keeps labels apart when their spots are close together', () => {
    const put = boxes(arrange([want('a', 500, 300), want('b', 505, 304), want('c', 495, 296), want('d', 500, 310)], sheet()));
    expect(put).toHaveLength(4);
    put.forEach((a, i) => put.slice(i + 1).forEach((b) => expect(touch(a, b)).toBe(false)));
  });
  it('moves off the words, to the other side or to shorter words', () => {
    const words = { left: 0, right: 400, top: 0, bottom: 500 }, { left, box } = arrange([want('a', 500, 300)], sheet({ taken: [words] })).get('a')!;
    expect(touch(box, words)).toBe(false);
    expect(left || box.left > 500).toBe(true);
  });
  it('leaves out an optional one that would end up out of order', () => {
    const wants = [want('low', 500, 320), want('high', 500, 296), { ...want('between', 500, 308), optional: true, oneSided: true }];
    expect([...arrange(wants, sheet()).keys()]).toEqual(['low', 'high']);
  });
  it('leaves out one that fits nowhere', () => {
    expect(arrange([want('a', 500, 300)], sheet({ taken: [page] })).size).toBe(0);
  });
  it('stays where it was when two places are nearly as good', () => {
    const light = [{ x: 400, y: 300 }, { x: 420, y: 301 }, { x: 440, y: 302 }], first = arrange([want('a', 500, 300)], sheet({ bright: light }));
    const then = arrange([want('a', 500, 300)], sheet({ was: first }));
    expect(then.get('a')!.left).toBe(first.get('a')!.left);
  });
});
