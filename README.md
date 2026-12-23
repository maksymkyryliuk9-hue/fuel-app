# Fuel — calorie & macro tracker

A home-screen web app for iPhone and Android: calories and macros, body stats and FFMI, trends with weigh-in check-ins, AI photo analysis and Irish store catalogues. English and Russian.

## What's inside

| Tab | What it does |
|---|---|
| **Fuel** | Today's calories, protein, carbs and fat with a weekly chart under each; a board of Breakfast / Lunch / Snacks / Dinner; one add hub for search, barcode, photo or quick add, plus one-tap saved meals (up to 50, with a Manage view), “repeat yesterday’s meal” and a weigh-in shortcut; browse past days. |
| **Stats** | Two pages. *Burn & target*: weekly average burn, Mon–Sun plan, editable activity cards, per-day breakdown, Maintain / −250 / −500 targets or your own deficit, surplus and macros. *Body & FFMI*: editable body cards, lean/fat mass, BMR, FFMI scale. |
| **Trends** | Weight, body fat and calories over 7D–1Y, weigh-in logging, the two-week calibration check-in (±150–200 kcal), and a log of plan changes. |
| **Settings** | Text size, body font, wide or condensed titles, label font, motion (auto/full/reduced), language, backup export/import, access code. |

Formulas follow the nutrition system reference: BMR = average of Mifflin-St Jeor and Katch-McArdle; steps at 52 kcal/1,000 (scaled by weight); job effort on work days 0 (desk), 175 (on feet) or 350 kcal (heavy); lifting 220 kcal; total ÷ 0.9 for digestion. `src/lib/calc.test.js` checks every number in the reference tables.

## Data and privacy

Your log is stored only in the browser's storage on your phone. In the iPhone app it is stored in the app's files instead, which phone backups such as iCloud include. The app sends data out in two cases:

- **Photo scans** (to `/api/analyze`, then Anthropic): the resized photo, the app language, the chosen store and the food memory, which is up to 30 usual products and 15 recent corrections built from the log (`src/lib/memory.js`). Clarify also sends the note and the earlier estimate.
- **Catalogue searches and barcode lookups** (to `/api/catalogue`, then Open Food Facts): the search words and store, or the barcode number.

Each request carries an anonymous install ID, used only for rate limits, and the access code if one is set. With Upstash Redis connected, the rate-limit counters (keyed by install ID and by a hash of the IP address) are stored there for up to two days, and the daily usage totals, which hold no IDs, for 400 days. Product labels read from Open Food Facts are saved there for 30 days, by barcode only, with nothing about who looked them up. Users can read the full policy in the app under **Settings → How we handle your data** (`src/sheets/PolicySheet.svelte`); update it whenever what the app stores or sends changes.

Use **Settings → Data → Export backup** before changing phones. Import shows what is in the file next to what is on the phone before it replaces anything, and can be undone right after.

Stored data and backups are checked entry by entry (`src/lib/validate.js`); damaged entries are left out and counted. If stored data can't be read, a copy stays on the device under `fuel.v1.unreadable.<time>` until **Erase all data**, and Settings → Data offers it as a file. If saving fails, a banner says so until it works again. Two tabs open in the same browser share their changes (`src/lib/merge.js`).

Storage is behind a small adapter in `src/lib/store.svelte.js`, so a sync backend can be added later.

## Server functions (Vercel)

