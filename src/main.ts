import './style.css';
import { clampSettings, type ColorMode, type ScanSettings } from './effects';
import {
  SCANNER_PROFILES, expandTokens, parseLocalDateTime, sanitizeFileName, toLocalDateTimeValue, type ScanMetadata,
} from './metadata';
import { convertPdf, loadPdf, renderPage, scanPage, type PdfDocumentProxy, type SignatureInput } from './pipeline';
import { randomSeed } from './rng';
import { parseConfig, shouldAskForSupport } from './config';
import { showSupport, showWelcome } from './dialogs';
import {
  applyPreset, clearDefaults, factoryDefaults, loadDefaults, saveDefaults, type MetaDefaults, type PresetId,
} from './settings';
import { INK_COLORS, extractInk, normalizePlacement, type InkColor, type Placement } from './signature';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const store = (() => { try { return window.localStorage; } catch { return null; } })();
const { config: appConfig, warnings: configWarnings } = parseConfig(JSON.parse(__APP_CONFIG__));
configWarnings.forEach((w) => console.warn(`[ScanLook config] ${w}`));

function bumpConversionCount(): number {
  try {
    const n = (parseInt(sessionStorage.getItem('scanlook.conversions') ?? '0', 10) || 0) + 1;
    sessionStorage.setItem('scanlook.conversions', String(n));
    return n;
  } catch {
    return 1;
  }
}

// ---------- state ----------
const saved = loadDefaults(store);
const state = {
  fileBytes: null as Uint8Array | null,
  fileName: '',
  pdf: null as PdfDocumentProxy | null,
  pageIndex: 0,
  view: 'original' as 'original' | 'scanned',
  scan: { ...saved.scan, seed: randomSeed() } as ScanSettings,
  sigSource: null as HTMLCanvasElement | null,
  sigImage: null as HTMLCanvasElement | null,
  sigUrl: '',
  placements: [] as Placement[],
  selected: -1,
  busy: false,
};

// ---------- scan settings UI ----------
const SLIDERS: { key: keyof ScanSettings; label: string; min: number; max: number; step: number }[] = [
  { key: 'skew', label: 'Page tilt (max degrees)', min: 0, max: 4, step: 0.05 },
  { key: 'noise', label: 'Sensor noise', min: 0, max: 1, step: 0.01 },
  { key: 'speckles', label: 'Dust and specks', min: 0, max: 1, step: 0.01 },
  { key: 'edgeShadow', label: 'Edge shadow', min: 0, max: 1, step: 0.01 },
  { key: 'paperTone', label: 'Paper tone', min: 0, max: 1, step: 0.01 },
  { key: 'banding', label: 'Printer banding', min: 0, max: 1, step: 0.01 },
  { key: 'blur', label: 'Softness', min: 0, max: 1, step: 0.01 },
  { key: 'contrast', label: 'Contrast', min: 0.5, max: 2, step: 0.01 },
  { key: 'brightness', label: 'Brightness', min: -0.5, max: 0.5, step: 0.01 },
  { key: 'jpegQuality', label: 'JPEG quality', min: 0.3, max: 1, step: 0.01 },
];

function buildSliders(): void {
  const host = $('sliders');
  host.innerHTML = '';
  for (const s of SLIDERS) {
    const label = document.createElement('label');
    label.className = 'slider';
    const name = document.createElement('span');
    name.textContent = s.label;
    const val = document.createElement('output');
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: String(s.min), max: String(s.max), step: String(s.step), id: `s-${s.key}` });
    input.dataset.testid = `slider-${s.key}`;
    input.addEventListener('input', () => {
      (state.scan[s.key] as number) = parseFloat(input.value);
      val.textContent = Number(input.value).toFixed(2);
      schedulePreview();
    });
    label.append(name, val, input);
    host.append(label);
  }
}

function syncScanUI(): void {
  for (const s of SLIDERS) {
    const input = $<HTMLInputElement>(`s-${s.key}`);
    input.value = String(state.scan[s.key]);
    (input.previousElementSibling as HTMLOutputElement).textContent = Number(state.scan[s.key]).toFixed(2);
  }
  $<HTMLSelectElement>('colorMode').value = state.scan.colorMode;
  $<HTMLSelectElement>('dpi').value = String(state.scan.dpi);
  $<HTMLInputElement>('seed').value = String(state.scan.seed);
}

