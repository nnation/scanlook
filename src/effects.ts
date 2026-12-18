/**
 * Pure pixel effects that make a clean render look printed and then scanned.
 * They operate on RGBA buffers so they can be unit tested without a browser.
 */
import { createRng, gaussian, range, type Rng } from './rng';

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export type ColorMode = 'color' | 'grayscale' | 'bw';

export interface ScanSettings {
  /** Raster resolution of the "scan" in dots per inch. */
  dpi: number;
  colorMode: ColorMode;
  /** Max page rotation in degrees; each page gets a random angle in [-skew, skew]. */
  skew: number;
  /** Sensor noise strength 0..1. */
  noise: number;
  /** Brightness offset -1..1. */
  brightness: number;
  /** Contrast multiplier 0.5..2. */
  contrast: number;
  /** Off-white paper tint strength 0..1. */
  paperTone: number;
  /** Dust and toner speckle density 0..1. */
  speckles: number;
  /** Darkening along page edges 0..1. */
  edgeShadow: number;
  /** Optical softness 0..1. */
  blur: number;
  /** Faint horizontal printer banding 0..1. */
  banding: number;
  /** JPEG quality 0.3..1. */
  jpegQuality: number;
  /** Seed for repeatable output. */
  seed: number;
}

export const DEFAULT_SCAN_SETTINGS: ScanSettings = {
  dpi: 200,
  colorMode: 'grayscale',
  skew: 0.8,
  noise: 0.35,
  brightness: 0.02,
  contrast: 1.12,
  paperTone: 0.35,
  speckles: 0.3,
  edgeShadow: 0.4,
  blur: 0.35,
  banding: 0.25,
  jpegQuality: 0.72,
  seed: 1,
};

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

export function clampSettings(s: ScanSettings): ScanSettings {
  const c = (v: number, lo: number, hi: number) =>
    Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
  return {
    ...s,
    dpi: Math.round(c(s.dpi, 72, 600)),
    colorMode: (['color', 'grayscale', 'bw'] as const).includes(s.colorMode) ? s.colorMode : 'grayscale',
    skew: c(s.skew, 0, 5),
    noise: c(s.noise, 0, 1),
    brightness: c(s.brightness, -1, 1),
    contrast: c(s.contrast, 0.5, 2),
    paperTone: c(s.paperTone, 0, 1),
    speckles: c(s.speckles, 0, 1),
    edgeShadow: c(s.edgeShadow, 0, 1),
    blur: c(s.blur, 0, 1),
    banding: c(s.banding, 0, 1),
    jpegQuality: c(s.jpegQuality, 0.3, 1),
    seed: Math.floor(c(s.seed, 0, 2 ** 31)),
  };
}

/** Converts to luminance (Rec. 601) in place. */
export function toGrayscale(px: Pixels): void {
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = d[i + 1] = d[i + 2] = y;
  }
}

/** Hard black/white threshold, like a fax or "text" scan mode. */
export function toBlackWhite(px: Pixels, threshold = 160): void {
  toGrayscale(px);
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] < threshold ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
}

/** Brightness (-1..1) and contrast (around mid grey) in place. */
export function adjustLevels(px: Pixels, brightness: number, contrast: number): void {
  const d = px.data;
  const b = brightness * 255;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = clamp255((d[i] - 128) * contrast + 128 + b);
    d[i + 1] = clamp255((d[i + 1] - 128) * contrast + 128 + b);
    d[i + 2] = clamp255((d[i + 2] - 128) * contrast + 128 + b);
  }
}

/** Pulls white towards a warm, slightly grey paper colour. Dark ink is barely affected. */
export function applyPaperTone(px: Pixels, strength: number): void {
  if (strength <= 0) return;
  const target = [244, 240, 230];
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const lightness = (d[i] + d[i + 1] + d[i + 2]) / 765;
    const k = strength * lightness * lightness;
    d[i] = d[i] + (target[0] - d[i]) * k;
    d[i + 1] = d[i + 1] + (target[1] - d[i + 1]) * k;
    d[i + 2] = d[i + 2] + (target[2] - d[i + 2]) * k;
  }
}

/** Per pixel sensor noise. Monochrome noise keeps grayscale output grey. */
export function addNoise(px: Pixels, amount: number, rng: Rng): void {
  if (amount <= 0) return;
  const d = px.data;
  const sd = amount * 14;
  for (let i = 0; i < d.length; i += 4) {
    const n = gaussian(rng) * sd;
    d[i] = clamp255(d[i] + n);
    d[i + 1] = clamp255(d[i + 1] + n);
    d[i + 2] = clamp255(d[i + 2] + n);
  }
}

/** Faint horizontal bands, typical of laser printer drums. */
export function addBanding(px: Pixels, amount: number, rng: Rng): void {
  if (amount <= 0) return;
  const { data: d, width, height } = px;
  const period = range(rng, 40, 120);
  const phase = range(rng, 0, Math.PI * 2);
  for (let y = 0; y < height; y++) {
    const off = Math.sin((y / period) * Math.PI * 2 + phase) * amount * 6;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      d[i] = clamp255(d[i] + off);
      d[i + 1] = clamp255(d[i + 1] + off);
      d[i + 2] = clamp255(d[i + 2] + off);
    }
  }
}

