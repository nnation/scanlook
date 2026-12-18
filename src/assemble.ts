/** Builds the output PDF from scanned page images. Runs in browsers and Node. */
import { PDFDocument } from 'pdf-lib';
import { applyMetadata, type ScanMetadata } from './metadata';
import { createRng } from './rng';

export interface ScannedPage {
  jpeg: Uint8Array;
  /** Page size in PDF points (1/72 inch). */
  widthPt: number;
  heightPt: number;
}

export async function assemblePdf(pages: ScannedPage[], meta: ScanMetadata, seed: number): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error('No pages to write.');
  const doc = await PDFDocument.create({ updateMetadata: false });
  for (const p of pages) {
    const img = await doc.embedJpg(p.jpeg);
    const page = doc.addPage([p.widthPt, p.heightPt]);
    page.drawImage(img, { x: 0, y: 0, width: p.widthPt, height: p.heightPt });
  }
  applyMetadata(doc, meta, createRng(seed ^ 0x5bd1e995));
  // Classic cross-reference table, as most scanner firmware writes.
  const bytes = await doc.save({ useObjectStreams: false });
  return asPdf14(bytes);
}

/**
 * Scanner firmware typically writes PDF 1.4 files. Nothing in this document needs a
 * newer version (JPEG images, info dictionary, classic xref), so relabel the header.
 */
export function asPdf14(bytes: Uint8Array): Uint8Array {
  const header = new TextDecoder('latin1').decode(bytes.subarray(0, 8));
  if (/^%PDF-1\.\d$/.test(header)) bytes.set([0x31, 0x2e, 0x34], 5);
  return bytes;
}
