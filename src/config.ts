/**
 * App configuration (PayPal, ads, popups). The JSON file is chosen at build time
 * (scanlook.config.json by default) and validated here so a typo can never produce
 * a broken or unsafe link. Invalid sections are switched off and reported as warnings.
 */

export interface PaypalConfig {
  enabled: boolean;
  /** https://paypal.me/<username>/<amount><currency> links are built from this. */
  paypalMeUsername: string;
  /** Alternative: a full PayPal donate link (https://www.paypal.com/donate/?hosted_button_id=...). */
  donateUrl: string;
  suggestedAmounts: number[];
  currency: string;
}

export type AdProvider = 'video' | 'adsense';

export interface AdsConfig {
  enabled: boolean;
  provider: AdProvider;
  /** provider "video": an embeddable https video URL, e.g. https://www.youtube-nocookie.com/embed/VIDEO_ID */
  videoUrl: string;
  /** provider "adsense": your publisher id (ca-pub-...) and ad unit slot id. */
  adsenseClient: string;
  adsenseSlot: string;
  /** Seconds before the thank-you button unlocks. */
  minWatchSeconds: number;
}

export interface AppConfig {
  creatorName: string;
  welcome: { enabled: boolean };
  support: {
    enabled: boolean;
    /** Ask after every Nth successful conversion in a browser session (1 = every time). */
    askEveryNConversions: number;
    paypal: PaypalConfig;
    ads: AdsConfig;
  };
}

export const DEFAULT_CONFIG: AppConfig = {
  creatorName: '',
  welcome: { enabled: true },
  support: {
    enabled: true,
    askEveryNConversions: 1,
    paypal: { enabled: false, paypalMeUsername: '', donateUrl: '', suggestedAmounts: [3, 5, 10], currency: 'USD' },
    ads: { enabled: false, provider: 'video', videoUrl: '', adsenseClient: '', adsenseSlot: '', minWatchSeconds: 15 },
  },
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const text = (v: unknown, d: string, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : d);

export function isHttpsUrl(value: string, allowedHosts?: string[]): boolean {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    if (!allowedHosts) return true;
    return allowedHosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export const PAYPAL_HOSTS = ['paypal.com', 'paypal.me'];

export function parseConfig(raw: unknown): { config: AppConfig; warnings: string[] } {
  const warnings: string[] = [];
  const d = DEFAULT_CONFIG;
  const r = isObj(raw) ? raw : {};
  if (!isObj(raw)) warnings.push('Config is not an object; using defaults.');
  const support = isObj(r.support) ? r.support : {};
  const pp = isObj(support.paypal) ? support.paypal : {};
  const ads = isObj(support.ads) ? support.ads : {};

  // PayPal
  const paypal: PaypalConfig = {
    enabled: bool(pp.enabled, d.support.paypal.enabled),
    paypalMeUsername: text(pp.paypalMeUsername, '', 40),
    donateUrl: text(pp.donateUrl, '', 500),
    suggestedAmounts: Array.isArray(pp.suggestedAmounts)
      ? pp.suggestedAmounts.filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 10000).slice(0, 4)
      : d.support.paypal.suggestedAmounts,
    currency: text(pp.currency, 'USD', 3).toUpperCase(),
  };
  if (!/^[A-Z]{3}$/.test(paypal.currency)) {
    warnings.push(`PayPal currency "${paypal.currency}" is not a 3 letter code; using USD.`);
    paypal.currency = 'USD';
  }
  if (paypal.paypalMeUsername && !/^[A-Za-z0-9]{1,20}$/.test(paypal.paypalMeUsername)) {
    warnings.push('PayPal.Me username may only contain letters and numbers.');
    paypal.paypalMeUsername = '';
  }
  if (paypal.donateUrl && !isHttpsUrl(paypal.donateUrl, PAYPAL_HOSTS)) {
    warnings.push('PayPal donateUrl must be an https link on paypal.com or paypal.me.');
    paypal.donateUrl = '';
  }
  if (paypal.enabled && !paypal.paypalMeUsername && !paypal.donateUrl) {
    warnings.push('PayPal is enabled but has no paypalMeUsername or donateUrl; switching it off.');
    paypal.enabled = false;
  }

  // Ads
  const provider: AdProvider = ads.provider === 'adsense' ? 'adsense' : 'video';
  const adCfg: AdsConfig = {
    enabled: bool(ads.enabled, d.support.ads.enabled),
    provider,
    videoUrl: text(ads.videoUrl, '', 500),
    adsenseClient: text(ads.adsenseClient, '', 40),
    adsenseSlot: text(ads.adsenseSlot, '', 30),
    minWatchSeconds: typeof ads.minWatchSeconds === 'number' && Number.isFinite(ads.minWatchSeconds)
      ? Math.min(120, Math.max(0, Math.round(ads.minWatchSeconds))) : d.support.ads.minWatchSeconds,
  };
  if (adCfg.enabled) {
    if (provider === 'video' && !isHttpsUrl(adCfg.videoUrl)) {
      warnings.push('Ads provider "video" needs an https videoUrl; switching ads off.');
      adCfg.enabled = false;
    }
    if (provider === 'adsense' && !(/^ca-pub-\d{10,20}$/.test(adCfg.adsenseClient) && /^\d{5,20}$/.test(adCfg.adsenseSlot))) {
      warnings.push('Ads provider "adsense" needs adsenseClient (ca-pub-...) and a numeric adsenseSlot; switching ads off.');
      adCfg.enabled = false;
    }
  }

  const config: AppConfig = {
    creatorName: text(r.creatorName, d.creatorName, 60),
    welcome: { enabled: bool(isObj(r.welcome) ? r.welcome.enabled : undefined, d.welcome.enabled) },
    support: {
      enabled: bool(support.enabled, d.support.enabled),
      askEveryNConversions: typeof support.askEveryNConversions === 'number' && support.askEveryNConversions >= 1
        ? Math.min(100, Math.floor(support.askEveryNConversions)) : d.support.askEveryNConversions,
      paypal,
      ads: adCfg,
    },
  };
  return { config, warnings };
}

/** True when there is at least one way to support, so the ask is worth showing. */
export function supportAvailable(c: AppConfig): boolean {
  return c.support.enabled && (c.support.paypal.enabled || c.support.ads.enabled);
}

export function shouldAskForSupport(c: AppConfig, conversionCount: number): boolean {
  return supportAvailable(c) && conversionCount > 0 && conversionCount % c.support.askEveryNConversions === 0;
}

/** Link for a PayPal donation of `amount` (or an open amount when omitted). */
export function paypalLink(p: PaypalConfig, amount?: number): string {
  if (p.paypalMeUsername) {
    const base = `https://paypal.me/${encodeURIComponent(p.paypalMeUsername)}`;
    return amount ? `${base}/${amount}${p.currency}` : base;
  }
  if (!amount) return p.donateUrl;
  const u = new URL(p.donateUrl);
  u.searchParams.set('amount', String(amount));
  u.searchParams.set('currency_code', p.currency);
  return u.toString();
}

export function formatAmount(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}