// ---------- metadata UI ----------
const META_FIELDS: [keyof MetaDefaults, string][] = [
  ['creator', 'm-creator'], ['producer', 'm-producer'], ['title', 'm-title'], ['author', 'm-author'],
  ['subject', 'm-subject'], ['keywords', 'm-keywords'], ['fileName', 'm-file'],
];

function fillMeta(m: MetaDefaults): void {
  for (const [k, id] of META_FIELDS) $<HTMLInputElement>(id).value = String(m[k]);
  $<HTMLSelectElement>('profile').value = SCANNER_PROFILES.some((p) => p.id === m.profileId) ? m.profileId : 'custom';
}

function readMetaDefaults(): MetaDefaults {
  const m = { profileId: $<HTMLSelectElement>('profile').value } as MetaDefaults;
  for (const [k, id] of META_FIELDS) (m[k] as string) = $<HTMLInputElement>(id).value;
  return m;
}

function readMeta(): ScanMetadata {
  const d = readMetaDefaults();
  const date = parseLocalDateTime($<HTMLInputElement>('m-date').value) ?? new Date();
  return {
    title: d.title, author: d.author, subject: d.subject, keywords: d.keywords,
    creator: d.creator, producer: d.producer, fileName: d.fileName, scanDate: date,
  };
}

function setNow(): void {
  $<HTMLInputElement>('m-date').value = toLocalDateTimeValue(new Date());
}

function buildProfiles(): void {
  const sel = $<HTMLSelectElement>('profile');
  for (const p of SCANNER_PROFILES) sel.add(new Option(p.label, p.id));
  sel.add(new Option('Custom', 'custom'));
  sel.addEventListener('change', () => {
    const p = SCANNER_PROFILES.find((x) => x.id === sel.value);
    if (!p) return;
    $<HTMLInputElement>('m-creator').value = p.creator;
    $<HTMLInputElement>('m-producer').value = p.producer;
    $<HTMLInputElement>('m-title').value = p.title;
    $<HTMLInputElement>('m-file').value = p.fileName;
  });
  for (const id of ['m-creator', 'm-producer']) {
    $(id).addEventListener('input', () => { $<HTMLSelectElement>('profile').value = 'custom'; });
  }
}

// ---------- status ----------
function setStatus(msg: string, kind: 'info' | 'error' | 'ok' = 'info'): void {
  const el = $('status');
  el.textContent = msg;
  el.className = `muted status-${kind}`;
}

// ---------- file loading ----------
async function openFile(file: File): Promise<void> {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    setStatus('Please choose a PDF file.', 'error');
    return;
  }
  try {
    setStatus('Opening PDF…');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await loadPdf(bytes);
    await state.pdf?.loadingTask.destroy();
    Object.assign(state, { fileBytes: bytes, fileName: file.name, pdf, pageIndex: 0, placements: [], selected: -1 });
    $('file-info').textContent = `${file.name} · ${pdf.numPages} page${pdf.numPages === 1 ? '' : 's'} · ${(file.size / 1024).toFixed(0)} KB`;
    $('drop-text').textContent = 'Choose a different PDF';
    $<HTMLButtonElement>('convert').disabled = false;
    $('download').classList.add('hidden');
    setStatus('Ready. Add a signature if you need one, then create the scanned PDF.');
    renderPlacements();
    await showPage();
  } catch (e) {
    setStatus((e as Error).message || 'Could not open this PDF.', 'error');
  }
}

