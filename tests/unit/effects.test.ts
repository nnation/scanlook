import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCAN_SETTINGS, addEdgeShadow, addNoise, addSpeckles, adjustLevels, applyPaperTone, applyScanEffects,
  clampSettings, pageSkew, softBlur, toBlackWhite, toGrayscale, type Pixels,
} from '../../src/effects';
import { createRng } from '../../src/rng';

function solid(w: number, h: number, rgb: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255; }
  return { data, width: w, height: h };
}
const mean = (p: Pixels) => { let s = 0; for (let i = 0; i < p.data.length; i += 4) s += p.data[i]; return s / (p.data.length / 4); };
const isGray = (p: Pixels) => { for (let i = 0; i < p.data.length; i += 4) if (p.data[i] !== p.data[i + 1] || p.data[i] !== p.data[i + 2]) return false; return true; };

describe('rng', () => {
  it('is deterministic per seed and in [0,1)', () => {
    const a = createRng(42), b = createRng(42), c = createRng(43);
    const xs = Array.from({ length: 100 }, a);
    expect(xs).toEqual(Array.from({ length: 100 }, b));
    expect(xs).not.toEqual(Array.from({ length: 100 }, c));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});

describe('colour operations', () => {
  it('grayscale uses luminance weights', () => {
    const p = solid(2, 2, [255, 0, 0]);
    toGrayscale(p);
    expect(p.data[0]).toBe(76);
    expect(isGray(p)).toBe(true);
  });
  it('black and white output only contains 0 and 255', () => {
    const p = solid(4, 1, [100, 100, 100]);
    p.data.set([220, 220, 220, 255], 4);
    toBlackWhite(p);
    expect(new Set([...p.data].filter((_, i) => i % 4 !== 3))).toEqual(new Set([0, 255]));
  });
  it('contrast pushes values away from mid grey and clamps', () => {
    const p = solid(1, 1, [200, 50, 128]);
    adjustLevels(p, 0, 2);
    expect([p.data[0], p.data[1], p.data[2]]).toEqual([255, 0, 128]);
  });
  it('paper tone tints white but leaves black ink nearly untouched', () => {
    const white = solid(1, 1, [255, 255, 255]);
    const black = solid(1, 1, [0, 0, 0]);
    applyPaperTone(white, 1);
    applyPaperTone(black, 1);
    expect(white.data[2]).toBeLessThan(240);
    expect(black.data[0]).toBe(0);
  });
});

describe('scan artefacts', () => {
  it('noise changes pixels, keeps grey images grey, and is repeatable', () => {
    const a = solid(50, 50, [128, 128, 128]);
    const b = solid(50, 50, [128, 128, 128]);
    addNoise(a, 0.5, createRng(1));
    addNoise(b, 0.5, createRng(1));
    expect(a.data).toEqual(b.data);
    expect(isGray(a)).toBe(true);
    expect(Math.abs(mean(a) - 128)).toBeLessThan(2);
    expect(new Set(a.data).size).toBeGreaterThan(10);
  });
  it('zero amounts are no-ops', () => {
    const p = solid(10, 10, [200, 200, 200]);
    const before = new Uint8ClampedArray(p.data);
    const rng = createRng(1);
    addNoise(p, 0, rng); addSpeckles(p, 0, rng); addEdgeShadow(p, 0, rng); softBlur(p, 0); applyPaperTone(p, 0);
    expect(p.data).toEqual(before);
  });
  it('speckles only darken', () => {
    const p = solid(400, 400, [255, 255, 255]);
    addSpeckles(p, 1, createRng(3));
    expect(mean(p)).toBeLessThan(255);
    expect(p.data.reduce((m, v) => Math.max(m, v), 0)).toBe(255);
  });
  it('edge shadow darkens borders more than the centre', () => {
    const p = solid(200, 200, [240, 240, 240]);
    addEdgeShadow(p, 1, createRng(5));
    const at = (x: number, y: number) => p.data[(y * 200 + x) * 4];
    expect(at(100, 100)).toBe(240);
    expect(Math.min(at(0, 100), at(199, 100), at(100, 0), at(100, 199))).toBeLessThan(240);
  });
  it('blur smooths a hard edge', () => {
    const p = solid(4, 1, [0, 0, 0]);
    p.data.set([255, 255, 255, 255, 255, 255, 255, 255], 8);
    softBlur(p, 1);
    expect(p.data[4]).toBeGreaterThan(0);
    expect(p.data[8]).toBeLessThan(255);
  });
  it('full scan pass in grayscale mode yields a grey image', () => {
    const p = solid(120, 160, [250, 250, 250]);
    applyScanEffects(p, { ...DEFAULT_SCAN_SETTINGS, colorMode: 'grayscale' }, 0);
    expect(isGray(p)).toBe(true);
  });
});

describe('settings', () => {
  it('clamps out of range and invalid values', () => {
    const s = clampSettings({ ...DEFAULT_SCAN_SETTINGS, dpi: 5000, noise: -3, skew: Number.NaN, colorMode: 'neon' as never });
    expect(s.dpi).toBe(600);
    expect(s.noise).toBe(0);
    expect(s.skew).toBe(0);
    expect(s.colorMode).toBe('grayscale');
  });
  it('page skew stays within the configured maximum and differs per page', () => {
    const s = { ...DEFAULT_SCAN_SETTINGS, skew: 1.5 };
    const angles = Array.from({ length: 20 }, (_, i) => pageSkew(s, i));
    expect(angles.every((a) => Math.abs(a) <= 1.5)).toBe(true);
    expect(new Set(angles).size).toBe(20);
    expect(pageSkew({ ...s, skew: 0 }, 3)).toBe(0);
  });
});
