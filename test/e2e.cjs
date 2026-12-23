// End-to-end check in a phone-sized Chromium. Run the local server first:
//   npm run build && NODE_USE_ENV_PROXY=1 node scripts/serve.js 8787
//   node test/e2e.cjs [outDir]
// Without a connection to Open Food Facts, MOCK_CATALOGUE=1 answers food lookups from this file instead.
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
  const analyzeBodies = [];
  await page.route('**/api/analyze', (r) => {
    analyzeBodies.push(r.request().postDataJSON());
    return r.fulfill({
      json: {
        title: 'Chicken, rice & broccoli',
        confidence: 0.84,
        items: [
          { name: 'Chicken breast', grams: 150, kcal: 248, protein: 46, carbs: 0, fat: 5.4, matched: 'Lidl chicken ~150 g' },
          { name: 'Basmati rice', grams: 180, kcal: 234, protein: 4.9, carbs: 51, fat: 0.5 },
          { name: 'Broccoli', grams: 80, kcal: 27, protein: 2.3, carbs: 2.2, fat: 0.3 }
        ],
        total: { kcal: 509, protein: 53.2, carbs: 53.2, fat: 6.2 },
        notes: 'Cooking oil is hard to see.'
      }
    });
  });

  if (process.env.MOCK_CATALOGUE) {
    const product = (code, name, brand, kcal, p, c, f, servingG, liquid = false) => ({ code, name, brand, quantity: '', servingG, liquid, per100: { kcal, p, c, f } });
    const skyr = product('4056489000011', 'Skyr Natural', 'Milbona', 62, 11, 4, 0.2, 150);
    const cola = product('5449000000996', 'Coca-Cola', 'Coca-Cola', 42, 0, 10.6, 0, 330, true);
    await page.route('**/api/catalogue*', (r) => r.fulfill({ json: r.request().url().includes('barcode=') ? { product: cola } : { products: [skyr], broadened: false } }));
  }

  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/01-fuel-empty.png` });

  // --- hub ---
  const smallInDialog = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[role=dialog] button, [role=dialog] input')]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height && (r.width < 44 || r.height < 44) && el.tabIndex !== -1 && el.offsetParent; })
        .map((el) => `"${(el.getAttribute('aria-label') || el.textContent || el.placeholder || '').trim().slice(0, 20)}" ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`)
    );
  await page.getByRole('button', { name: 'Add food', exact: false }).first().click();
  await page.waitForTimeout(500);
  check('hub shows four ways in', (await page.locator('[role=dialog] .tile').count()) === 4);
  check('background inert while sheet open', await page.evaluate(() => document.querySelector('.app').inert === true && document.querySelector('nav').inert === true));
  check('no saved meals yet: hint shown', await page.getByText('Save a meal from your board').isVisible());
  results.hubSmallTargets = await smallInDialog();
  await page.screenshot({ path: `${OUT}/01b-hub.png` });

  // --- search: real Open Food Facts data through the local function ---
  await page.getByRole('button', { name: /^Search/ }).click();
  await page.waitForTimeout(300);
  check('focus moves into search', (await page.evaluate(() => document.activeElement?.type)) === 'search');
  await page.getByRole('button', { name: 'Breakfast', exact: true }).click();
  await page.getByPlaceholder('Search saved meals or Lidl IE').fill('skyr');
  await page.waitForSelector('.product', { timeout: 20000 });
  await page.screenshot({ path: `${OUT}/02-catalogue.png` });
  await page.locator('.prow').first().click();
  await page.getByRole('button', { name: /^Add · / }).click();
  check('catalogue add', await page.locator('.product.added').count() === 1);
  await page.getByRole('button', { name: 'All ways to log' }).click();
  await page.waitForTimeout(200);
  check('back returns to hub', (await page.locator('[role=dialog] .tile').count()) === 4);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('escape closes sheet', (await page.locator('[role=dialog]').count()) === 0);

  // --- photo scan (mocked model) ---
  await page.getByRole('button', { name: 'Log food' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^Photo/ }).click();
  await page.getByRole('button', { name: 'Lunch', exact: true }).click();
  await page.getByRole('button', { name: 'Tesco IE', exact: true }).click();
  await page.locator('input[type=file][accept="image/*"]:not([capture])').setInputFiles(path.resolve(__dirname, '../public/icons/icon-512.png'));
  await page.waitForSelector('text=Chicken, rice & broccoli', { timeout: 10000 });
  await page.screenshot({ path: `${OUT}/03-scan-result.png` });
  const firstScan = analyzeBodies.at(-1) || {};
  check('photo scan sends the shop and food memory', firstScan.store === 'tesco' && Array.isArray(firstScan.memory?.usual) && firstScan.memory.usual.length > 0, JSON.stringify({ store: firstScan.store, usual: firstScan.memory?.usual?.length }));
  check('photo scan shows matched usual product', (await page.locator('.matched').count()) === 1);
  await page.getByRole('button', { name: 'Clarify', exact: true }).click();
  await page.getByRole('textbox', { name: 'What was actually in it?' }).fill('Lidl chicken 200 g');
  await page.getByRole('button', { name: 'Update estimate' }).click();
  await page.waitForSelector('text=Your note:', { timeout: 10000 });
  check('clarify re-reads the photo with the note', analyzeBodies.at(-1)?.clarify === 'Lidl chicken 200 g' && Array.isArray(analyzeBodies.at(-1)?.previous?.items));
  await page.getByRole('button', { name: 'Add to log' }).click();
  await page.waitForTimeout(600);

  // --- quick add ---
  await page.getByRole('button', { name: 'Log food' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /^Quick add/ }).click();
  await page.getByRole('button', { name: 'Snacks', exact: true }).click();
  await page.getByPlaceholder('e.g. Chicken wrap').fill('Protein bar');
  await page.getByLabel('Protein (g)').fill('20');
  await page.getByLabel('Carbs (g)').fill('22');
  await page.getByLabel('Fat (g)').fill('7');
  await page.getByRole('button', { name: 'Add to log' }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/04-fuel-logged.png`, fullPage: true });
  check('three items on board', (await page.locator('.food').count()) === 3, String(await page.locator('.food').count()));

  // --- barcode: no camera in headless Chromium, so the photo and typed fallbacks carry the flow ---
  await page.getByRole('button', { name: 'Log food' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /^Barcode/ }).click();
  await page.getByRole('button', { name: 'Snacks', exact: true }).click();
  await page.waitForTimeout(1500);
  results.barcodeCameraStatus = (await page.locator('.status').first().innerText()).trim();
  await page.screenshot({ path: `${OUT}/04b-barcode.png` });
  await page.locator('.fallbacks input[type=file]').setInputFiles(path.resolve(__dirname, 'fixtures/ean13-5449000000996.png'));
  await page.waitForSelector('.found', { timeout: 25000 });
  check('barcode read from photo and found', (await page.locator('.found .tag.outline').innerText()).trim() === '5449000000996');
  await page.screenshot({ path: `${OUT}/04c-barcode-found.png` });
  await page.locator('.found').getByRole('button', { name: /^Add · / }).click();
  await page.waitForTimeout(300);
  check('barcode add', await page.locator('.found.added').count() === 1);
  await page.getByRole('button', { name: 'Scan another' }).click();
  await page.waitForTimeout(800);
  await page.locator('#bc-number').fill('5449000000997');
  await page.getByRole('button', { name: 'Find' }).click();
  check('invalid typed barcode explained', await page.getByText('isn’t a valid barcode').isVisible());
  await page.locator('#bc-number').fill('5449000000996');
  await page.getByRole('button', { name: 'Find' }).click();
  await page.waitForSelector('.found', { timeout: 20000 });
  check('typed barcode found', await page.locator('.found').isVisible());
  results.barcodeSmallTargets = await smallInDialog();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('four items after barcode', (await page.locator('.food').count()) === 4, String(await page.locator('.food').count()));

  // --- save a meal from the board, then log it elsewhere in one tap ---
  await page.getByRole('button', { name: 'Save Lunch as a meal' }).click();
  await page.waitForTimeout(400);
  await page.locator('#save-name').fill('Post-gym bowl');
  await page.screenshot({ path: `${OUT}/04d-save-meal.png` });
  await page.getByRole('button', { name: 'Save meal', exact: true }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Log food' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Dinner', exact: true }).click();
  check('saved meal on hub', await page.getByRole('button', { name: 'Log Post-gym bowl' }).isVisible());
  await page.screenshot({ path: `${OUT}/04e-hub-saved.png` });
  await page.getByRole('button', { name: 'Log Post-gym bowl' }).click();
  await page.waitForTimeout(800);
  check('saved meal logged to dinner', (await page.locator('[aria-label="Dinner"] .food').count()) === 1, String(await page.locator('[aria-label="Dinner"] .food').count()));

  // --- repeat yesterday: log breakfast on the previous day, come back, repeat it ---
  await page.getByRole('button', { name: 'Previous day' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Add food to Breakfast' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /^Quick add/ }).click();
  await page.getByPlaceholder('e.g. Chicken wrap').fill('Porridge');
  await page.getByLabel('Protein (g)').fill('30');
  await page.getByLabel('Carbs (g)').fill('60');
  await page.getByLabel('Fat (g)').fill('8');
  await page.getByRole('button', { name: 'Add to log' }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Next day' }).click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Add food to Breakfast' }).click();
  await page.waitForTimeout(300);
  check('repeat offered', await page.getByRole('button', { name: /Repeat yesterday’s Breakfast/ }).isVisible());
  await page.getByRole('button', { name: /Repeat yesterday’s Breakfast/ }).click();
  await page.waitForTimeout(800);
  const finalCount = await page.locator('.food').count();
  check('repeat adds yesterday’s breakfast', finalCount === 6, String(finalCount));

  // --- portion edit: draft, then save ---
  await page.locator('.food').first().getByRole('button', { name: /^Edit: / }).click();
  await page.waitForTimeout(500);
  check('focus moves into editor', (await page.evaluate(() => document.activeElement?.id)) === 'ed-input');
  await page.screenshot({ path: `${OUT}/05-edit-portion.png` });
  await page.getByRole('button', { name: /^Increase/ }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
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
  // --- a target of your own ---
  const target = page.getByRole('dialog', { name: 'Your own target' });
  await page.getByRole('button', { name: 'Set your own target' }).click();
  await page.waitForTimeout(600);
  await target.getByRole('button', { name: 'Surplus', exact: true }).click();
  await target.getByRole('button', { name: '100', exact: true }).click();
  check('100 kcal surplus is maingaining', (await target.innerText()).toLowerCase().includes('maingaining'));
  await page.screenshot({ path: `${OUT}/07b-target-surplus.png` });
  await target.getByRole('button', { name: 'Deficit', exact: true }).click();
  await target.getByRole('textbox', { name: /^Deficit/ }).fill('700');
  check('over 20% is an aggressive cut', (await target.innerText()).toLowerCase().includes('aggressive cut'));
  await target.getByRole('textbox', { name: 'Protein' }).fill('900');
  check('macros over the target cannot be saved', await target.getByRole('button', { name: 'Save' }).isDisabled());
  await target.getByRole('textbox', { name: 'Protein' }).fill('190');
  await target.getByRole('textbox', { name: 'Fat' }).fill('60');
  results.smallTargetSheet = await smallInDialog();
  await page.screenshot({ path: `${OUT}/07c-target-deficit.png` });
  await target.getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(1200);
  const custom = await page.evaluate(() => JSON.parse(localStorage.getItem('fuel.v1')).profile);
  check('own target saved', custom.mode === 'custom' && custom.custom.delta === -700 && custom.custom.protein === 190 && custom.custom.fat === 60, JSON.stringify(custom));
  await page.getByRole('button', { name: 'Edit your own target' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/07d-target-bar.png` });
  await page.getByRole('button', { name: '−500' }).click();
  await page.getByRole('button', { name: 'Show day breakdown' }).click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/08-stats-burn-open.png`, fullPage: true });

  // --- editor: typing, validation, discard, save ---
  await page.getByRole('tab', { name: 'Body & FFMI' }).click();
  await page.waitForTimeout(1400);
  check('FFMI rating on the scale', (await page.locator('.scale .band').innerText()).toLowerCase() === 'above average');
  await page.screenshot({ path: `${OUT}/09-stats-body.png`, fullPage: true });
  await page.getByRole('button', { name: 'Edit: Weight' }).click();
  await page.waitForTimeout(500);
  await page.keyboard.type('9');
  check('invalid value blocks save', await page.getByRole('button', { name: 'Save', exact: true }).isDisabled());
  await page.keyboard.type('2');
  await page.screenshot({ path: `${OUT}/10-edit-weight.png` });
  const saveOnTop = await page.evaluate(() => {
    const s = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save');
    const r = s.getBoundingClientRect();
    return s.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  check('save button not covered', saveOnTop);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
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
  const readPolicy = async (row, file) => {
    await page.getByRole('button', { name: row }).click();
    await page.waitForTimeout(600);
    const text = await page.getByRole('dialog', { name: row }).innerText();
    await page.screenshot({ path: `${OUT}/${file}.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    return text;
  };
  const policyEn = await readPolicy('How we handle your data', '12b-policy');
  check('data policy in English', /Anthropic/.test(policyEn) && /up to 30 usual products/.test(policyEn) && /write to us at 38 /.test(policyEn) && !/policy\.\w|\{\w+\}/.test(policyEn));
  await page.getByRole('button', { name: 'Русский' }).click();
  await page.waitForTimeout(400);
  const policyRu = await readPolicy('Как мы обращаемся с вашими данными', '12c-ru-policy');
  check('data policy in Russian', /Anthropic/.test(policyRu) && /не больше 30/.test(policyRu) && /по адресу: 38 /.test(policyRu) && !/policy\.\w|\{\w+\}/.test(policyRu));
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
  check('data survives reload', (await page.locator('.food').count()) === finalCount);

  results.pageErrors = errors.slice(0, 5);
  console.log(JSON.stringify(results, null, 1));
  await browser.close();
})();
