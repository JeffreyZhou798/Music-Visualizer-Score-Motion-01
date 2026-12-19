import {expect, it} from 'vitest';
import {renderPixelRatio} from './recordingPerformance';

it('keeps preview sharp and caps the recording drawing buffer to a practical size', () => {
  expect(renderPixelRatio(2, 1440, 900, false, 60)).toBe(2);
  expect(renderPixelRatio(2, 1440, 900, true, 60)).toBe(1.2);
  expect(renderPixelRatio(2, 1440, 900, true, 120)).toBe(1);
  expect(renderPixelRatio(2, 1920, 1080, true, 60)).toBe(1);
});
