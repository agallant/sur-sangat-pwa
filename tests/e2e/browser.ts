import { chromium, webkit, type Browser, type BrowserContextOptions, type Page } from 'playwright';
import { inject } from 'vitest';

/** The preview's URL for the app, e.g. http://127.0.0.1:4173/sur-sangat-pwa/. */
export const appUrl = (): string => inject('baseUrl');

/** The engine under test: E2E_BROWSER=webkit runs Safari's engine, anything else Chromium. vitest.e2e.config.ts sets it from `--mode`. */
export const engine: 'chromium' | 'webkit' = process.env.E2E_BROWSER === 'webkit' ? 'webkit' : 'chromium';

/**
 * Starts the browser: the one Playwright installed (`npx playwright install chromium webkit`), or
 * for Chromium the one at CHROMIUM_PATH when set, for a machine whose browser was installed for
 * another Playwright version.
 *
 * Chromium runs as the full browser in its headless mode (the `chromium` channel), not Playwright's
 * stripped-down headless shell: the shell refuses some APIs a phone's Chrome grants, such as the
 * screen wake lock, so tests of those would fail for reasons no user meets.
 */
export async function launch(): Promise<Browser> {
  if (engine === 'webkit') return webkit.launch();
  const executablePath = process.env.CHROMIUM_PATH || undefined;
  return chromium.launch(executablePath ? { executablePath } : { channel: 'chromium' });
}

/** A page that records uncaught errors and console errors. */
export async function openApp(browser: Browser, options: BrowserContextOptions, hash = ''): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(appUrl() + hash);
  await page.locator('h1').first().waitFor();
  return { page, errors };
}

/** Elements wider than the viewport make the page scroll sideways. */
export function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** Visible buttons, links styled as buttons and form controls smaller than 44 × 44 CSS px. */
export function smallTapTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, a.btn, select, summary, [role="radio"], input[type="checkbox"]')) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || style.visibility === 'hidden') continue;
      // A visually hidden native input inside a bigger label: measure the label instead.
      const label = el.closest('label');
      const box = label && (r.width < 2 || r.height < 2) ? label.getBoundingClientRect() : r;
      if (box.width < 43.5 || box.height < 43.5) out.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30)}" ${Math.round(box.width)}×${Math.round(box.height)}`);
    }
    return out;
  });
}
