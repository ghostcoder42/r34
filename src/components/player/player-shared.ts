/** Shared constants and helpers for the gesture player modules. */

/** Center-HUD content kinds (drives both JS state and worklet SVs). */
export const HUD_NONE = 0;
export const HUD_SEEK = 1;
export const HUD_VOLUME = 2;
export const HUD_BRIGHTNESS = 3;
export const HUD_SPEED = 4;

/** Axis lock for the pan gesture (decided after ~10dp of travel). */
export const AXIS_NONE = 0;
export const AXIS_H = 1;
export const AXIS_V = 2;

// 'worklet' required: Reanimated 4 doesn't auto-workletize called functions.
export function clamp(v: number, min: number, max: number) {
  'worklet';
  return Math.min(max, Math.max(min, v));
}

/** Percent of the window width the inline band takes; the rest is split into
 *  two equal gutters. */
const INLINE_BAND_WIDTH_PCT = 95;

/**
 * Geometry of the inline (non-fullscreen) 16:9 band in a window `windowWidth`
 * dp wide on a screen with `pixelRatio`: centered, a small gutter on each
 * side, and whole device pixels — its width a multiple of 16 px, so the 9:16
 * height is whole pixels too and a 16:9 frame lands on the pixel grid rather
 * than across pixel edges.
 */
export function inlineBandLayout(windowWidth: number, pixelRatio: number) {
  const windowPx = Math.round(windowWidth * pixelRatio);
  // Integer arithmetic: a window that is exactly 95%-aligned must not lose a
  // 16 px step to floating-point error.
  const widthPx = Math.floor((windowPx * INLINE_BAND_WIDTH_PCT) / (100 * 16)) * 16;
  return {
    /** Band size (dp). */
    width: widthPx / pixelRatio,
    height: (widthPx * 9) / 16 / pixelRatio,
    /** Gap between each window edge and the band (dp). */
    side: (windowPx - widthPx) / 2 / pixelRatio,
  };
}

export const ABS_FILL = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

/** Drop shadow for timecodes over bright frames. */
export const TIME_TEXT_STYLE = {
  textShadowColor: 'rgba(0,0,0,0.9)',
  textShadowRadius: 3,
  textShadowOffset: { width: 0, height: 1 },
} as const;

// Inline style, not bg-* className: NativeWind v5 preview drops bg-*
// classes on views that also carry a style prop.

export const OVERLAY_BG = 'rgba(0,0,0,0.8)';
export const HUD_BG = 'rgba(0,0,0,0.85)';

export function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
