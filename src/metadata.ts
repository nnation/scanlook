/**
 * Document information written into the output PDF so it reads like a file
 * produced by a scanner's "scan to PDF" function rather than an editing tool.
 */
import { PDFDocument, PDFHexString } from 'pdf-lib';
import type { Rng } from './rng';

export interface ScanMetadata {
  /** Supports tokens: {YYYY} {MM} {DD} {hh} {mm} {ss} {n} */
  title: string;
  author: string;
  subject: string;
  keywords: string;
  /** Application that created the document (the scanner / device name). */
  creator: string;
  /** Library that wrote the PDF (the scanner firmware's PDF engine). */
  producer: string;
  /** Local date-time of the scan. Modification date is set to the same moment. */
  scanDate: Date;
  /** Output file name; supports the same tokens. */
  fileName: string;
}

export interface ScannerProfile {
  id: string;
  label: string;
  creator: string;
  producer: string;
  title: string;
  fileName: string;
}

/** Generic, editable defaults modelled on what common scan-to-PDF devices write. */
export const SCANNER_PROFILES: ScannerProfile[] = [
  {
    id: 'office-mfp',
    label: 'Office multifunction printer',
    creator: 'Network Scanner',
    producer: 'MFP Scan to PDF 2.4',
    title: '',
    fileName: 'SCAN_{YYYY}{MM}{DD}_{hh}{mm}{ss}.pdf',
  },
  {
    id: 'home-allinone',
    label: 'Home all-in-one printer',
    creator: 'Scan Utility',
    producer: 'Scan Utility PDF Engine 3.1',
    title: 'Scan',
    fileName: 'Scan_{YYYY}-{MM}-{DD}.pdf',
  },
  {
    id: 'flatbed',
    label: 'Flatbed scanner',
    creator: 'Flatbed Scanner',
    producer: 'TWAIN PDF Writer 1.9',
    title: '',
    fileName: 'scan{n}.pdf',
  },
  {
    id: 'sheetfed',
    label: 'Document feeder scanner',
    creator: 'Document Scanner',
    producer: 'Sheetfed PDF Module 1.2',
    title: '',
    fileName: '{YYYY}{MM}{DD}{hh}{mm}{ss}.pdf',
  },
];

export function defaultMetadata(now: Date = new Date(), profile: ScannerProfile = SCANNER_PROFILES[0]): ScanMetadata {
  return {
    title: profile.title,
    author: '',
    subject: '',
    keywords: '',
    creator: profile.creator,
    producer: profile.producer,
    scanDate: now,
    fileName: profile.fileName,
  };
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Replaces date tokens using the scan date's local time. */
export function expandTokens(template: string, date: Date, counter = 1): string {
  return template
    .replace(/\{YYYY\}/g, String(date.getFullYear()))
    .replace(/\{MM\}/g, pad(date.getMonth() + 1))
    .replace(/\{DD\}/g, pad(date.getDate()))
    .replace(/\{hh\}/g, pad(date.getHours()))
    .replace(/\{mm\}/g, pad(date.getMinutes()))
    .replace(/\{ss\}/g, pad(date.getSeconds()))
    .replace(/\{n\}/g, pad(counter, 4));
}

/** Makes a string safe to use as a downloaded file name and ensures a .pdf extension. */
export function sanitizeFileName(name: string): string {
  let n = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  if (!n || n === '.pdf') n = 'scan.pdf';
  if (!/\.pdf$/i.test(n)) n += '.pdf';
  return n;
}

function randomHex(rng: Rng, bytes: number): string {
  let s = '';
  for (let i = 0; i < bytes; i++) s += Math.floor(rng() * 256).toString(16).padStart(2, '0');
  return s.toUpperCase();
}

/** Writes the info dictionary and a file ID. Call on a document created with updateMetadata: false. */
export function applyMetadata(doc: PDFDocument, meta: ScanMetadata, rng: Rng): void {
  const title = expandTokens(meta.title, meta.scanDate);
  if (title) doc.setTitle(title);
  if (meta.author) doc.setAuthor(meta.author);
  if (meta.subject) doc.setSubject(meta.subject);
  const kw = meta.keywords.split(',').map((k) => k.trim()).filter(Boolean);
  if (kw.length) doc.setKeywords(kw);
  // Always set these two so pdf-lib's own name never appears.
  doc.setCreator(meta.creator);
  doc.setProducer(meta.producer);
  doc.setCreationDate(meta.scanDate);
  doc.setModificationDate(meta.scanDate);
  const id = randomHex(rng, 16);
  doc.context.trailerInfo.ID = doc.context.obj([PDFHexString.of(id), PDFHexString.of(id)]);
}

/** Parses a value from <input type="datetime-local">, returning null when invalid. */
export function parseLocalDateTime(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], m[6] ? +m[6] : 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toLocalDateTimeValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
