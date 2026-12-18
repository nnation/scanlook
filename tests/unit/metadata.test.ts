import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';
import {
  SCANNER_PROFILES, applyMetadata, defaultMetadata, expandTokens, parseLocalDateTime, sanitizeFileName, toLocalDateTimeValue,
} from '../../src/metadata';
import { createRng } from '../../src/rng';

const date = new Date(2026, 11, 18, 9, 5, 7);

describe('tokens and file names', () => {
  it('expands all date tokens with zero padding', () => {
    expect(expandTokens('SCAN_{YYYY}{MM}{DD}_{hh}{mm}{ss}_{n}', date, 7)).toBe('SCAN_20261218_090507_0007');
  });
  it('sanitises unsafe characters and adds .pdf', () => {
    expect(sanitizeFileName('a/b:c*?.txt')).toBe('a_b_c__.txt.pdf');
    expect(sanitizeFileName('  ')).toBe('scan.pdf');
    expect(sanitizeFileName('Report.PDF')).toBe('Report.PDF');
  });
  it('round trips datetime-local values and rejects junk', () => {
    expect(parseLocalDateTime(toLocalDateTimeValue(date))?.getTime()).toBe(date.getTime());
    expect(parseLocalDateTime('2026-12-18T09:05')?.getMinutes()).toBe(5);
    expect(parseLocalDateTime('yesterday')).toBeNull();
  });
});

describe('applyMetadata', () => {
  it('writes scanner style info and never mentions pdf-lib', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.addPage();
    const meta = { ...defaultMetadata(date), title: 'Scan {YYYY}-{MM}-{DD}', author: 'Front desk', keywords: 'a, b' };
    applyMetadata(doc, meta, createRng(1));
    const bytes = await doc.save();
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.toLowerCase()).not.toContain('pdf-lib');

    const re = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(re.getTitle()).toBe('Scan 2026-12-18');
    expect(re.getAuthor()).toBe('Front desk');
    expect(re.getCreator()).toBe(SCANNER_PROFILES[0].creator);
    expect(re.getProducer()).toBe(SCANNER_PROFILES[0].producer);
    expect(re.getKeywords()).toBe('a b');
    expect(re.getCreationDate()?.getTime()).toBe(date.getTime());
    expect(re.getModificationDate()?.getTime()).toBe(date.getTime());
    expect(text).toMatch(/\/ID \[ <[0-9A-F]{32}> <[0-9A-F]{32}> \]/);
  });
  it('omits empty optional fields', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    doc.addPage();
    applyMetadata(doc, defaultMetadata(date), createRng(1));
    const info = doc.context.lookup(doc.context.trailerInfo.Info) as PDFDict;
    expect(info.has(PDFName.of('Title'))).toBe(false);
    expect(info.has(PDFName.of('Author'))).toBe(false);
  });
  it('every profile has creator, producer and a file name', () => {
    for (const p of SCANNER_PROFILES) {
      expect(p.creator && p.producer && p.fileName).toBeTruthy();
      expect(sanitizeFileName(expandTokens(p.fileName, date))).toMatch(/\.pdf$/);
    }
  });
});
