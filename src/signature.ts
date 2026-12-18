/** Signature helpers: turning a photo or drawing into ink, and placing it on pages. */
import type { Pixels } from './effects';

export interface Placement {
  /** Zero based page index. */
  pageIndex: number;
  /** Centre of the signature as a fraction of page width / height (0..1, from top left). */
  x: number;
  y: number;
  /** Signature width as a fraction of page width. */
  width: number;
  /** Small rotation in degrees, as nobody signs perfectly level. */
  rotation: number;
}

export const INK_COLORS = {
  blue: [22, 40, 120],
  black: [25, 25, 30],
} as const;
export type InkColor = keyof typeof INK_COLORS;

/**
 * Converts a signature image (dark strokes on light paper, or strokes on transparency)
 * into pure ink of the given colour with alpha from stroke darkness.
 * Returns the tight bounding box of the ink, or null if no ink was found.
 */
export function extractInk(
  px: Pixels,
  ink: readonly [number, number, number] | readonly number[],
  threshold = 0.12,
): { x: number; y: number; width: number; height: number } | null {
  const d = px.data;
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let y = 0; y < px.height; y++) {
    for (let x = 0; x < px.width; x++) {
      const i = (y * px.width + x) * 4;
      const srcA = d[i + 3] / 255;
      const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
      // Darkness relative to paper, stretched so faint pencil-grey paper becomes clear.
      let a = srcA * Math.max(0, (1 - lum - threshold) / (1 - threshold));
      a = Math.min(1, a * 1.25);
      d[i] = ink[0];
      d[i + 1] = ink[1];
      d[i + 2] = ink[2];
      d[i + 3] = Math.round(a * 255);
      if (a > 0.05) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** Pixel rectangle for a placement on a page rendered at pageW x pageH. */
export function placementRect(
  p: Placement,
  pageW: number,
  pageH: number,
  sigAspect: number,
): { cx: number; cy: number; w: number; h: number } {
  const w = Math.max(1, p.width * pageW);
  const h = w / (sigAspect > 0 ? sigAspect : 3);
  return { cx: p.x * pageW, cy: p.y * pageH, w, h };
}

/** Keeps a placement within the page and valid ranges. */
export function normalizePlacement(p: Placement, pageCount: number): Placement {
  const c = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);
  return {
    pageIndex: Math.round(c(p.pageIndex, 0, Math.max(0, pageCount - 1))),
    x: c(p.x, 0, 1),
    y: c(p.y, 0, 1),
    width: c(p.width, 0.03, 0.9),
    rotation: c(p.rotation, -15, 15),
  };
}
