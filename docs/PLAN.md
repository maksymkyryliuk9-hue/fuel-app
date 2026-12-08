# Plan: Ship Fuel to other people, on iOS through the App Store

## Context

Fuel is a Svelte 5 + Vite PWA deployed on Vercel. It has two serverless functions: `api/analyze.js` (Claude photo analysis on your `ANTHROPIC_API_KEY`) and `api/catalogue.js` (Open Food Facts search). All user data lives in `localStorage` (`src/lib/store.svelte.js`). The only protection on the API is one shared `APP_ACCESS_CODE` (`api/_shared.js`).

Right now you share it by sending a URL and telling people to use "Add to Home Screen". You want it downloadable from the App Store. You're starting with friends and going public after that.

Your answers so far:
- **You don't have a Mac.** Builds will run on cloud macOS (GitHub Actions). Your iPhone, through TestFlight, is the test device.
- **Rollout:** friends on TestFlight first, then a public App Store release.
- **Money:** during the beta, scans are free with a daily limit enforced on the server. At public launch, photo scans need a subscription. The product catalogue, barcode scanning, quick add and all tracking stay free, so the free tier still beats a bare tracker.
- **Audience:** athletes aged 18–25 who want a science-based app. Keep the evidence-based positioning (FFMI, BMR formulas, calibration) in the listing and onboarding.

Approach: wrap the existing web app with **Capacitor**. That keeps one Svelte codebase for both the web and iOS. Add enough native behaviour to pass Apple's "minimum functionality" rule (guideline 4.2), and replace the shared access code with limits per device and checks on entitlements.

---

## Phase 0: Accounts and decisions (no code, start today, waits are long)

