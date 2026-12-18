import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFDict, PDFRawStream } from 'pdf-lib';
import { assemblePdf } from '../../src/assemble';
import { defaultMetadata } from '../../src/metadata';
import { extractInk, normalizePlacement, placementRect, INK_COLORS } from '../../src/signature';
import { DEFAULT_SCAN_SETTINGS } from '../../src/effects';
import { STORAGE_KEY, applyPreset, factoryDefaults, loadDefaults, saveDefaults, type KeyValueStore } from '../../src/settings';

// Smallest valid baseline JPEG (1x1 grey pixel).
const JPEG = Uint8Array.from(Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'));

describe('assemblePdf', () => {
  it('creates one image-only page per scan with the original page sizes', async () => {
    const bytes = await assemblePdf(
      [{ jpeg: JPEG, widthPt: 612, heightPt: 792 }, { jpeg: JPEG, widthPt: 595.28, heightPt: 841.89 }],
      defaultMetadata(new Date(2026, 0, 2)), 9,
    );
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
    expect(doc.getPage(1).getWidth()).toBeCloseTo(595.28, 2);
    for (const page of doc.getPages()) {
      const xobjects = (page.node.Resources()!.lookup(PDFName.of('XObject')) as PDFDict).entries();
      expect(xobjects).toHaveLength(1);
      const img = doc.context.lookup(xobjects[0][1]) as PDFRawStream;
      expect(img.dict.get(PDFName.of('Filter'))?.toString()).toBe('/DCTDecode');
      const fonts = page.node.Resources()!.lookup(PDFName.of('Font')) as PDFDict | undefined;
      expect(fonts?.entries().length ?? 0).toBe(0);
    }
    expect(new TextDecoder('latin1').decode(bytes)).not.toContain('/ObjStm');
    expect(new TextDecoder('latin1').decode(bytes.subarray(0, 8))).toBe('%PDF-1.4');
  });
  it('rejects an empty page list', async () => {
    await expect(assemblePdf([], defaultMetadata(), 1)).rejects.toThrow(/No pages/);
  });
});

describe('signature', () => {
  it('turns dark strokes into ink and paper into transparency, returning a tight box', () => {
    const w = 20, h = 10;
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let x = 5; x < 15; x++) data.set([10, 10, 10, 255], (4 * w + x) * 4);
    const px = { data, width: w, height: h };
    const box = extractInk(px, INK_COLORS.blue);
    expect(box).toEqual({ x: 5, y: 4, width: 10, height: 1 });
    expect(data[3]).toBe(0); // paper is transparent
    const i = (4 * w + 7) * 4;
    expect([data[i], data[i + 1], data[i + 2]]).toEqual([...INK_COLORS.blue]);
    expect(data[i + 3]).toBeGreaterThan(200);
  });
  it('returns null for a blank image', () => {
    expect(extractInk({ data: new Uint8ClampedArray(16).fill(255), width: 2, height: 2 }, INK_COLORS.black)).toBeNull();
  });
  it('normalises placements into valid ranges', () => {
    expect(normalizePlacement({ pageIndex: 9, x: -1, y: 2, width: 5, rotation: 90 }, 3))
      .toEqual({ pageIndex: 2, x: 0, y: 1, width: 0.9, rotation: 15 });
  });
  it('computes pixel rectangles from fractions and aspect ratio', () => {
    expect(placementRect({ pageIndex: 0, x: 0.5, y: 0.25, width: 0.2, rotation: 0 }, 1000, 2000, 4))
      .toEqual({ cx: 500, cy: 500, w: 200, h: 50 });
  });
});

class MemStore implements KeyValueStore {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

describe('saved defaults', () => {
  it('round trips through storage', () => {
    const s = new MemStore();
    const d = factoryDefaults();
    d.meta.creator = 'Front Office Scanner';
    d.scan.colorMode = 'color';
    saveDefaults(s, d);
    const back = loadDefaults(s);
    expect(back.meta.creator).toBe('Front Office Scanner');
    expect(back.scan.colorMode).toBe('color');
  });
  it('falls back safely on corrupt or hostile data', () => {
    const s = new MemStore();
    s.setItem(STORAGE_KEY, '{not json');
    expect(loadDefaults(s)).toEqual(factoryDefaults());
    s.setItem(STORAGE_KEY, JSON.stringify({ version: 1, scan: { dpi: 99999, noise: 'loud', bogus: 1 }, meta: { creator: 42 } }));
    const d = loadDefaults(s);
    expect(d.scan.dpi).toBe(600);
    expect(d.scan.noise).toBe(DEFAULT_SCAN_SETTINGS.noise);
    expect('bogus' in d.scan).toBe(false);
    expect(d.meta.creator).toBe(factoryDefaults().meta.creator);
    expect(loadDefaults(null)).toEqual(factoryDefaults());
  });
  it('presets change the look but keep colour mode and seed', () => {
    const base = { ...DEFAULT_SCAN_SETTINGS, colorMode: 'color' as const, seed: 77 };
    const heavy = applyPreset(base, 'heavy');
    expect(heavy.noise).toBeGreaterThan(base.noise);
    expect(heavy.colorMode).toBe('color');
    expect(heavy.seed).toBe(77);
  });
});
