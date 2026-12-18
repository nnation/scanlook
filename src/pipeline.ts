/** Browser pipeline: render each page, "print" it, sign it, "scan" it, then write the PDF. */
import * as pdfjs from 'pdfjs-dist';
import workerCode from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import { assemblePdf, type ScannedPage } from './assemble';
import {
  applyPrintEffects, applyScanEffects, clampSettings, pageOffset, pageSkew, type ScanSettings,
} from './effects';
import type { ScanMetadata } from './metadata';
import { placementRect, type Placement } from './signature';

let workerReady = false;
function ensureWorker(): void {
  if (workerReady) return;
  // A blob worker keeps the app a single self-contained file that also works from file://
  const url = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
  pdfjs.GlobalWorkerOptions.workerSrc = url;
  workerReady = true;
}

export type PdfDocumentProxy = pdfjs.PDFDocumentProxy;

export async function loadPdf(bytes: Uint8Array): Promise<PdfDocumentProxy> {
  ensureWorker();
  try {
    // pdf.js transfers the buffer, so give it a copy.
    return await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  } catch (e) {
    const name = (e as { name?: string }).name;
    if (name === 'PasswordException') throw new Error('This PDF is password protected. Remove the password first.');
    if (name === 'InvalidPDFException') throw new Error('This file is not a valid PDF.');
    throw e;
  }
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas is not supported in this browser.');
  return [c, ctx];
}

/** Renders a page at the given scale onto a white canvas. */
export async function renderPage(pdf: PdfDocumentProxy, index: number, scale: number): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(index + 1);
  const vp = page.getViewport({ scale });
  const [c, ctx] = makeCanvas(Math.round(vp.width), Math.round(vp.height));
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  page.cleanup();
  return c;
}

export interface SignatureInput {
  image: CanvasImageSource & { width: number; height: number };
  placements: Placement[];
}

export interface ConvertOptions {
  scan: ScanSettings;
  meta: ScanMetadata;
  signature?: SignatureInput;
  onProgress?: (done: number, total: number) => void;
}

export function drawSignatures(ctx: CanvasRenderingContext2D, sig: SignatureInput, pageIndex: number): void {
  const aspect = sig.image.width / sig.image.height;
  for (const p of sig.placements.filter((pl) => pl.pageIndex === pageIndex)) {
    const r = placementRect(p, ctx.canvas.width, ctx.canvas.height, aspect);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.translate(r.cx, r.cy);
    ctx.rotate((p.rotation * Math.PI) / 180);
    ctx.drawImage(sig.image, -r.w / 2, -r.h / 2, r.w, r.h);
    ctx.restore();
  }
}

function canvasToJpeg(c: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    c.toBlob(
      (b) => (b ? b.arrayBuffer().then((ab) => resolve(new Uint8Array(ab)), reject) : reject(new Error('JPEG encoding failed.'))),
      'image/jpeg',
      quality,
    );
  });
}

/** Produces one scanned-looking page canvas. Exported for the live preview. */
export async function scanPage(
  pdf: PdfDocumentProxy, index: number, scan: ScanSettings, signature?: SignatureInput,
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }> {
  const s = clampSettings(scan);
  const page = await pdf.getPage(index + 1);
  const base = page.getViewport({ scale: 1 });
  const printed = await renderPage(pdf, index, s.dpi / 72);
  const pctx = printed.getContext('2d', { willReadFrequently: true })!;

  // 1. Print: toner variation and banding on the clean page.
  const pImg = pctx.getImageData(0, 0, printed.width, printed.height);
  applyPrintEffects(pImg, s, index);
  pctx.putImageData(pImg, 0, 0);

  // 2. Sign: ink goes on the paper before it is scanned.
  if (signature) drawSignatures(pctx, signature, index);

  // 3. Scan: place the sheet slightly crooked on the glass, then sensor effects.
  const [out, octx] = makeCanvas(printed.width, printed.height);
  octx.fillStyle = 'rgb(236,236,232)';
  octx.fillRect(0, 0, out.width, out.height);
  const off = pageOffset(s, index, Math.max(out.width, out.height));
  octx.translate(out.width / 2 + off.x, out.height / 2 + off.y);
  octx.rotate((pageSkew(s, index) * Math.PI) / 180);
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(printed, -printed.width / 2, -printed.height / 2);
  octx.setTransform(1, 0, 0, 1, 0, 0);
  const sImg = octx.getImageData(0, 0, out.width, out.height);
  applyScanEffects(sImg, s, index);
  octx.putImageData(sImg, 0, 0);
  page.cleanup();
  return { canvas: out, widthPt: base.width, heightPt: base.height };
}

export async function convertPdf(bytes: Uint8Array, opts: ConvertOptions): Promise<Uint8Array> {
  const pdf = await loadPdf(bytes);
  const s = clampSettings(opts.scan);
  try {
    const pages: ScannedPage[] = [];
    for (let i = 0; i < pdf.numPages; i++) {
      const { canvas, widthPt, heightPt } = await scanPage(pdf, i, s, opts.signature);
      pages.push({ jpeg: await canvasToJpeg(canvas, s.jpegQuality), widthPt, heightPt });
      canvas.width = canvas.height = 0; // release memory early
      opts.onProgress?.(i + 1, pdf.numPages);
    }
    return await assemblePdf(pages, opts.meta, s.seed);
  } finally {
    await pdf.destroy();
  }
}
