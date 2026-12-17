import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUrl, launch, openApp } from './browser';

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

let browser: Browser;
beforeAll(async () => {
  browser = await launch();
});
afterAll(async () => {
  await browser?.close();
});

/** The master output level from the diagnostics in Settings, in dBFS (-Infinity when silent). */
async function outputLevel(page: Page): Promise<number> {
  await page.evaluate(() => (location.hash = '#settings'));
  const dd = page.locator('dt:has-text("Output level") + dd');
  await dd.waitFor();
  await page.waitForTimeout(1200); // the diagnostics refresh once a second
  const text = (await dd.textContent()) ?? '';
  await page.evaluate(() => (location.hash = ''));
  await page.locator('#master-title').waitFor();
  const m = /(-?\d+) dBFS/.exec(text);
  return m ? Number(m[1]) : -Infinity;
}

describe('playback', () => {
  it('plays the tanpura and tabla together, and is silent after Stop all', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await page.getByRole('button', { name: 'Play tabla' }).click();
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    const level = await outputLevel(page);
    expect(level).toBeGreaterThan(-40);
    expect(level).toBeLessThan(0);

    await page.getByRole('button', { name: 'Stop all' }).click();
    await page.waitForTimeout(2500); // let the strings ring out
    expect(await outputLevel(page)).toBeLessThan(-70);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('lights the current matra while the tabla plays', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    await page.getByRole('button', { name: 'Play tabla' }).click();
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    await expect.poll(() => page.locator('.matra.is-current').count(), { timeout: 5000 }).toBe(1);
    const first = await page.locator('.beats__counter').textContent();
    await page.waitForTimeout(1100); // more than one matra at the default tempo
    expect(await page.locator('.beats__counter').textContent()).not.toBe(first);
    await page.getByRole('button', { name: 'Stop tabla' }).click();
    await expect.poll(() => page.locator('.matra.is-current').count()).toBe(0);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('answers keyboard shortcuts', async () => {
    const { page, errors } = await openApp(browser, { viewport: { width: 1280, height: 800 } });
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('2');
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    const tempo = page.getByRole('slider', { name: /tempo/i }).first();
    const before = Number(await tempo.inputValue());
    await page.keyboard.press(']');
    await page.keyboard.press('}');
    await expect.poll(async () => Number(await tempo.inputValue())).toBe(before + 11);
    // Inside an open menu, Escape closes the menu and leaves the tabla playing.
    const menu = page.locator('details.more').first();
    await menu.locator('summary').click();
    expect(await menu.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
    await page.keyboard.press('Escape');
    expect(await menu.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('SUMMARY');
    expect(await page.getByRole('button', { name: 'Stop tabla' }).count()).toBe(1);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Play tabla' }).waitFor();
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('offline', () => {
  it('opens and plays with no network after the first visit', async () => {
    const context = await browser.newContext(PHONE);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(appUrl());
    // Wait until the service worker controls the page, so the shell is in the cache.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
      }
    });
    await context.setOffline(true);
    await page.reload();
    await page.locator('#master-title').waitFor();
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor({ timeout: 20_000 });
    expect(await page.locator('.badge--offline').count()).toBe(1);
    expect(errors).toEqual([]);
    await context.close();
  });
});
