# Fuel — calorie & macro tracker

A home-screen web app for iPhone and Android: calories and macros, body stats and FFMI, trends with weigh-in check-ins, AI photo analysis and Irish store catalogues. English and Russian.

## What's inside

| Tab | What it does |
|---|---|
| **Fuel** | Today's calories, protein, carbs and fat with a weekly chart under each; a board of Breakfast / Lunch / Snacks / Dinner; add food by photo, store catalogue or quick add; browse past days. |
| **Stats** | Two pages. *Burn & target*: weekly average burn, Mon–Sun plan, editable activity cards, per-day breakdown, Maintain / −250 / −500 targets. *Body & FFMI*: editable body cards, lean/fat mass, BMR, FFMI scale. |
| **Trends** | Weight, body fat and calories over 7D–1Y, weigh-in logging, the two-week calibration check-in (±150–200 kcal), and a log of plan changes. |
| **Settings** | Text size, body font, wide or condensed titles, label font, motion (auto/full/reduced), language, backup export/import, access code. |

Formulas follow the nutrition system reference: BMR = average of Mifflin-St Jeor and Katch-McArdle; steps at 52 kcal/1,000 (scaled by weight); porter work 350 kcal; lifting 220 kcal; total ÷ 0.9 for digestion. `src/lib/calc.test.js` checks every number in the reference tables.

## Data and privacy

Everything you log stays in the browser's storage on your phone; nothing is sent to a server except a meal photo when you scan one (to `/api/analyze`) and catalogue searches (to `/api/catalogue`). Use **Settings → Data → Export backup** before changing phones. Storage is behind a small adapter in `src/lib/store.svelte.js`, so a sync backend can be added later.

## Server functions (Vercel)

- `api/analyze.js`: sends the resized photo to Claude (`claude-opus-5-5`, structured JSON output, server-side refusal fallback) and returns items, grams, kcal and macros.
- `api/catalogue.js`: searches [Open Food Facts](https://world.openfoodfacts.org) for products sold at Lidl, Tesco, Dunnes, Aldi or SuperValu in Ireland (widening to the same store abroad when Irish listings are thin), then reads label nutrition per 100 g.

### Environment variables (Vercel → Project → Settings → Environment Variables)

| Name | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | for photo analysis | Your Anthropic API key. Without it, scanning shows "not set up yet". |
| `APP_ACCESS_CODE` (or `APP_ACCESS_KEY`) | recommended | Any passphrase. When set, the server functions reject requests without it, so nobody else can spend your API credit. Enter the same code in the app under Settings → Data. |

## Install on a phone

Open the deployed URL in Safari → Share → **Add to Home Screen** (Android: Chrome menu → Install app). It opens full-screen and works offline for everything except scanning and catalogue search.

## Develop

```bash
npm install
npm test            # formulas, translations, server functions
npm run build
node scripts/serve.js   # serves dist/ and api/ on http://localhost:8787
node test/e2e.cjs       # phone-sized browser run-through (needs the server above)
```

Built with Svelte 5 and Vite. Screens stay mounted and update only the values that change; count-ups write to their own text node and charts animate with CSS transforms.