/** Dust specks on the glass and small toner dots. */
export function addSpeckles(px: Pixels, density: number, rng: Rng): void {
  if (density <= 0) return;
  const { data: d, width, height } = px;
  const count = Math.round(((width * height) / 40000) * density * 6);
  for (let n = 0; n < count; n++) {
    const cx = Math.floor(rng() * width);
    const cy = Math.floor(rng() * height);
    const r = rng() < 0.85 ? 0.6 : range(rng, 1, 2.2);
    const shade = range(rng, 40, 150);
    const ri = Math.ceil(r);
    for (let y = cy - ri; y <= cy + ri; y++) {
      for (let x = cx - ri; x <= cx + ri; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        if ((x - cx) ** 2 + (y - cy) ** 2 > r * r + 0.25) continue;
        const i = (y * width + x) * 4;
        d[i] = Math.min(d[i], shade);
        d[i + 1] = Math.min(d[i + 1], shade);
        d[i + 2] = Math.min(d[i + 2], shade);
      }
    }
  }
}

/** Darkens edges, stronger on one random side, like a lid that did not close fully. */
export function addEdgeShadow(px: Pixels, amount: number, rng: Rng): void {
  if (amount <= 0) return;
  const { data: d, width, height } = px;
  const band = Math.max(4, Math.round(Math.min(width, height) * 0.035));
  const sides = [range(rng, 0.3, 1), range(rng, 0.3, 1), range(rng, 0.3, 1), range(rng, 0.3, 1)];
  sides[Math.floor(rng() * 4)] = 1.6;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dl = x, dr = width - 1 - x, dt = y, db = height - 1 - y;
      let shade = 0;
      if (dl < band) shade = Math.max(shade, sides[0] * (1 - dl / band) ** 2);
      if (dr < band) shade = Math.max(shade, sides[1] * (1 - dr / band) ** 2);
      if (dt < band) shade = Math.max(shade, sides[2] * (1 - dt / band) ** 2);
      if (db < band) shade = Math.max(shade, sides[3] * (1 - db / band) ** 2);
      if (shade === 0) continue;
      const f = 1 - Math.min(0.8, shade * amount * 0.45);
      const i = (y * width + x) * 4;
      d[i] *= f;
      d[i + 1] *= f;
      d[i + 2] *= f;
    }
  }
}

/** Light 3x3 blur blended with the original by `amount`. */
export function softBlur(px: Pixels, amount: number): void {
  if (amount <= 0) return;
  const { data: d, width, height } = px;
  const src = new Uint8ClampedArray(d);
  const k = [1, 2, 1, 2, 4, 2, 1, 2, 1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0, wsum = 0, ki = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          for (let dx = -1; dx <= 1; dx++, ki++) {
            const xx = x + dx;
            if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
            sum += src[(yy * width + xx) * 4 + c] * k[ki];
            wsum += k[ki];
          }
        }
        const i = (y * width + x) * 4 + c;
        d[i] = src[i] + (sum / wsum - src[i]) * amount;
      }
    }
  }
}

/** Uneven toner: random faint patches where dark ink is slightly lighter. */
export function addTonerVariation(px: Pixels, amount: number, rng: Rng): void {
  if (amount <= 0) return;
  const { data: d, width, height } = px;
  const cells = 6;
  const grid: number[] = [];
  for (let i = 0; i < (cells + 1) * (cells + 1); i++) grid.push(rng());
  for (let y = 0; y < height; y++) {
    const gy = (y / height) * cells;
    const y0 = Math.floor(gy), fy = gy - y0;
    for (let x = 0; x < width; x++) {
      const gx = (x / width) * cells;
      const x0 = Math.floor(gx), fx = gx - x0;
      const a = grid[y0 * (cells + 1) + x0], b = grid[y0 * (cells + 1) + x0 + 1];
      const c = grid[(y0 + 1) * (cells + 1) + x0], e = grid[(y0 + 1) * (cells + 1) + x0 + 1];
      const v = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
      const i = (y * width + x) * 4;
      const darkness = 1 - (d[i] + d[i + 1] + d[i + 2]) / 765;
      const lift = v * amount * 40 * darkness;
      d[i] = clamp255(d[i] + lift);
      d[i + 1] = clamp255(d[i + 1] + lift);
      d[i + 2] = clamp255(d[i + 2] + lift);
    }
  }
}

/** Effects of the "print" step (applied before signing, as on real paper). */
export function applyPrintEffects(px: Pixels, s: ScanSettings, pageIndex: number): void {
  const rng = createRng(s.seed * 7919 + pageIndex * 104729 + 1);
  addTonerVariation(px, Math.min(1, s.banding + 0.15), rng);
  addBanding(px, s.banding, rng);
}

/** Effects of the "scan" step (applied after rotation, to the whole page incl. signature). */
export function applyScanEffects(px: Pixels, s: ScanSettings, pageIndex: number): void {
  const rng = createRng(s.seed * 31337 + pageIndex * 65537 + 2);
  softBlur(px, s.blur);
  applyPaperTone(px, s.colorMode === 'bw' ? 0 : s.paperTone);
  addEdgeShadow(px, s.edgeShadow, rng);
  addSpeckles(px, s.speckles, rng);
  adjustLevels(px, s.brightness, s.contrast);
  if (s.colorMode === 'grayscale') toGrayscale(px);
  addNoise(px, s.colorMode === 'bw' ? 0 : s.noise, rng);
  if (s.colorMode === 'bw') toBlackWhite(px);
}

/** Random skew angle in degrees for a page, repeatable per seed. */
export function pageSkew(s: ScanSettings, pageIndex: number): number {
  const rng = createRng(s.seed * 1000003 + pageIndex * 9973 + 3);
  return range(rng, -s.skew, s.skew);
}

/** Small random offset in pixels, as paper is never perfectly aligned on the glass. */
export function pageOffset(s: ScanSettings, pageIndex: number, sizePx: number): { x: number; y: number } {
  const rng = createRng(s.seed * 7 + pageIndex * 13 + 4);
  const max = sizePx * 0.006 * Math.min(1, s.skew + 0.2);
  return { x: range(rng, -max, max), y: range(rng, -max, max) };
}
