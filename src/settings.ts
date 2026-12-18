/** Presets and saved user defaults. Storage is injected so it can be tested. */
import { DEFAULT_SCAN_SETTINGS, clampSettings, type ScanSettings } from './effects';
import { SCANNER_PROFILES, type ScanMetadata } from './metadata';

export type PresetId = 'light' | 'normal' | 'heavy';

export const PRESETS: Record<PresetId, Partial<ScanSettings>> = {
  light: { skew: 0.35, noise: 0.15, contrast: 1.05, paperTone: 0.15, speckles: 0.08, edgeShadow: 0.15, blur: 0.2, banding: 0.08, jpegQuality: 0.82 },
  normal: {
    skew: DEFAULT_SCAN_SETTINGS.skew, noise: DEFAULT_SCAN_SETTINGS.noise, contrast: DEFAULT_SCAN_SETTINGS.contrast,
    paperTone: DEFAULT_SCAN_SETTINGS.paperTone, speckles: DEFAULT_SCAN_SETTINGS.speckles, edgeShadow: DEFAULT_SCAN_SETTINGS.edgeShadow,
    blur: DEFAULT_SCAN_SETTINGS.blur, banding: DEFAULT_SCAN_SETTINGS.banding, jpegQuality: DEFAULT_SCAN_SETTINGS.jpegQuality,
  },
  heavy: { skew: 1.8, noise: 0.7, contrast: 1.25, paperTone: 0.6, speckles: 0.75, edgeShadow: 0.85, blur: 0.6, banding: 0.6, jpegQuality: 0.6 },
};

export function applyPreset(s: ScanSettings, id: PresetId): ScanSettings {
  return clampSettings({ ...s, ...PRESETS[id] });
}

/** Metadata defaults without the date, which is always "now" unless edited. */
export type MetaDefaults = Omit<ScanMetadata, 'scanDate'> & { profileId: string };

export interface SavedDefaults {
  version: 1;
  scan: ScanSettings;
  meta: MetaDefaults;
}

export const STORAGE_KEY = 'scanlook.defaults.v1';

export function factoryDefaults(): SavedDefaults {
  const p = SCANNER_PROFILES[0];
  return {
    version: 1,
    scan: { ...DEFAULT_SCAN_SETTINGS },
    meta: { profileId: p.id, title: p.title, author: '', subject: '', keywords: '', creator: p.creator, producer: p.producer, fileName: p.fileName },
  };
}

export interface KeyValueStore {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const str = (v: unknown, fallback: string) => (typeof v === 'string' ? v.slice(0, 500) : fallback);

/** Loads saved defaults, falling back field by field to factory values on bad data. */
export function loadDefaults(store: KeyValueStore | null): SavedDefaults {
  const base = factoryDefaults();
  if (!store) return base;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<SavedDefaults>;
    if (parsed.version !== 1) return base;
    const scanIn = (parsed.scan ?? {}) as Partial<ScanSettings>;
    const scan = clampSettings({ ...base.scan, ...Object.fromEntries(
      Object.entries(scanIn).filter(([k, v]) => k in base.scan && typeof v === typeof (base.scan as unknown as Record<string, unknown>)[k]),
    ) } as ScanSettings);
    const m = (parsed.meta ?? {}) as Partial<MetaDefaults>;
    const meta: MetaDefaults = {
      profileId: str(m.profileId, base.meta.profileId),
      title: str(m.title, base.meta.title),
      author: str(m.author, base.meta.author),
      subject: str(m.subject, base.meta.subject),
      keywords: str(m.keywords, base.meta.keywords),
      creator: str(m.creator, base.meta.creator),
      producer: str(m.producer, base.meta.producer),
      fileName: str(m.fileName, base.meta.fileName),
    };
    return { version: 1, scan, meta };
  } catch {
    return base;
  }
}

export function saveDefaults(store: KeyValueStore, d: SavedDefaults): void {
  store.setItem(STORAGE_KEY, JSON.stringify({ ...d, version: 1 }));
}

export function clearDefaults(store: KeyValueStore): void {
  store.removeItem(STORAGE_KEY);
}
