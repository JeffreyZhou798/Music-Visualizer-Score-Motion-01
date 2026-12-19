import {expect, it} from 'vitest';
import {paperAppearance, paperLayout} from './paperAppearance';

it('trims oversized gutters while keeping score coordinates aligned to the paper texture', () => {
  const layout = paperLayout(1000, 800, 100, 900);
  expect(layout.width).toBeLessThan(1000);
  for (const x of [100, 500, 900]) {
    const textureX = x - layout.left + layout.margin;
    const worldX = layout.centerX - layout.width / 2 + textureX;
    expect(worldX).toBeCloseTo(x);
  }
  expect(layout.centerX - layout.width / 2).toBeLessThan(100);
  expect(layout.centerX + layout.width / 2).toBeGreaterThan(900);
});

it('preserves edge content and safely falls back when SVG bounds are missing', () => {
  const layout = paperLayout(1000, 800, NaN, NaN);
  expect(layout.left).toBe(0); expect(layout.right).toBe(1000);
  expect(layout.margin).toBe(40); expect(layout.width).toBe(1080);
  expect(paperLayout(1000, 800, 0, 1000)).toEqual(layout);
});

it('offers distinct neutral papers and retains the original purple lighting as an option', () => {
  expect(paperAppearance('lavender')).toEqual(paperAppearance('unknown'));
  expect(paperAppearance('lavender').fill).toBe('#a67bcc');
  const colors = new Set<string>();
  for (const value of ['ivory', 'white', 'gray']) {
    const appearance = paperAppearance(value);
    colors.add(appearance.paper);
    expect(appearance.fill).toBe('#ffffff');
    expect(appearance.ambient).toBe('#ffffff');
  }
  expect(colors.size).toBe(3);
});
