import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, PDFName, PDFDict, PDFRawStream, StandardFonts, rgb } from 'pdf-lib';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Tests run against the built single file, opened from disk, to prove it works standalone.
const APP = pathToFileURL(resolve('dist-test/index.html')).href; // built with tests/fixtures/test.config.json

/** Opens the app and closes the welcome popup, which appears on every visit. */
async function openApp(page: Page) {
  await page.goto(APP);
  await expect(page.getByTestId('welcome-dialog')).toBeVisible();
  await page.getByRole('button', { name: /Got it/ }).click();
  await expect(page.getByTestId('welcome-dialog')).toHaveCount(0);
}
const dir = mkdtempSync(join(tmpdir(), 'scanlook-'));

async function makeFixture(): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sizes: [number, number][] = [[612, 792], [595.28, 841.89]]; // Letter, A4
  sizes.forEach(([w, h], i) => {
    const p = doc.addPage([w, h]);
    p.drawText(`AGREEMENT PAGE ${i + 1}`, { x: 72, y: h - 100, size: 24, font });
    for (let l = 0; l < 25; l++) p.drawText('Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do.', { x: 72, y: h - 150 - l * 18, size: 11, font });
    p.drawLine({ start: { x: 300, y: 120 }, end: { x: 540, y: 120 }, thickness: 1, color: rgb(0, 0, 0) });
    p.drawText('Signature', { x: 300, y: 105, size: 9, font });
  });
  const f = join(dir, 'contract.pdf');
  writeFileSync(f, await doc.save());
  return f;
}

async function drawSignature(page: Page) {
  const pad = page.getByTestId('signature-pad');
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 30, box.y + box.height * 0.6);
  await page.mouse.down();
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    await page.mouse.move(box.x + 30 + t * (box.width - 60), box.y + box.height * (0.55 + 0.25 * Math.sin(t * 12)));
  }
  await page.mouse.up();
  await page.getByTestId('use-drawing').click();
  await expect(page.getByTestId('signature-thumb').locator('img')).toBeVisible();
}

function imagesOf(doc: PDFDocument) {
  return doc.getPages().map((p) => {
    const x = (p.node.Resources()!.lookup(PDFName.of('XObject')) as PDFDict).entries();
    return { count: x.length, stream: doc.context.lookup(x[0][1]) as PDFRawStream };
  });
}

let fixture: string;
test.beforeAll(async () => { fixture = await makeFixture(); });

test('converts a PDF into a signed, scanned-looking, image-only PDF with scanner metadata', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(fixture);
  await expect(page.getByTestId('file-info')).toContainText('2 pages');

  await drawSignature(page);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByTestId('page-label')).toHaveText('Page 2 of 2');
  const wrap = page.getByTestId('page-wrap');
  const wb = (await wrap.boundingBox())!;
  // Click above the signature line (x≈420pt, y≈130pt from bottom on A4).
  await wrap.click({ position: { x: wb.width * (420 / 595.28), y: wb.height * (1 - 135 / 841.89) } });
  await expect(page.getByTestId('sig-overlay')).toHaveCount(1);
  await expect(page.getByTestId('placements').locator('li')).toHaveCount(1);

  await page.getByTestId('color-mode').selectOption('color');
  await page.getByTestId('meta-creator').fill('Front Desk Copier');
  await page.getByTestId('meta-producer').fill('Copier PDF 5.0');
  await page.getByTestId('meta-date').fill('2026-03-14T10:22:33');
  await page.getByTestId('meta-file').fill('SCAN_{YYYY}{MM}{DD}_{hh}{mm}{ss}');

  // Scanned preview renders without errors.
  await page.getByTestId('view-scanned').click();
  await expect(wrap).not.toHaveClass(/loading/, { timeout: 30_000 });

  const dl = page.waitForEvent('download');
  await page.getByTestId('convert').click();
  const download = await dl;
  expect(download.suggestedFilename()).toBe('SCAN_20260314_102233.pdf');
  const out = join(dir, download.suggestedFilename());
  await download.saveAs(out);
  await expect(page.getByTestId('status')).toContainText('Done');

  const bytes = readFileSync(out);
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  expect(doc.getPageCount()).toBe(2);
  expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  expect(doc.getPage(1).getWidth()).toBeCloseTo(595.28, 1);
  expect(doc.getCreator()).toBe('Front Desk Copier');
  expect(doc.getProducer()).toBe('Copier PDF 5.0');
  expect(doc.getCreationDate()).toEqual(new Date(2026, 2, 14, 10, 22, 33));
  expect(doc.getModificationDate()).toEqual(new Date(2026, 2, 14, 10, 22, 33));
  const raw = bytes.toString('latin1');
  expect(raw).not.toMatch(/pdf-lib|pdf\.js|Helvetica|Chrome|Skia/i);

  // Every page is exactly one 200 dpi JPEG; no text layer survives.
  const imgs = imagesOf(doc);
  imgs.forEach((im) => expect(im.count).toBe(1));
  expect(imgs[0].stream.dict.get(PDFName.of('Width'))?.toString()).toBe(String(Math.round(612 / 72 * 200)));
  expect(execFileSync('pdftotext', [out, '-']).toString().trim()).toBe('');
  const info = execFileSync('pdfinfo', [out]).toString();
  expect(info).toMatch(/Pages:\s+2/);
  expect(info).toMatch(/Encrypted:\s+no/);
  expect(info).toMatch(/PDF version:\s+1\.4/);

  // The blue signature ink is present on page 2 near where it was placed, and absent on page 1.
  const bluePixels = async (jpeg: Uint8Array) => page.evaluate(async (b64) => {
    const blob = await (await fetch(`data:image/jpeg;base64,${b64}`)).blob();
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, Math.floor(bmp.height * 0.7), bmp.width, Math.floor(bmp.height * 0.3)).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] - d[i] > 40 && d[i + 2] > 60) n++;
    return n;
  }, Buffer.from(jpeg).toString('base64'));
  expect(await bluePixels(imgs[1].stream.contents)).toBeGreaterThan(300);
  expect(await bluePixels(imgs[0].stream.contents)).toBeLessThan(50);

  expect(errors).toEqual([]);
});

