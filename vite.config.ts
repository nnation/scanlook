import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// SCANLOOK_CONFIG lets tests (or other deployments) build with a different config file.
const configPath = resolve(process.env.SCANLOOK_CONFIG ?? 'scanlook.config.json');
const configText = readFileSync(configPath, 'utf8');
JSON.parse(configText); // fail the build early on malformed JSON

export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  define: { __APP_CONFIG__: JSON.stringify(configText) },
  build: { target: 'es2022', outDir: process.env.SCANLOOK_OUT ?? 'dist', assetsInlineLimit: 100_000_000 },
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
} as never);
