import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_CONFIG, isHttpsUrl, parseConfig, paypalLink, shouldAskForSupport, supportAvailable } from '../../src/config';

const withSupport = (support: object) => parseConfig({ support });

describe('parseConfig', () => {
  it('returns defaults for junk input', () => {
    expect(parseConfig(null).config).toEqual(DEFAULT_CONFIG);
    expect(parseConfig(42).warnings.length).toBeGreaterThan(0);
  });
  it('the committed config file is valid JSON and parses', () => {
    const raw = JSON.parse(readFileSync('scanlook.config.json', 'utf8'));
    expect(parseConfig(raw).config.welcome.enabled).toBe(true);
  });
  it('accepts a PayPal.Me username and builds amount links', () => {
    const { config, warnings } = withSupport({ paypal: { enabled: true, paypalMeUsername: 'nnation', currency: 'usd', suggestedAmounts: [5] } });
    expect(warnings).toEqual([]);
    expect(paypalLink(config.support.paypal, 5)).toBe('https://paypal.me/nnation/5USD');
    expect(paypalLink(config.support.paypal)).toBe('https://paypal.me/nnation');
    expect(supportAvailable(config)).toBe(true);
  });
  it('accepts a PayPal donate URL and adds amount parameters', () => {
    const { config } = withSupport({ paypal: { enabled: true, donateUrl: 'https://www.paypal.com/donate/?hosted_button_id=ABC123' } });
    const link = new URL(paypalLink(config.support.paypal, 10));
    expect(link.searchParams.get('hosted_button_id')).toBe('ABC123');
    expect(link.searchParams.get('amount')).toBe('10');
  });
  it('rejects unsafe or wrong-site links and disables the section', () => {
    for (const donateUrl of ['javascript:alert(1)', 'http://paypal.com/donate', 'https://paypal.com.evil.io/x', 'https://u:p@paypal.com/']) {
      const { config, warnings } = withSupport({ paypal: { enabled: true, donateUrl } });
      expect(config.support.paypal.enabled).toBe(false);
      expect(warnings.join(' ')).toMatch(/donateUrl/);
    }
    const bad = withSupport({ paypal: { enabled: true, paypalMeUsername: 'a/b?x' } });
    expect(bad.config.support.paypal.enabled).toBe(false);
  });
  it('filters suggested amounts and caps them at four', () => {
    const { config } = withSupport({ paypal: { suggestedAmounts: [1, -2, 'x', 3, 1e9, 4, 5, 6] } });
    expect(config.support.paypal.suggestedAmounts).toEqual([1, 3, 4, 5]);
  });
  it('validates ad settings per provider', () => {
    expect(withSupport({ ads: { enabled: true, provider: 'video', videoUrl: 'https://www.youtube-nocookie.com/embed/x' } }).config.support.ads.enabled).toBe(true);
    expect(withSupport({ ads: { enabled: true, provider: 'video', videoUrl: 'ftp://x' } }).config.support.ads.enabled).toBe(false);
    expect(withSupport({ ads: { enabled: true, provider: 'adsense', adsenseClient: 'ca-pub-1234567890123456', adsenseSlot: '1234567' } }).config.support.ads.enabled).toBe(true);
    expect(withSupport({ ads: { enabled: true, provider: 'adsense', adsenseClient: 'pub-1', adsenseSlot: 'x' } }).config.support.ads.enabled).toBe(false);
    expect(withSupport({ ads: { minWatchSeconds: 999 } }).config.support.ads.minWatchSeconds).toBe(120);
  });
  it('only asks for support when a method is configured, every N conversions', () => {
    const none = parseConfig({}).config;
    expect(shouldAskForSupport(none, 1)).toBe(false);
    const { config } = parseConfig({ support: { askEveryNConversions: 2, paypal: { enabled: true, paypalMeUsername: 'me' } } });
    expect([1, 2, 3, 4].map((n) => shouldAskForSupport(config, n))).toEqual([false, true, false, true]);
    const off = parseConfig({ support: { enabled: false, paypal: { enabled: true, paypalMeUsername: 'me' } } }).config;
    expect(shouldAskForSupport(off, 1)).toBe(false);
  });
  it('isHttpsUrl checks host suffixes exactly', () => {
    expect(isHttpsUrl('https://www.paypal.com/x', ['paypal.com'])).toBe(true);
    expect(isHttpsUrl('https://notpaypal.com/x', ['paypal.com'])).toBe(false);
  });
});
