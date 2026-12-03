import { inlineBandLayout } from './player-shared';

// [window width (dp), pixel ratio] of real screens: phones at the common
// densities, a tablet either way round, a narrow split-screen window.
const SCREENS: [number, number][] = [
  [360, 3], // 1080 px
  [411.43, 2.625], // 1080 px
  [392.73, 2.75], // 1080 px
  [780, 3], // 2340 px
  [1280, 2], // 2560 px, tablet landscape
  [900, 2], // 1800 px, tablet portrait
  [320, 2], // 640 px, split-screen
];

describe('inlineBandLayout', () => {
  it.each(SCREENS)('keeps a 2–5%% gutter on each side (%s dp at %s)', (windowWidth, pixelRatio) => {
    const band = inlineBandLayout(windowWidth, pixelRatio);
    const windowPx = Math.round(windowWidth * pixelRatio);
    const gutter = (band.side * pixelRatio) / windowPx;

    expect(gutter).toBeGreaterThanOrEqual(0.02);
    // Snapping only ever widens the gutter, by less than half a step.
    expect(gutter).toBeGreaterThanOrEqual(0.025);
    expect(gutter).toBeLessThanOrEqual(0.025 + 8 / windowPx);
    expect(gutter).toBeLessThanOrEqual(0.05);
  });

  it.each(SCREENS)(
    'is whole pixels, 16:9 and centered (%s dp at %s)',
    (windowWidth, pixelRatio) => {
      const band = inlineBandLayout(windowWidth, pixelRatio);
      const windowPx = Math.round(windowWidth * pixelRatio);
      const widthPx = band.width * pixelRatio;

      // A multiple of 16 px wide, so the 9:16 height is whole pixels too.
      expect(Number.isInteger(widthPx)).toBe(true);
      expect(widthPx % 16).toBe(0);
      expect(Number.isInteger(band.height * pixelRatio)).toBe(true);
      expect(band.height).toBeCloseTo((band.width * 9) / 16, 10);
      // Both gutters and the band add up to the window.
      expect(band.width + 2 * band.side).toBeCloseTo(windowPx / pixelRatio, 10);
    }
  );

  it('snaps to the 16 px step at or below 95% of the window', () => {
    // 95% of 1080 px is 1026 px → 1024 px (64 steps), i.e. 28 px gutters.
    expect(inlineBandLayout(360, 3)).toEqual({ width: 1024 / 3, height: 192, side: 28 / 3 });
    // 95% of 2560 px is exactly 2432 px: aligned windows must not lose a step.
    expect(inlineBandLayout(1280, 2)).toEqual({ width: 1216, height: 684, side: 32 });
  });
});
