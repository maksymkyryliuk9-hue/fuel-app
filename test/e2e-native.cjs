// Runs the built app in Chromium behind a stand-in for the iPhone's native bridge, to check the iOS-only
// paths: files instead of localStorage, native camera, share sheet, haptics. It can't check the Swift side.
//   npm run build && node scripts/serve.js 8787
//   node test/e2e-native.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:8787';
const PHOTO = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '../public/icons/icon-192.png')).toString('base64');
const results = {};
const check = (name, ok, detail = '') => (results[name] = ok ? 'pass' : 'FAIL ' + detail);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const errors = [];
  const disk = {}; // the phone's files; outlives page reloads
  const calls = [];
  let shared = ''; // what the share sheet was given
  let cancelCamera = false;
  await ctx.exposeBinding('__native', (_, plugin, method, o = {}) => {
    calls.push(plugin + '.' + method);
    const key = o.directory + '/' + o.path;
    if (plugin === 'Filesystem') {
      if (method === 'readFile') return key in disk ? { ok: { data: disk[key] } } : { err: { code: 'OS-PLUG-FILE-0008', message: 'missing' } };
      if (method === 'writeFile') return (disk[key] = o.data), { ok: { uri: 'file:///' + key } };
      if (method === 'deleteFile') return delete disk[key], { ok: {} };
      if (method === 'rmdir') return Object.keys(disk).filter((k) => k.startsWith(key + '/')).forEach((k) => delete disk[k]), { ok: {} };
    }
    if (plugin === 'Camera') return cancelCamera ? { err: { code: 'OS-PLUG-CAMR-0006', message: 'cancelled' } } : { ok: method === 'takePhoto' ? { webPath: PHOTO } : { results: [{ webPath: PHOTO }] } };
    if (plugin === 'Share') shared = disk[o.files[0].replace('file:///', '')];
    return { ok: {} };
  });
  await ctx.addInitScript(() => {
    const plugins = { Filesystem: ['readFile', 'writeFile', 'deleteFile', 'rmdir'], Camera: ['takePhoto', 'chooseFromGallery'], Share: ['share'], Haptics: ['impact'], SplashScreen: ['hide'] };
    window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
    window.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => 'ios',
      PluginHeaders: Object.entries(plugins).map(([name, methods]) => ({ name, methods: methods.map((m) => ({ name: m, rtype: 'promise' })) })),
      nativePromise: async (plugin, method, options) => {
        const r = await window.__native(plugin, method, options);
        if (r.err) throw Object.assign(new Error(r.err.message), { code: r.err.code });
        return r.ok;
      }
    };
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/analyze', (r) => r.fulfill({ json: { title: 'Rice bowl', confidence: 0.8, items: [{ name: 'Rice', grams: 200, kcal: 260, protein: 5, carbs: 56, fat: 1 }], total: { kcal: 260, protein: 5, carbs: 56, fat: 1 }, notes: '' } }));

  // Something already in localStorage must carry over on first launch.
  await page.addInitScript(() => {
    if (sessionStorage.seeded) return;
    sessionStorage.seeded = '1';
    localStorage.setItem('fuel.v1', JSON.stringify({ v: 1, weights: [{ date: '2026-01-05', kg: 81 }] }));
  });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const saved = () => Object.entries(disk).filter(([k]) => k.startsWith('DOCUMENTS/')).map(([, v]) => JSON.parse(v)).sort((a, b) => b.seq - a.seq)[0];
  check('app mounts and hides the splash', (await page.locator('nav').count()) === 1 && calls.includes('SplashScreen.hide'));
  check('localStorage data moved to a file', saved()?.data.weights[0]?.kg === 81 && (await page.evaluate(() => localStorage.getItem('fuel.v1'))) === null);
  check('no service worker', (await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)) === 0);

  // Camera: cancel, then take a photo, then log it.
  await page.getByRole('button', { name: 'Log food' }).click();
  await page.getByRole('button', { name: /^Photo/ }).click();
  cancelCamera = true;
  await page.getByRole('button', { name: 'Take photo' }).click();
  await page.waitForTimeout(300);
  check('cancelling the camera shows no error', (await page.locator('.err').count()) === 0 && (await page.getByRole('button', { name: 'Take photo' }).isEnabled()));
  cancelCamera = false;
  await page.getByRole('button', { name: 'Take photo' }).click();
  await page.waitForSelector('text=Rice bowl', { timeout: 10000 });
  await page.getByRole('button', { name: 'Add to log' }).click();
  await page.waitForTimeout(800);
  check('native photo logged, with a tap', calls.includes('Camera.takePhoto') && calls.includes('Haptics.impact') && (await page.locator('.food').count()) === 1);

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  check('data survives a restart', (await page.locator('.food').count()) === 1);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.waitForTimeout(500);
  check('access code hidden', (await page.locator('input[type=password]').count()) === 0);
  await page.getByRole('button', { name: 'Export backup' }).click();
  await page.waitForTimeout(500);
  const cached = () => Object.keys(disk).filter((k) => k.startsWith('CACHE/'));
  check('export opens the share sheet', JSON.parse(shared || '{}').app === 'fuel-tracker');
  check('no backup copy left after sharing', cached().length === 0, cached().join());

  // A copy left by a crash mid-share goes at the next launch, and with "Erase all data".
  disk['CACHE/exports/old.json'] = '{}';
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  check('leftover copy removed at launch', cached().length === 0, cached().join());
  disk['CACHE/exports/old.json'] = '{}';
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Erase all data' }).click();
  await page.waitForTimeout(800);
  check('erase removes the log and any backup copy', cached().length === 0 && Object.keys(saved().data.days).length === 0 && saved().data.weights.length === 0, cached().join());

  // Files that can't be read are left alone, and the user is told.
  for (const k of Object.keys(disk)) disk[k] = 'damaged';
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  check('unreadable files: warned, not overwritten', (await page.getByText('could not be opened').isVisible()) && Object.values(disk).every((v) => v === 'damaged'));

  results.pageErrors = errors;
  console.log(JSON.stringify(results, null, 1));
  await browser.close();
  process.exitCode = errors.length || Object.values(results).some((v) => String(v).startsWith('FAIL')) ? 1 : 0;
})();
