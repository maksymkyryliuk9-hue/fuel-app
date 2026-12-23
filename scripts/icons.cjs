// Renders the app icon (lime flame on near-black) to PNG sizes with the preinstalled Chromium.
const { chromium } = require('playwright');
const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#0b0b0c"/>
<g transform="translate(${pad} ${pad}) scale(${(100 - 2 * pad) / 24})" fill="none" stroke="#c8f53c" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
<path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.8 1.3 2.8 2.5 3C11 9 11 6 12 3z"/></g></svg>`;
const out = [['icon-192.png', 192, 18], ['icon-512.png', 512, 18], ['apple-touch-icon.png', 180, 18], ['maskable-512.png', 512, 28]];
(async () => {
const b = await chromium.launch();
const p = await b.newPage();
for (const [name, size, pad] of out) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<html><body style="margin:0">${svg(pad).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await p.screenshot({ path: `public/icons/${name}`, omitBackground: false });
}

// iOS app: icon and launch image. Both are opaque, because Apple rejects icons with transparency.
const IOS = 'ios/App/App/Assets.xcassets';
await p.setViewportSize({ width: 1024, height: 1024 });
await p.setContent(`<html><body style="margin:0">${svg(18).replace('<svg ', '<svg width="1024" height="1024" ')}</body></html>`);
await p.screenshot({ path: `${IOS}/AppIcon.appiconset/AppIcon-512@2x.png` });
await p.setViewportSize({ width: 2732, height: 2732 });
await p.setContent(`<html><body style="margin:0;background:#0b0b0c;display:grid;place-items:center;height:100vh">${svg(18).replace('<svg ', '<svg width="640" height="640" ')}</body></html>`);
for (const n of ['', '-1', '-2']) await p.screenshot({ path: `${IOS}/Splash.imageset/splash-2732x2732${n}.png` });
await b.close();
console.log('icons ok');
})();