- `api/analyze.js`: sends the resized photo, with the store and food memory, to Claude (`claude-opus-5-5`, structured JSON output, server-side refusal fallback) and returns items, grams, kcal and macros.
- `api/catalogue.js`: searches [Open Food Facts](https://world.openfoodfacts.org) for products sold at Lidl, Tesco, Dunnes, Aldi or SuperValu in Ireland (widening to the same store abroad when Irish listings are thin), then reads label nutrition per 100 g, all products in one request. With Upstash connected, products are saved and read again after a week, which keeps the app under Open Food Facts' per-minute limits and working when it is down. With `?barcode=<EAN/UPC>` it returns one product by its barcode (404 when Open Food Facts doesn't have it).

Barcode scanning runs in the browser (`src/lib/barcode.js`): the built-in `BarcodeDetector` where it exists, otherwise a self-hosted WebAssembly ZXing decoder (~1 MB, loaded only when the barcode view opens). If the camera is unavailable you can snap a photo of the barcode or type its digits.
- `api/usage.js`: owner-only daily scan counts and token totals per model (`GET /api/usage?days=30` with the `x-access-code` header), for working out what a scan costs.
- `api/health.js`: configuration check (yes/no only, never values), including which rate limiter is configured, whether the shared limits work right now (`sharedLimitsWorking`), and whether the server is open to the public.

### Limits and access

Every request carries an anonymous per-install ID (`x-device-id`, from `src/lib/device.js`). Photo scans are limited per device per day, with a looser per-IP backstop; catalogue searches per minute. A scan that fails on the server side (key, credit, model outage) is given back. If the model answered with something unusable, the device gets its scan back but the shared totals keep it, because the call was paid for. The owner's access code skips all limits.

No access code or API key is needed in the app: it uses the server's `ANTHROPIC_API_KEY` from Vercel, and anyone with the app can scan, within the limits.

- **With Upstash Redis connected**, limits and usage totals are shared across all server instances and survive restarts. If Redis is unreachable or its monthly quota runs out, each instance keeps limiting on its own until Redis is back.
- **Without it**, limits only apply per server instance, so they are looser in practice. Keep a spend limit in the Anthropic Console as the backstop.
- Set a monthly spend limit in the Anthropic Console as the last line of defence.

### Environment variables (Vercel → Project → Settings → Environment Variables)

| Name | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | for photo analysis | Your Anthropic API key. Without it, the app says photo scanning isn't available; the reason is in the function logs and at `/api/health`. |
| `APP_ACCESS_CODE` (or `APP_ACCESS_KEY`) | optional | Optional owner passphrase. Enter the same code in the app under Settings → Data → For the app owner to skip all limits and read `/api/usage`. Nobody else needs it. |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) | for public use | Added automatically when you connect Upstash Redis from the Vercel Marketplace. Holds the rate-limit counters and usage totals. |
| `SCAN_DAILY_LIMIT` / `SCAN_DAILY_IP_LIMIT` / `SCAN_DAILY_GLOBAL_LIMIT` | no | Free photo scans per device per day (default 10), per IP (default 40) and for the whole server (default 500, so rotating device IDs can't run up your bill). Resets at midnight UTC. The owner's access code skips all of them. |
| `CATALOGUE_MINUTE_LIMIT` / `CATALOGUE_MINUTE_IP_LIMIT` | no | Catalogue searches per minute per device (default 60) and per IP (default 300). |
| `CORS_ORIGINS` | no | Extra comma-separated origins allowed to call `/api/analyze`. The native app's `capacitor://localhost` and `https://localhost` are always allowed. |

The iPhone app's build sets `VITE_API_BASE` to the deployed URL (see below); the web app leaves it empty and calls its own origin.

## Install on a phone

Open the deployed URL in Safari → Share → **Add to Home Screen** (Android: Chrome menu → Install app). It opens full-screen and works offline for everything except scanning and catalogue search.

## iPhone app

`ios/` is a [Capacitor](https://capacitorjs.com) project that wraps this web app. After any change to the web code or plugins:

```bash
npm run ios:sync   # needs Node 24+, works without a Mac
```

The app talks to https://fuel-application.vercel.app unless `VITE_API_BASE` names another server.

Building and signing the app needs macOS with Xcode 27+ (open `ios/App/App.xcodeproj`), and `npm ci` plus the command above must run first, because Xcode compiles the plugins from `node_modules`.

Pull requests that touch the app are compiled and started in the simulator on GitHub's Mac runners (`.github/workflows/ios.yml`). That needs no Apple account.

What differs from the web app (`src/lib/native.js`, `src/lib/nativeStorage.js`): data lives in two alternating files in the app's Documents folder, so it is part of the phone's backups; photos come from the native camera and library; backups go through the share sheet, and the temporary copy is deleted afterwards; logging food gives a light tap; there is no service worker and no access code field. Barcode scanning uses the same scanner as the web app.

The bundle ID `app.fueltracker.ios` is a placeholder. Set the final one in `capacitor.config.json` and in the Xcode project (`PRODUCT_BUNDLE_IDENTIFIER`, twice) before registering the app with Apple; it can't change after that. The icon and launch image come from `scripts/icons.cjs`.

## Develop

```bash
npm install
npm test            # formulas, translations, server functions
npm run build
node scripts/serve.js   # serves dist/ and api/ on http://localhost:8787
node test/e2e.cjs       # phone-sized browser run-through (needs the server above)
node test/e2e-native.cjs   # the iPhone app's own paths, against a simulated native bridge
```

Built with Svelte 5 and Vite. Screens stay mounted and update only the values that change; count-ups write to their own text node and charts animate with CSS transforms.