// ---------- preview ----------
let previewToken = 0;
async function showPage(): Promise<void> {
  const pdf = state.pdf;
  const canvas = $<HTMLCanvasElement>('page-canvas');
  $('empty').classList.toggle('hidden', !!pdf);
  $('page-wrap').classList.toggle('hidden', !pdf);
  if (!pdf) return;
  $('page-label').textContent = `Page ${state.pageIndex + 1} of ${pdf.numPages}`;
  const token = ++previewToken;
  let src: HTMLCanvasElement;
  if (state.view === 'original') {
    const page = await pdf.getPage(state.pageIndex + 1);
    const w = page.getViewport({ scale: 1 }).width;
    src = await renderPage(pdf, state.pageIndex, Math.min(3, 1100 / w));
  } else {
    $('page-wrap').classList.add('loading');
    src = (await scanPage(pdf, state.pageIndex, { ...state.scan, dpi: Math.min(state.scan.dpi, 130) }, signatureInput())).canvas;
    $('page-wrap').classList.remove('loading');
  }
  if (token !== previewToken) return;
  canvas.width = src.width;
  canvas.height = src.height;
  canvas.getContext('2d')!.drawImage(src, 0, 0);
  renderOverlays();
}

let previewTimer = 0;
function schedulePreview(): void {
  if (state.view !== 'scanned') return;
  clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => void showPage(), 250);
}

// ---------- signature ----------
function processSignature(): void {
  if (!state.sigSource) return;
  const src = state.sigSource;
  const work = document.createElement('canvas');
  work.width = src.width;
  work.height = src.height;
  const ctx = work.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, work.width, work.height);
  const ink = INK_COLORS[$<HTMLSelectElement>('ink').value as InkColor] ?? INK_COLORS.blue;
  const box = extractInk(img, ink);
  if (!box) {
    setStatus('No signature strokes found in that image.', 'error');
    return;
  }
  ctx.putImageData(img, 0, 0);
  const pad = Math.round(Math.max(box.width, box.height) * 0.04);
  const out = document.createElement('canvas');
  out.width = box.width + pad * 2;
  out.height = box.height + pad * 2;
  out.getContext('2d')!.drawImage(work, box.x - pad, box.y - pad, out.width, out.height, 0, 0, out.width, out.height);
  state.sigImage = out;
  state.sigUrl = out.toDataURL('image/png');
  const thumb = $('sig-thumb');
  thumb.innerHTML = '';
  const im = new Image();
  im.src = state.sigUrl;
  im.alt = 'Your signature';
  thumb.append(im);
  if (state.pdf && state.placements.length === 0) setStatus('Signature ready. Click on the page to place it.', 'ok');
  renderOverlays();
  schedulePreview();
}

function signatureInput(): SignatureInput | undefined {
  if (!state.sigImage || state.placements.length === 0) return undefined;
  return { image: state.sigImage, placements: state.placements };
}

function setupPad(): void {
  const pad = $<HTMLCanvasElement>('pad');
  const ctx = pad.getContext('2d')!;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = '#111';
  let drawing = false;
  let last = { x: 0, y: 0, t: 0, w: 4 };
  let hasInk = false;
  const pos = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * pad.width, y: ((e.clientY - r.top) / r.height) * pad.height, t: performance.now() };
  };
  pad.addEventListener('pointerdown', (e) => {
    drawing = true;
    pad.setPointerCapture(e.pointerId);
    const p = pos(e);
    last = { ...p, w: 5 };
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
    ctx.fillStyle = '#111';
    ctx.fill();
    hasInk = true;
  });
  pad.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const p = pos(e);
    const dist = Math.hypot(p.x - last.x, p.y - last.y);
    const speed = dist / Math.max(1, p.t - last.t);
    const target = Math.max(2.2, Math.min(7, 7.5 - speed * 2.2));
    const w = last.w + (target - last.w) * 0.35; // pen pressure feel
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last = { ...p, w };
  });
  const end = () => { drawing = false; };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);
  $('pad-clear').addEventListener('click', () => { ctx.clearRect(0, 0, pad.width, pad.height); hasInk = false; });
  $('pad-use').addEventListener('click', () => {
    if (!hasInk) { setStatus('Draw your signature in the box first.', 'error'); return; }
    const copy = document.createElement('canvas');
    copy.width = pad.width;
    copy.height = pad.height;
    copy.getContext('2d')!.drawImage(pad, 0, 0);
    state.sigSource = copy;
    processSignature();
  });
}

async function loadSignatureFile(file: File): Promise<void> {
  try {
    const bmp = await createImageBitmap(file);
    const max = 1600;
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    state.sigSource = c;
    processSignature();
  } catch {
    setStatus('Could not read that image.', 'error');
  }
}

