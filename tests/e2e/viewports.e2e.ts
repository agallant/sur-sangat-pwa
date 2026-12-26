import { devices, type Browser, type BrowserContextOptions } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { horizontalOverflow, launch, openApp, smallTapTargets } from './browser';

/** Only the screen size, touch and pixel ratio of a device: every test runs in Chromium. */
function like(name: keyof typeof devices, landscape = false): BrowserContextOptions {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices[name]!;
  const size = landscape ? { width: viewport.height, height: viewport.width } : viewport;
  return { viewport: size, deviceScaleFactor, isMobile, hasTouch, userAgent };
}

const VIEWPORTS: [string, BrowserContextOptions][] = [
  ['small phone 360 × 740', { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }],
  ['Android phone (Pixel 7)', like('Pixel 7')],
  ['iPhone 14', like('iPhone 14')],
  ['iPhone 14, landscape', like('iPhone 14', true)],
  ['iPad (gen 7)', like('iPad (gen 7)')],
  ['iPad Pro 11, landscape', like('iPad Pro 11', true)],
  ['desktop 1440 × 900', { viewport: { width: 1440, height: 900 } }],
];

const SCREENS: [string, string][] = [
  ['studio', ''],
  ['settings', '#settings'],
  ['my thekas', '#thekas'],
  ['practice', '#practice'],
];

let browser: Browser;
beforeAll(async () => {
  browser = await launch();
});
afterAll(async () => {
  await browser?.close();
});

describe.each(VIEWPORTS)('%s', (_name, options) => {
  it.each(SCREENS)('the %s screen fits, with full-size tap targets and no errors', async (_screen, hash) => {
    const { page, errors } = await openApp(browser, options, hash);
    // Open every collapsed section, so its controls are measured too.
    const closed = page.locator('details:not([open]) > summary');
    for (let n = await closed.count(); n > 0; n = await closed.count()) await closed.first().click();
    expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
    expect(await smallTapTargets(page)).toEqual([]);
    expect(errors).toEqual([]);
    await page.context().close();
  });
});
