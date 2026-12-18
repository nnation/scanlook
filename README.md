# ScanLook

Make any PDF look like it was printed, signed by hand, and scanned back in on a real scanner.
Everything runs in your browser. Your files never leave your computer.

## Use it

Open `ScanLook.html` (the built single file) in Chrome, Edge, Firefox or Safari. No install or internet needed.

1. **Choose a PDF.** Drag it in or click to browse.
2. **Sign it (optional).** Draw your signature, or upload a photo of it on white paper. Pick blue or black ink,
   then click on the page preview wherever you want it. Drag to move, use the slider to resize, add as many as you need
   (on any page).
3. **Scan look.** Pick a preset (clean, typical, old scanner), colour mode, resolution, and fine tune tilt, noise,
   dust, edge shadow, paper tone, banding, softness, contrast, brightness and JPEG quality. *Shuffle* gives a new
   random variation; the seed makes a look repeatable. Switch to **Scanned preview** to see the result.
4. **Scanner details.** Choose a scanner profile or type your own Creator / Producer, plus Title, Author, Subject,
   Keywords, scan date and file name. File name and title accept tokens `{YYYY} {MM} {DD} {hh} {mm} {ss} {n}`.
   **Save as my defaults** remembers all of this (in your browser) for next time.
5. **Create scanned PDF.** The file downloads automatically.

## What the output looks like inside

* One JPEG image per page at the chosen dpi, same page sizes as the original; no text layer, fonts or vector content.
* Order of effects matches real life: print (toner variation, banding) → sign (ink multiplied onto paper)
  → scan (crooked placement on the glass, blur, paper tone, edge shadow, dust, levels, colour mode, sensor noise).
* Info dictionary contains only what you set; Creation and Modification dates are both the scan time.
  No XMP metadata, no mention of the tools used. PDF 1.4 header, classic xref table, random file ID.

## Welcome and support popups

Every visit starts with a short privacy popup. After a download, visitors are invited to support the project with
PayPal or by watching a short ad. Both are set up in `scanlook.config.json`; see [CONFIG.md](CONFIG.md).

## Releases and website

* **CI** (`.github/workflows/ci.yml`): typecheck, unit tests and browser tests on every push and pull request.
* **Website** (`pages.yml`): every push to `main` deploys to GitHub Pages
  (turn on Settings > Pages > Source: GitHub Actions).
* **Release** (`release.yml`): `git tag v1.0.0 && git push --tags` runs all checks and publishes `ScanLook.html`
  as a GitHub release download.

## Develop

```bash
npm install
npm run dev         # local dev server
npm run build       # dist/index.html, a single self-contained file
npm run check       # typecheck + unit tests + end-to-end tests (built with tests/fixtures/test.config.json)
```

End-to-end tests use Playwright with the system Chrome (`CHROME_PATH` to override) and need `pdftotext` / `pdfinfo`
(poppler-utils). They run against the built file opened from disk to prove it works standalone.

| Layer | Files | Tests |
|---|---|---|
| Pixel effects | `src/effects.ts`, `src/rng.ts` | `tests/unit/effects.test.ts` |
| Metadata | `src/metadata.ts` | `tests/unit/metadata.test.ts` |
| PDF writing, signature, saved defaults | `src/assemble.ts`, `src/signature.ts`, `src/settings.ts` | `tests/unit/assemble-signature-settings.test.ts` |
| Config (PayPal, ads) | `src/config.ts` | `tests/unit/config.test.ts` |
| Browser pipeline, UI, popups | `src/pipeline.ts`, `src/main.ts`, `src/dialogs.ts` | `tests/e2e/app.spec.ts` |

Only sign documents you are entitled to sign.
