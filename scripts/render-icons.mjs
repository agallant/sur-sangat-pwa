// Renders scripts/icon.svg to the PNG icons in public/icons. Run by hand after changing the
// artwork; the PNGs are committed, so neither the build nor CI runs this.
//
//   npx playwright install chromium   # once, and again after each Playwright upgrade (the package is a dev dependency)
//   node scripts/render-icons.mjs
import { readFileSync, copyFileSync } from 'node:fs';
import { chromium } from 'playwright';

const svg = readFileSync(new URL('./icon.svg', import.meta.url), 'utf8');
const out = new URL('../public/icons/', import.meta.url);
const targets = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512],
  ['apple-touch-icon.png', 180],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`,
  );
  await page.screenshot({ path: new URL(name, out).pathname, omitBackground: false });
}
await browser.close();
copyFileSync(new URL('./icon.svg', import.meta.url), new URL('favicon.svg', out));
console.info('Icons written to public/icons/');