test('saved defaults are restored after reload', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('meta-creator').fill('My Office Scanner');
  await page.getByTestId('color-mode').selectOption('bw');
  await page.getByTestId('save-defaults').click();
  await expect(page.getByTestId('status')).toContainText('Saved');
  await page.reload();
  await page.getByRole('button', { name: /Got it/ }).click();
  await expect(page.getByTestId('meta-creator')).toHaveValue('My Office Scanner');
  await expect(page.getByTestId('profile')).toHaveValue('custom');
});

test('grayscale output without a signature has no colour and uses the default profile', async ({ page }) => {
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(fixture);
  const dl = page.waitForEvent('download');
  await page.getByTestId('convert').click();
  const download = await dl;
  expect(download.suggestedFilename()).toMatch(/^SCAN_\d{8}_\d{6}\.pdf$/);
  const doc = await PDFDocument.load(readFileSync(await download.path()), { updateMetadata: false });
  expect(doc.getCreator()).toBe('Network Scanner');
  const cs = imagesOf(doc)[0].stream.dict.get(PDFName.of('ColorSpace'))?.toString();
  // Browsers encode grey canvases as RGB JPEGs; verify the pixels are neutral instead.
  expect(cs).toBeDefined();
  const neutral = await page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
    let maxDiff = 0;
    for (let i = 0; i < d.length; i += 16) maxDiff = Math.max(maxDiff, Math.abs(d[i] - d[i + 2]));
    return maxDiff;
  }, Buffer.from(imagesOf(doc)[0].stream.contents).toString('base64'));
  expect(neutral).toBeLessThan(12);
});

test('rejects files that are not PDFs', async ({ page }) => {
  const bad = join(dir, 'notes.pdf');
  writeFileSync(bad, 'this is not a pdf');
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(bad);
  await expect(page.getByTestId('status')).toContainText(/not a valid PDF|Invalid PDF/i);
  await expect(page.getByTestId('convert')).toBeDisabled();
});

test('welcome popup explains privacy on every visit and can be dismissed', async ({ page }) => {
  await page.goto(APP);
  const d = page.getByTestId('welcome-dialog');
  await expect(d).toBeVisible();
  await expect(d.getByRole('heading')).toContainText('Welcome');
  await expect(d.locator('li')).toHaveCount(6);
  await expect(d).toContainText('never uploaded, stored on a server, or sent to anyone');
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('welcome-dialog')).toBeVisible();
});

test('support popup appears after a conversion with PayPal links and an ad option', async ({ page }) => {
  // Keep the test hermetic: serve the sponsored video page locally.
  await page.route('https://example.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<p>ad</p>' }));
  await openApp(page);
  await page.getByTestId('file-input').setInputFiles(fixture);
  await page.getByTestId('convert').click();
  const d = page.getByTestId('support-dialog');
  await expect(d).toBeVisible({ timeout: 30_000 });
  await expect(d).toContainText('Test Maker');
  const amounts = d.getByTestId('paypal-amount');
  await expect(amounts).toHaveCount(3);
  await expect(amounts.nth(1)).toHaveAttribute('href', 'https://paypal.me/TestMaker/5USD');
  await expect(amounts.nth(1)).toHaveAttribute('target', '_blank');
  await expect(amounts.nth(1)).toHaveAttribute('rel', /noopener/);
  await expect(d.getByTestId('paypal-other')).toHaveAttribute('href', 'https://paypal.me/TestMaker');

  await d.getByTestId('watch-ad').click();
  await expect(d.getByTestId('ad-slot').locator('iframe')).toHaveAttribute('src', 'https://example.com/ad');
  const done = d.getByTestId('ad-done');
  await expect(done).toBeDisabled();
  await expect(done).toBeEnabled({ timeout: 5_000 });
  await done.click();
  await expect(page.getByTestId('support-dialog')).toHaveCount(0);

  // "Maybe next time" closes it on the next conversion too.
  await page.getByTestId('convert').click();
  await expect(page.getByTestId('support-dialog')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Maybe next time' }).click();
  await expect(page.getByTestId('support-dialog')).toHaveCount(0);
});
