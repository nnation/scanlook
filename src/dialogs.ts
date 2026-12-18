/** Welcome (privacy) and support popups. Built with textContent only, never innerHTML. */
import { formatAmount, paypalLink, supportAvailable, type AppConfig } from './config';

type Child = Node | string;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
}

function openDialog(id: string, labelId: string, build: (d: HTMLDialogElement) => void): HTMLDialogElement {
  document.getElementById(id)?.remove();
  const d = el('dialog', { id, className: 'modal' });
  d.setAttribute('aria-labelledby', labelId);
  d.dataset.testid = id;
  build(d);
  // Click on the backdrop closes the popup.
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

export function showWelcome(cfg: AppConfig): HTMLDialogElement | null {
  if (!cfg.welcome.enabled) return null;
  return openDialog('welcome-dialog', 'welcome-title', (d) => {
    const points = [
      'Everything happens right here in your browser, on your own device.',
      'Your PDF and signature are never uploaded, stored on a server, or sent to anyone.',
      'Nothing is kept after you close this tab, except settings you choose to save in this browser.',
      'How it works: choose a PDF, add your signature if you like, pick a scan look, and download.',
      'The result is a new PDF that looks printed, signed and scanned on a real scanner.',
    ];
    if (supportAvailable(cfg)) points.push('Optional donate or ad buttons open PayPal or the ad provider. They never see your files.');
    d.append(
      el('h2', { id: 'welcome-title' }, 'Welcome to ScanLook 🔒'),
      el('p', { className: 'lead' }, 'Your documents stay private. Here is what you should know:'),
      el('ul', { className: 'checks' }, ...points.map((p) => el('li', {}, p))),
      el('form', { method: 'dialog' }, el('button', { className: 'primary', value: 'ok', autofocus: true, type: 'submit' }, 'Got it, let’s go')),
    );
  });
}

export function showSupport(cfg: AppConfig): HTMLDialogElement | null {
  if (!supportAvailable(cfg)) return null;
  const { paypal, ads } = cfg.support;
  const who = cfg.creatorName ? `Hi, I’m ${cfg.creatorName}. ` : '';
  return openDialog('support-dialog', 'support-title', (d) => {
    const body = el('div', { className: 'support-body' });
    const closeRow = el('form', { method: 'dialog', className: 'later' },
      el('button', { className: 'ghost', value: 'later', type: 'submit' }, 'Maybe next time'));

    body.append(
      el('h2', { id: 'support-title' }, 'Did that just save you a trip to the printer? ❤️'),
      el('p', {}, `${who}I build tools like this one on my own, in late evenings and on weekends, and give them away free. No accounts, no tracking, no paywall.`),
      el('p', {}, 'If ScanLook saved you time, a printer run, or a little stress today, a small thank-you genuinely makes a difference. It keeps this tool online and the next free one on its way.'),
    );

    if (paypal.enabled) {
      const amounts = el('div', { className: 'amounts' });
      for (const a of paypal.suggestedAmounts) {
        const link = el('a', { href: paypalLink(paypal, a), target: '_blank', rel: 'noopener noreferrer', className: 'amount' }, formatAmount(a, paypal.currency));
        link.dataset.testid = 'paypal-amount';
        amounts.append(link);
      }
      const other = el('a', { href: paypalLink(paypal), target: '_blank', rel: 'noopener noreferrer', className: 'amount other' }, 'Other amount');
      other.dataset.testid = 'paypal-other';
      amounts.append(other);
      body.append(el('p', { className: 'section-label' }, 'Chip in with PayPal'), amounts);
    }

    if (ads.enabled) {
      const watch = el('button', { type: 'button', className: 'ghost wide' }, `🎬 No spare cash? Watch a short ad instead. It’s free for you and still helps.`);
      watch.dataset.testid = 'watch-ad';
      watch.addEventListener('click', () => runAd(cfg, body, closeRow));
      body.append(watch);
    }
    d.append(body, closeRow);
  });
}

function runAd(cfg: AppConfig, body: HTMLElement, closeRow: HTMLElement): void {
  const { ads } = cfg.support;
  body.replaceChildren(el('h2', { id: 'support-title' }, 'Thank you for watching 🙏'));
  const slot = el('div', { className: 'ad-slot' });
  slot.dataset.testid = 'ad-slot';
  if (ads.provider === 'video') {
    const frame = el('iframe', { src: ads.videoUrl, title: 'Sponsored video', referrerPolicy: 'strict-origin-when-cross-origin' });
    frame.allow = 'autoplay; encrypted-media; picture-in-picture';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-presentation');
    slot.append(frame);
  } else {
    // AdSense loads only now, after the visitor chose to see an ad.
    const ins = el('ins', { className: 'adsbygoogle' });
    ins.style.display = 'block';
    ins.dataset.adClient = ads.adsenseClient;
    ins.dataset.adSlot = ads.adsenseSlot;
    ins.dataset.adFormat = 'auto';
    slot.append(ins);
    const s = el('script', { async: true, src: `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ads.adsenseClient)}`, crossOrigin: 'anonymous' });
    s.addEventListener('load', () => { try { ((window as unknown as { adsbygoogle: unknown[] }).adsbygoogle ||= []).push({}); } catch { /* ad blocked */ } });
    document.head.append(s);
  }
  const done = el('button', { type: 'submit', className: 'primary', value: 'watched', disabled: ads.minWatchSeconds > 0 }, '');
  done.dataset.testid = 'ad-done';
  let left = ads.minWatchSeconds;
  const label = () => { done.textContent = left > 0 ? `You can close in ${left}s` : 'Done. Thank you so much! 💛'; };
  label();
  if (left > 0) {
    const t = window.setInterval(() => {
      left--;
      label();
      if (left <= 0) { done.disabled = false; window.clearInterval(t); }
    }, 1000);
  }
  body.append(slot, el('p', { className: 'muted small' }, 'Every view helps keep ScanLook free for everyone.'));
  closeRow.replaceChildren(done);
}