// ---------- placements ----------
function renderOverlays(): void {
  const wrap = $('page-wrap');
  wrap.querySelectorAll('.sig-overlay').forEach((n) => n.remove());
  if (state.view !== 'original' || !state.sigImage) return;
  const canvas = $<HTMLCanvasElement>('page-canvas');
  const aspect = state.sigImage.width / state.sigImage.height;
  const pageAspect = canvas.width / canvas.height;
  state.placements.forEach((p, i) => {
    if (p.pageIndex !== state.pageIndex) return;
    const el = document.createElement('div');
    el.className = `sig-overlay${i === state.selected ? ' selected' : ''}`;
    el.dataset.testid = 'sig-overlay';
    const hPct = (p.width / aspect) * pageAspect * 100;
    Object.assign(el.style, {
      left: `${(p.x - p.width / 2) * 100}%`, top: `${p.y * 100 - hPct / 2}%`,
      width: `${p.width * 100}%`, height: `${hPct}%`, transform: `rotate(${p.rotation}deg)`,
      backgroundImage: `url(${state.sigUrl})`,
    });
    el.addEventListener('pointerdown', (e) => startDrag(e, i));
    wrap.append(el);
  });
}

function startDrag(e: PointerEvent, i: number): void {
  e.stopPropagation();
  e.preventDefault();
  state.selected = i;
  renderPlacements();
  const wrap = $('page-wrap');
  const r = wrap.getBoundingClientRect();
  const p0 = { ...state.placements[i] };
  const sx = e.clientX, sy = e.clientY;
  const move = (ev: PointerEvent) => {
    state.placements[i] = normalizePlacement(
      { ...p0, x: p0.x + (ev.clientX - sx) / r.width, y: p0.y + (ev.clientY - sy) / r.height }, state.pdf?.numPages ?? 1,
    );
    renderOverlays();
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    renderPlacements();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function renderPlacements(): void {
  const ul = $('placements');
  ul.innerHTML = '';
  state.placements.forEach((p, i) => {
    const li = document.createElement('li');
    li.className = i === state.selected ? 'selected' : '';
    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'link';
    label.textContent = `Page ${p.pageIndex + 1}`;
    label.addEventListener('click', () => { state.selected = i; state.pageIndex = p.pageIndex; renderPlacements(); void showPage(); });
    const size = document.createElement('input');
    Object.assign(size, { type: 'range', min: '0.05', max: '0.6', step: '0.01', value: String(p.width), title: 'Size' });
    size.addEventListener('input', () => { state.placements[i].width = parseFloat(size.value); renderOverlays(); });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'ghost small';
    del.textContent = 'Remove';
    del.addEventListener('click', () => { state.placements.splice(i, 1); state.selected = -1; renderPlacements(); renderOverlays(); });
    li.append(label, size, del);
    ul.append(li);
  });
  renderOverlays();
}

function setupPlacementClicks(): void {
  $('page-wrap').addEventListener('click', (e) => {
    if (state.view !== 'original' || !state.pdf) return;
    if ((e.target as HTMLElement).classList.contains('sig-overlay')) return;
    if (!state.sigImage) { setStatus('Create or upload a signature first (step 2).', 'error'); return; }
    const r = $('page-wrap').getBoundingClientRect();
    const p = normalizePlacement({
      pageIndex: state.pageIndex,
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
      width: 0.24,
      rotation: (Math.random() - 0.5) * 6,
    }, state.pdf.numPages);
    state.placements.push(p);
    state.selected = state.placements.length - 1;
    renderPlacements();
    setStatus(`Signature placed on page ${p.pageIndex + 1}.`, 'ok');
  });
}

// ---------- convert ----------
async function convert(): Promise<void> {
  if (!state.fileBytes || state.busy) return;
  state.busy = true;
  const btn = $<HTMLButtonElement>('convert');
  const prog = $<HTMLProgressElement>('progress');
  btn.disabled = true;
  prog.classList.remove('hidden');
  prog.value = 0;
  try {
    const meta = readMeta();
    const out = await convertPdf(state.fileBytes, {
      scan: clampSettings(state.scan),
      meta,
      signature: signatureInput(),
      onProgress: (d, t) => { prog.value = d / t; setStatus(`Scanning page ${d} of ${t}…`); },
    });
    const name = sanitizeFileName(expandTokens(meta.fileName, meta.scanDate));
    const a = $<HTMLAnchorElement>('download');
    if (a.href) URL.revokeObjectURL(a.href);
    a.href = URL.createObjectURL(new Blob([out as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }));
    a.download = name;
    a.textContent = `Download again (${name})`;
    a.classList.remove('hidden');
    a.click();
    setStatus(`Done. ${name} · ${(out.length / 1024).toFixed(0)} KB`, 'ok');
    if (shouldAskForSupport(appConfig, bumpConversionCount())) window.setTimeout(() => showSupport(appConfig), 600);
  } catch (e) {
    console.error(e);
    setStatus(`Conversion failed: ${(e as Error).message}`, 'error');
  } finally {
    state.busy = false;
    btn.disabled = false;
    prog.classList.add('hidden');
  }
}

// ---------- wiring ----------
function init(): void {
  buildSliders();
  buildProfiles();
  syncScanUI();
  fillMeta(saved.meta);
  setNow();
  setupPad();
  setupPlacementClicks();

  const fileInput = $<HTMLInputElement>('file');
  fileInput.addEventListener('change', () => { const f = fileInput.files?.[0]; if (f) void openFile(f); });
  const drop = $('drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const f = e.dataTransfer?.files?.[0];
    if (f) void openFile(f);
  });

  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === t));
    $('tab-draw').classList.toggle('hidden', t.dataset.tab !== 'draw');
    $('tab-upload').classList.toggle('hidden', t.dataset.tab !== 'upload');
  }));
  const sigFile = $<HTMLInputElement>('sig-file');
  sigFile.addEventListener('change', () => { const f = sigFile.files?.[0]; if (f) void loadSignatureFile(f); });
  $('ink').addEventListener('change', processSignature);

  $('preset').addEventListener('change', () => {
    state.scan = applyPreset(state.scan, $<HTMLSelectElement>('preset').value as PresetId);
    syncScanUI();
    schedulePreview();
  });
  $('colorMode').addEventListener('change', () => { state.scan.colorMode = $<HTMLSelectElement>('colorMode').value as ColorMode; schedulePreview(); });
  $('dpi').addEventListener('change', () => { state.scan.dpi = parseInt($<HTMLSelectElement>('dpi').value, 10); });
  $('seed').addEventListener('change', () => { state.scan.seed = parseInt($<HTMLInputElement>('seed').value, 10) || 0; schedulePreview(); });
  $('reseed').addEventListener('click', () => { state.scan.seed = randomSeed(); syncScanUI(); schedulePreview(); });

  $('m-now').addEventListener('click', setNow);
  $('save-defaults').addEventListener('click', () => {
    if (!store) { setStatus('Your browser blocks saving settings.', 'error'); return; }
    saveDefaults(store, { version: 1, scan: clampSettings(state.scan), meta: readMetaDefaults() });
    setStatus('Saved. These settings will load automatically next time.', 'ok');
  });
  $('reset-defaults').addEventListener('click', () => {
    if (store) clearDefaults(store);
    const f = factoryDefaults();
    state.scan = { ...f.scan, seed: state.scan.seed };
    syncScanUI();
    fillMeta(f.meta);
    setStatus('Defaults reset.', 'ok');
    schedulePreview();
  });

  $('prev').addEventListener('click', () => { if (state.pdf && state.pageIndex > 0) { state.pageIndex--; void showPage(); } });
  $('next').addEventListener('click', () => { if (state.pdf && state.pageIndex < state.pdf.numPages - 1) { state.pageIndex++; void showPage(); } });
  const setView = (v: 'original' | 'scanned') => {
    state.view = v;
    $('view-original').classList.toggle('active', v === 'original');
    $('view-scanned').classList.toggle('active', v === 'scanned');
    $('page-wrap').classList.toggle('placing', v === 'original');
    void showPage();
  };
  $('view-original').addEventListener('click', () => setView('original'));
  $('view-scanned').addEventListener('click', () => setView('scanned'));
  $('page-wrap').classList.add('placing');
  $('convert').addEventListener('click', () => void convert());
  void showPage();
  showWelcome(appConfig);
}

init();