1. **Apple Developer Program**, individual enrolment, $99/year. Identity checks can take 1–3 days. Organisation enrolment needs a D-U-N-S number, so skip it unless you have a company.
2. **App name:** "Fuel" is almost certainly taken. Reserve a 30-character name in App Store Connect early, for example "Fuel: Macro & Calorie Tracker". Bundle ID: `ie.<yourname>.fuel` (it can't be changed later).
3. **App Store Connect API key** (Users and Access → Integrations → App Store Connect API, role "App Manager"). Download the `.p8` file once. CI uses it to sign and upload builds without a Mac.
4. **EU trader status (you're in Ireland):** this is required before an app can be distributed in the EU. Once the app charges money you are a trader, and Apple shows your address, phone and email on the listing. Decide now whether to use a business address or virtual office.
5. **Later, before subscriptions:** sign the Paid Apps agreement, add banking and tax details, and join the App Store Small Business Program so Apple takes 15% instead of 30%.

## Phase 1: Make the backend safe for strangers (works for the PWA too)

The shared access code can't protect a public app, because anyone can pull it out of the app bundle. Replace it:

- **Anonymous device ID:** the app generates a UUID on first launch, stores it, and sends it as `x-device-id`. Add the check to `api/_shared.js` next to `checkAccess`, and keep `checkAccess` as an optional owner bypass so your own unlimited use keeps working.
- **Server-side rate limits:** add Upstash Redis from the Vercel Marketplace (free tier), with a small `rateLimit(deviceId, ip)` helper in `api/_shared.js`:
  - Beta: N scans per device per day plus an IP backstop. Catalogue: generous, about 60 per minute.
  - Return `429 { error: 'limit', resetAt }`. Add matching strings in `src/lib/i18n.js` (en and ru) and handle the error in `AddFoodSheet.svelte`.
- **Hard spend cap:** set a monthly spend limit in the Anthropic Console as the last line of defence.
- **Absolute API base and CORS:** the iOS app is served from `capacitor://localhost`, so the relative `fetch('/api/...')` call in `src/lib/api.js` will break there.
  - Use `import.meta.env.VITE_API_BASE ?? ''` as a prefix.
  - Add `Access-Control-Allow-Origin` for `capacitor://localhost` and handle `OPTIONS` in the functions. This can be a shared `cors(req,res)` helper in `_shared.js`, or headers in `vercel.json`.
- **Cost per scan:** record token usage from `analyze.js` responses during the beta. That figure sets the subscription price. It also tells you whether switching scans from `claude-opus-5-5` to `claude-sonnet-5-5` is a worthwhile cost lever.
- Tests: extend `test/analyze.test.js` and `test/catalogue.test.js` for 429, CORS preflight and a missing device ID.

## Phase 2: Capacitor iOS wrapper

1. Add `@capacitor/core`, `@capacitor/cli` and `@capacitor/ios`. Then add `capacitor.config.ts` with `appId` set to your bundle ID, `appName` "Fuel" and `webDir: 'dist'`. Run `npx cap add ios`; it works on Linux, and the `ios/` project gets committed. Recent Capacitor uses Swift Package Manager, so no CocoaPods on Linux.
2. **Platform checks** (`Capacitor.isNativePlatform()`):
   - Don't register `public/sw.js` on native, because assets are already local. Find the registration in `src/main.js`.
   - Hide the access-code field in `src/screens/Settings.svelte` on native.
3. **Native plugins.** These fix real WKWebView gaps and also count as native functionality for guideline 4.2.
   - `@capacitor/camera`: replaces the hidden `<input capture>` in `src/sheets/AddFoodSheet.svelte:164-165` with native camera and library pickers. Reuse the existing resize in `src/lib/image.js`.
   - `@capacitor/filesystem` + `@capacitor/share`: backup export in `Settings.svelte`. Blob download links don't work in WKWebView, so write the JSON to a file and open the share sheet.
   - **Storage:** add a `nativeAdapter` to `src/lib/store.svelte.js`. That file's adapter already allows swapping storage. Back it with a JSON file in Documents (via Filesystem) so the data is in iCloud and device backups and iOS can't purge it. The adapter is synchronous today, so load it once at startup before mount and keep saves as fire-and-forget. On first native launch, migrate any data found in `localStorage`.
   - `@capacitor/haptics` on logging food, `@capacitor/status-bar` and `@capacitor/splash-screen` for polish.
4. **Info.plist:**
   - `NSCameraUsageDescription` and `NSPhotoLibraryUsageDescription`, with English and Russian strings.
   - `ITSAppUsesNonExemptEncryption = NO`, which skips the export-compliance questions on every build.
5. **Icons and splash:** generate a 1024×1024 icon without alpha from the existing icon source (`scripts/icons.cjs`, `public/icons/`), then use `@capacitor/assets`.
6. **Barcode scanning (free tier, about 2–3 days):**
   - Use a native ML Kit barcode plugin (`@capacitor-mlkit/barcode-scanning`). Being native, it also helps with guideline 4.2.
   - Look up the scanned EAN through the existing Open Food Facts path in `api/catalogue.js` by adding a `?barcode=` mode that reuses its nutrition-per-100 g parsing.
   - Add a "Scan barcode" entry next to photo and catalogue in `AddFoodSheet.svelte`.
   - The camera permission string from step 4 covers it.
7. **Apple Health** (writes, plus the reads in v1.1) is covered in the v1.1 phase below.

## Phase 3: Cloud build pipeline (instead of a Mac)

Add a new `.github/workflows/ios.yml` that runs on the `macos-latest` runner. Trigger it manually or on tags. It runs these steps:
1. `npm ci && npm test && npm run build`, with `VITE_API_BASE` set to your Vercel URL.
2. `npx cap sync ios`.
3. `xcodebuild archive` with automatic signing through the API key (`-allowProvisioningUpdates -authenticationKeyPath/-ID/-IssuerID`). No certificate juggling needed.
4. `xcodebuild -exportArchive`, then `xcrun altool --upload-app` (or `fastlane pilot`) to send the build to TestFlight.
5. Set the build number from `github.run_number`.

Secrets to store: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`, `APPLE_TEAM_ID`.

Budget: in a private repo, macOS minutes count 10× against the free 2,000 minutes, so roughly 10–15 builds a month for free. Fallback if Actions signing gets painful: Codemagic, which has a Capacitor template and free macOS minutes.

## Phase 4: TestFlight beta with friends

- **Internal testers** (up to 100, they need App Store Connect access) get builds instantly. Add yourself first and do the device QA here.
- **External testers** (up to 10,000) come in through a **public TestFlight link** you can send anyone. The first build goes through Beta App Review, usually about a day. It needs a description, a feedback email and a privacy policy URL, so do the first part of Phase 5 before this.
- Keep the PWA URL working alongside the app for Android friends. It gets the same rate limits.
- Run the beta for 2–4 weeks. Watch scan usage per device, the spend per scan, and crashes (TestFlight feedback is built in).

## Phase 5: Compliance and the App Store listing

- **Privacy policy page:** add a `public/privacy.html` on Vercel. It says that:
  - logs stay on the device;
  - meal photos go to Anthropic for analysis and aren't stored;
  - catalogue searches go to Open Food Facts;
  - the anonymous device ID is used only for rate limits.

  Also add a support page or email.
- **Third-party AI consent (guideline 5.1.2(i)):** before the first scan, show a one-time sheet: "Photos are sent to Anthropic's Claude to estimate nutrition", with Allow and Not now. Store the consent in settings. The text goes in `AddFoodSheet.svelte` plus `i18n.js`.
- **App Privacy labels:** "Photos or Videos" and "Device ID" are collected, not linked to identity, used only for app functionality, and not used for tracking. Health and fitness data isn't collected because it never leaves the device.
- **Health disclaimer (guideline 1.4.1):** "Estimates only, not medical advice" in onboarding or Settings, and in the description.
- **Open Food Facts attribution** (ODbL licence) in Settings.
- **Listing:**
  - Category Health & Fitness, age rating questionnaire, English and Russian metadata.
  - Screenshots at 6.9". Generate them with Playwright at 1320×2868; the existing `test/e2e.cjs` setup can be adapted. Or take them on your iPhone.
  - No account system means the account-deletion rule doesn't apply.

## Phase 6: Public launch with subscription scans

- **StoreKit through RevenueCat** (`@revenuecat/purchases-capacitor`, free up to $2.5k monthly tracked revenue). Use one App Store subscription group with tiers set up as RevenueCat entitlements. Use the device ID as the RevenueCat app user ID.

**Tiers:**

| Tier | What's in it | Price |
|---|---|---|
| **Free** | Tracking, catalogue, barcode, quick add, trends, and a few lifetime free photo scans | Free |
| **Fit** | AI photo scans (fair-use cap), Apple Health link, Hevy sync, adaptive targets and calibration | About €6–8/month or €40–50/year |
| **Burn** | Advanced workout planning and advice | About €12–15/month |

- **Free:** there is no paid "Go" basic tier. A paid basic tracker can't compete with the free basics of MyFitnessPal or Lose It.
- **Fit pricing:** set the final price from the cost per scan measured in the beta. For reference, €10 gross leaves about €6.91 after Irish VAT (23%) and Apple's 15%.
- **Burn:** deferred until Fit has paying users. The working price is below the €20 first proposed, because €20 is too high for 18–25-year-olds.
- **Trial:** a 14-day free trial on Fit, using Apple's introductory offer (once per Apple ID). Don't use an app-managed trial, because reinstalling the app resets the device ID.
- **Server enforcement:** before calling Claude, `api/analyze.js` checks the Fit entitlement. It calls RevenueCat's REST API with a secret key in Vercel env vars and caches the result in Redis. Subscribers keep a high fair-use daily cap.
- **Paywall rules:** a paywall sheet in `AddFoodSheet.svelte` that shows the price, period and renewal terms, links to Terms and Privacy, and has a **Restore Purchases** button (required).
- **Price check:** after VAT and Apple's 15%, Fit should bring in at least 3–4× a heavy user's monthly scan cost.
- **Pricing on the web:** the PWA stays free with an access code for you, or limited. Don't link to outside payment from inside the iOS app.
- Submit for App Review. Typical review is 1–2 days, so plan for one rejection-and-fix round.

## v1.1: Health and training data (after public launch, about 2–3 weeks)

- **Apple Health (about 1–2 weeks):**
  - Write weight and dietary energy.
  - Read steps and active energy, which feed the burn calculation in Stats (`src/lib/calc.js`).
  - Needs the HealthKit entitlement, a permissions screen that explains each data type, and compliance with guideline 5.1.3 (no ads or data mining with health data).
- **Hevy sync (about 1 week):**
  - Uses Hevy's own public API. The user pastes their Hevy Pro API key, and the phone fetches workouts directly with CapacitorHttp.
  - The key and the data stay on the device, so the privacy labels and GDPR scope don't change. OpenAI isn't needed.
- **Activity types:** Pilates, cardio and HIIT, used only as inputs to the calorie-burn estimate. This is not workout programming, which stays in Burn.

## v1.2: Android (about 2–4 weeks)

- Add `@capacitor/android`. Use Health Connect for Samsung Health and Google Fit data; Google Fit's web API is being shut down.
- Open a Google Play Console account (€25 one-time).
- New personal developer accounts must run a closed test with 12 or more testers for 14 days before going public. Start recruiting from the iOS beta group.
- Extend the CI workflow with an Android job (Linux runner, signed AAB to the Play internal track).

## Verification

- `npm test`: existing formula and i18n tests plus the new server tests for limits, CORS and entitlements.
- Run `scripts/serve.js` locally with `VITE_API_BASE` set and hit the API from a different origin to confirm CORS and 429s.
- Each CI run ends with a build in TestFlight. On your iPhone, check:
  - the camera scan and the consent sheet;
  - that data survives an app kill and restart;
  - backup export through the share sheet and import from Files;
  - Russian language;
  - offline catalogue errors;
  - the rate-limit message;
  - the paywall, purchase and restore in the sandbox environment.
- Before public submission, have a friend on a clean device install from the public TestFlight link and go through onboarding.

## Rough timeline
- Week 1: Phase 0 (accounts), Phase 1 (backend), start Phase 2.
- Week 2: Phases 2–3 including barcode scanning, with the first TestFlight build on your own phone.
- Weeks 3–5: Phase 5 essentials, then the friends beta (Phase 4).
- Weeks 6–7: Phase 6 tiers and the Fit trial, then App Store submission.
- After launch: v1.1 takes about 2–3 weeks and Android (v1.2) about 2–4 weeks. Burn is months away.

## Immediate next step (once this plan is approved)
1. Commit a copy of this plan to the repo as `docs/PLAN.md`.
2. Implement Phase 1 exactly as described above:
   - device ID;
   - Upstash rate limits returning 429;
   - `checkAccess` kept as an owner bypass;
   - `VITE_API_BASE` and CORS for `capacitor://localhost`;
   - token-usage logging in `api/analyze.js`;
   - tests.
3. Run `npm test`. Once it passes, commit and push to `claude/sleepy-carson-eimvh4`.
4. Report what to set up in Vercel (Upstash Redis integration and its env vars).
