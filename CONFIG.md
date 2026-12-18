# Configuring ScanLook

All settings live in **`scanlook.config.json`** at the root of the repo. Edit it, then run `npm run build`
(or push to `main`; the website and releases rebuild automatically). Values are checked when the app starts.
Anything invalid is switched off and a warning appears in the browser console, so a typo can never show a broken
or unsafe link.

```jsonc
{
  "creatorName": "Nate",                 // shown in the support popup: "Hi, I'm Nate."
  "welcome": { "enabled": true },        // privacy popup on every visit
  "support": {
    "enabled": true,                     // master switch for the after-use ask
    "askEveryNConversions": 1,           // 1 = after every download, 3 = every third, ...
    "paypal": {
      "enabled": true,
      "paypalMeUsername": "",            // EITHER your PayPal.Me name (letters and numbers), e.g. "NateNation"
      "donateUrl": "",                   // OR a PayPal donate link: https://www.paypal.com/donate/?hosted_button_id=XXXX
      "suggestedAmounts": [3, 5, 10],    // up to 4 buttons, plus "Other amount"
      "currency": "USD"
    },
    "ads": {
      "enabled": false,
      "provider": "video",               // "video" or "adsense"
      "videoUrl": "",                    // video: an embeddable https URL, e.g. https://www.youtube-nocookie.com/embed/VIDEO_ID
      "adsenseClient": "",               // adsense: your publisher id, ca-pub-XXXXXXXXXXXXXXXX
      "adsenseSlot": "",                 // adsense: the ad unit's numeric slot id
      "minWatchSeconds": 15              // the thank-you button unlocks after this many seconds
    }
  }
}
```

## Getting the values

* **PayPal.Me:** create one at paypal.me; your link is `paypal.me/<name>`. Put `<name>` in `paypalMeUsername`.
* **PayPal donate button:** PayPal Business account > Pay & Get Paid > Donate button. Copy the link
  (contains `hosted_button_id`) into `donateUrl`.
* **AdSense:** needs an approved site. Ads only load on the domain you registered (for example your GitHub Pages
  address), never when the file is opened from disk. Create a display ad unit and copy `data-ad-client` and
  `data-ad-slot`.
* **Video:** any https embed link, such as a sponsor's YouTube video (`/embed/` form).

The support popup is only shown when at least one of PayPal or ads is enabled and valid.
Ads and PayPal load only after the visitor clicks them, so the "nothing is sent anywhere" promise in the welcome
popup stays true for the files themselves.
