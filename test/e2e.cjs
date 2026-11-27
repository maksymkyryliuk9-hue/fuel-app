// End-to-end check in a phone-sized Chromium. Run the local server first:
//   npm run build && NODE_USE_ENV_PROXY=1 node scripts/serve.js 8787
//   node test/e2e.cjs [outDir]
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const BASE = process.env.BASE || 'http://localhost:8787';
const OUT = path.resolve(process.argv[2] || 'e2e-out');
fs.mkdirSync(OUT, { recursive: true });
const results = {};
const check = (name, ok, detail = '') => (results[name] = ok ? 'pass' : 'FAIL ' + detail);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  // Photo analysis is mocked here (no API key in this container); the real function is unit-tested.
  await page.route('**/api/analyze', (r) =>
    r.fulfill({
      json: {
        title: 'Chicken, rice & broccoli',
        confidence: 0.84,
        items: [
          { name: 'Chicken breast', grams: 150, kcal: 248, protein: 46, carbs: 0, fat: 5.4 },
          { name: 'Basmati rice', grams: 180, kcal: 234, protein: 4.9, carbs: 51, fat: 0.5 },
          { name: 'Broccoli', grams: 80, kcal: 27, protein: 2.3, carbs: 2.2, fat: 0.3 }
        ],
        total: { kcal: 509, protein: 53.2, carbs: 53.2, fat: 6.2 },
        notes: 'Cooking oil is hard to see.'
      }
    })
  );

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/01-fuel-empty.png` });

  // --- catalogue: real Open Food Facts data through the local function ---
  await page.getByRole('button', { name: 'Add food', exact: false }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Breakfast', exact: true }).click();
  check('background inert while sheet open', await page.evaluate(() => document.querySelector('.app').inert === true && document.querySelector('nav').inert === true));
  await page.getByPlaceholder('Search Lidl IE').fill('skyr');
  await page.waitForSelector('.product', { timeout: 20000 });
  await page.screenshot({ path: `${OUT}/02-catalogue.png` });
  await page.locator('.prow').first().click();
  await page.getByRole('button', { name: /^Add · / }).click();
  check('catalogue add', await page.locator('.product.added').count() === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('escape closes sheet', (await page.locator('[role=dialog]').count()) === 0);

  // --- photo scan (mocked model) ---
  await page.getByRole('button', { name: 'Log food' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Lunch', exact: true }).click();
  await page.locator('input[type=file][accept="image/*"]:not([capture])').setInputFiles(path.resolve(__dirname, '../public/icons/icon-512.png'));
  await page.waitForSelector('text=Chicken, rice & broccoli', { timeout: 10000 });
  await page.screenshot({ path: `${OUT}/03-scan-result.png` });
  await page.getByRole('button', { name: 'Add to log' }).click();
  await page.waitForTimeout(600);

  // --- quick add ---
  await page.getByRole('button', { name: 'Log food' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Quick add' }).click();
  await page.getByRole('button', { name: 'Snacks', exact: true }).click();
  await page.getByPlaceholder('e.g. Chicken wrap').fill('Protein bar');
  await page.getByLabel('Protein (g)').fill('20');
  await page.getByLabel('Carbs (g)').fill('22');
  await page.getByLabel('Fat (g)').fill('7');
  await page.getByRole('button', { name: 'Add to log' }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/04-fuel-logged.png`, fullPage: true });
  check('three items on board', (await page.locator('.food').count()) === 3, String(await page.locator('.food').count()));

  // --- portion edit: draft, then save ---
  await page.locator('.food').first().getByRole('button', { name: 'Edit portion' }).click();
  await page.waitForTimeout(500);
  check('focus moves into editor', (await page.evaluate(() => document.activeElement?.id)) === 'ed-input');
  await page.screenshot({ path: `${OUT}/05-edit-portion.png` });
  await page.getByRole('button', { name: /^Increase/ }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(500);

  // --- week chart ---
  await page.getByRole('button', { name: 'Weekly chart' }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/06-week.png` });
  await page.getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(500);

  // --- scoped updates: count DOM mutations during a tab switch and a target change ---
  const watch = () =>
    page.evaluate(() => {
      window.__muts = [];
      window.__mo?.disconnect();
      window.__mo = new MutationObserver((list) => {
        for (const m of list) {
          const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
          window.__muts.push({ type: m.type, added: m.addedNodes.length, removed: m.removedNodes.length, where: (el?.closest('[class]')?.className || '').toString().split(' ')[0] });
        }
      });
      window.__mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    });
  const report = () => page.evaluate(() => {
    window.__mo.disconnect();
    const m = window.__muts;
    return { records: m.length, nodesAdded: m.reduce((s, x) => s + x.added, 0), nodesRemoved: m.reduce((s, x) => s + x.removed, 0), types: [...new Set(m.map((x) => x.type))], places: [...new Set(m.map((x) => x.where))].slice(0, 20) };
  });

  await page.getByRole('button', { name: 'Stats', exact: true }).click();
  await page.waitForTimeout(1600);
  await page.getByRole('button', { name: 'Fuel', exact: true }).click();
  await page.waitForTimeout(300);
  await watch();
  await page.getByRole('button', { name: 'Stats', exact: true }).click();
  await page.waitForTimeout(400);
  results.mutations_tabSwitchRevisit = await report();

  await watch();
  await page.getByRole('button', { name: '−500' }).click();
  await page.waitForTimeout(1200);
  results.mutations_modeChange = await report();

  await page.screenshot({ path: `${OUT}/07-stats-burn.png`, fullPage: true });
  await page.getByRole('button', { name: 'Show day breakdown' }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/08-stats-burn-open.png`, fullPage: true });

  // --- editor: typing, validation, discard, save ---
  await page.getByRole('tab', { name: 'Body & FFMI' }).click();
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${OUT}/09-stats-body.png`, fullPage: true });
  await page.getByRole('button', { name: 'Edit: Weight' }).click();
  await page.waitForTimeout(500);
  await page.keyboard.type('9');
  check('invalid value blocks save', await page.getByRole('button', { name: 'Save' }).isDisabled());
  await page.keyboard.type('2');
  await page.screenshot({ path: `${OUT}/10-edit-weight.png` });
  const saveOnTop = await page.evaluate(() => {
    const s = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save');
    const r = s.getBoundingClientRect();
    return s.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  check('save button not covered', saveOnTop);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(800);
  check('focus returns to opener', (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Edit: Weight');

  // --- trends with a weigh-in ---
  await page.getByRole('button', { name: 'Trends', exact: true }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/11-trends.png`, fullPage: true });

  // --- settings + Russian ---
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${OUT}/12-settings.png`, fullPage: true });
  await page.getByRole('button', { name: 'Русский' }).click();
  await page.waitForTimeout(400);
  const ru = {};
  for (const [tab, file] of [['Питание', '13-ru-fuel'], ['Тело', '14-ru-stats'], ['Динамика', '15-ru-trends'], ['Настройки', '16-ru-settings']]) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    await page.waitForTimeout(1300);
    await page.screenshot({ path: `${OUT}/${file}.png`, fullPage: true });
    ru[tab] = await page.evaluate(() => {
      const txt = document.querySelector('.screen:not([hidden])').innerText;
      return { rawKeys: (txt.match(/\b[a-z]+\.[a-z][a-zA-Z.]+\b/g) || []).slice(0, 5), latinWords: (txt.match(/\b[A-Za-z]{4,}\b/g) || []).filter((w) => !/^(FFMI|Oswald|Manrope|Inter|SF|Pro|Sans|DM|Archivo|English|Lidl|Tesco|Dunnes|Aldi|SuperValu|Vercel|APP_ACCESS_CODE|Pulse)$/i.test(w)).slice(0, 8) };
    });
  }
  results.russian = ru;
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByRole('button', { name: 'English' }).click();

  // --- measurements across tabs: tap targets, contrast, tiny text, overflow ---
  results.measure = {};
  for (const tab of ['Fuel', 'Stats', 'Trends', 'Settings']) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    await page.waitForTimeout(900);
    results.measure[tab] = await page.evaluate(() => {
      const out = { small: [], lowContrast: [], tiny: [], overflowX: document.documentElement.scrollWidth > innerWidth };
      const lum = (c) => { const m = c.match(/[\d.]+/g).map(Number); const [r, g, b] = m.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return { L: 0.2126 * r + 0.7152 * g + 0.0722 * b, a: m[3] === undefined ? 1 : m[3] }; };
      const bgOf = (el) => { while (el) { const c = getComputedStyle(el).backgroundColor; if (lum(c).a > 0.5) return c; el = el.parentElement; } return 'rgb(11,11,12)'; };
      const scope = document.querySelector('.screen:not([hidden])');
      [...scope.querySelectorAll('button, input'), ...document.querySelectorAll('nav button')].forEach((el) => { const r = el.getBoundingClientRect(); if (r.width && r.height && (r.width < 44 || r.height < 44) && el.tabIndex !== -1) out.small.push(`"${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`); });
      const seen = new Set();
      scope.querySelectorAll('span, p, h1, h2, h3, button, label, b').forEach((el) => {
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return;
        const cs = getComputedStyle(el);
        if (cs.webkitTextFillColor === 'rgba(0, 0, 0, 0)') return;
        const fs = parseFloat(cs.fontSize);
        if (fs < 11) out.tiny.push(`"${el.textContent.trim().slice(0, 16)}" ${fs}px`);
        if (el.closest('[aria-pressed="true"],[aria-selected="true"]') && el.closest('.seg')) return; // text on the sliding pill
        const fg = lum(cs.color), bg = lum(bgOf(el));
        const cr = (Math.max(fg.L, bg.L) + 0.05) / (Math.min(fg.L, bg.L) + 0.05);
        const need = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700) ? 3 : 4.5;
        const key = el.textContent.trim().slice(0, 20);
        if (cr < need && !seen.has(key)) { seen.add(key); out.lowContrast.push(`"${key}" ${cr.toFixed(2)} @${fs}px`); }
      });
      return out;
    });
  }

  // --- narrow and wide phones ---
  for (const w of [320, 430]) {
    await page.setViewportSize({ width: w, height: 844 });
    results['overflow_' + w] = {};
    for (const tab of ['Fuel', 'Stats', 'Trends', 'Settings']) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      await page.waitForTimeout(500);
      results['overflow_' + w][tab] = await page.evaluate((W) => document.documentElement.scrollWidth > W, w);
      if (w === 320) await page.screenshot({ path: `${OUT}/17-320-${tab.toLowerCase()}.png` });
    }
  }

  // --- persistence: reload keeps data ---
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  check('data survives reload', (await page.locator('.food').count()) === 3);

  results.pageErrors = errors.slice(0, 5);
  console.log(JSON.stringify(results, null, 1));
  await browser.close();
})();
