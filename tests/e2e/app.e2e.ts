import type { Browser, Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appUrl, horizontalOverflow, launch, openApp, smallTapTargets } from './browser';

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
  it('plays each instrument on its own, then both together, and is silent after Stop all', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    // Each alone first, so one instrument can't pass for the other on the shared master meter.
    for (const name of ['tanpura', 'tabla']) {
      await page.getByRole('button', { name: `Play ${name}` }).click();
      await page.getByRole('button', { name: `Stop ${name}` }).waitFor({ timeout: 20_000 });
      const alone = await outputLevel(page);
      expect(alone, `${name} alone`).toBeGreaterThan(-40);
      expect(alone, `${name} alone`).toBeLessThan(0);
      await page.getByRole('button', { name: `Stop ${name}` }).click();
      await page.getByRole('button', { name: `Play ${name}` }).waitFor();
      await page.waitForTimeout(2500); // let it ring out
      expect(await outputLevel(page), `after stopping the ${name}`).toBeLessThan(-70);
    }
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
    // Esc stops everything even with focus on an open section's toggle, and leaves the section open.
    const section = page.locator('details.more').first();
    await section.locator('summary').click();
    expect(await section.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Play tabla' }).waitFor();
    expect(await section.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('announcements', () => {
  it('speaks a repeated shortcut message again', async () => {
    const { page, errors } = await openApp(browser, { viewport: { width: 1280, height: 800 } });
    // Count what the live region is given to read: each time it gets non-empty text.
    await page.evaluate(() => {
      const region = document.querySelector('[role="status"][aria-live="polite"].visually-hidden')!;
      (window as unknown as { spoken: string[] }).spoken = [];
      new MutationObserver(() => {
        const text = region.textContent ?? '';
        if (text) (window as unknown as { spoken: string[] }).spoken.push(text);
      }).observe(region, { childList: true, characterData: true, subtree: true });
    });
    const spoken = () => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('m');
    await expect.poll(spoken).toEqual(['Muted']);
    // Unmute with the button, then mute with the key: the same message must be read again.
    await page.getByRole('button', { name: 'Muted', exact: true }).click();
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('m');
    await expect.poll(spoken).toEqual(['Muted', 'Muted']);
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

describe('tuning and screen', () => {
  it('retunes Sa when the concert pitch changes', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    await page.getByLabel('Pitch (Sa)').selectOption({ label: 'A3' });
    await expect.poll(() => page.locator('.pitch__hz').textContent()).toBe('220.0 Hz');
    await page.locator('.pitch__tuning summary').click();
    const a = page.getByRole('slider', { name: 'Concert pitch (A)' });
    await a.fill('432');
    await expect.poll(() => page.locator('.pitch__hz').textContent()).toBe('216.0 Hz');
    await page.getByRole('radio', { name: 'Equal-tempered' }).click();
    await expect.poll(() => page.locator('.pitch__tuning summary').textContent()).toContain('A = 432 Hz, equal');
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('keeps the screen on while playing and lets it sleep after', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    // Count the wake locks the page holds, through the real API.
    await page.evaluate(() => {
      const w = window as unknown as { __locks: number };
      w.__locks = 0;
      const request = navigator.wakeLock.request.bind(navigator.wakeLock);
      navigator.wakeLock.request = async (type) => {
        const s = await request(type);
        w.__locks += 1;
        s.addEventListener('release', () => (w.__locks -= 1));
        return s;
      };
    });
    const locks = () => page.evaluate(() => (window as unknown as { __locks: number }).__locks);
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor({ timeout: 20_000 });
    await expect.poll(locks).toBe(1);
    await page.getByRole('button', { name: 'Stop tanpura' }).click();
    await expect.poll(locks).toBe(0);

    await page.evaluate(() => (location.hash = '#settings'));
    const keepOn = page.getByRole('switch', { name: /Keep the screen on/ });
    await expect.poll(() => keepOn.getAttribute('aria-checked')).toBe('true');
    await keepOn.click();
    await page.evaluate(() => (location.hash = ''));
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor({ timeout: 20_000 });
    await page.waitForTimeout(300);
    expect(await locks()).toBe(0);
    await page.getByRole('button', { name: 'Stop tanpura' }).click();
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('sharing', () => {
  const shared = { v: 1, t: { n: 'Friend’s Keherwa', tl: 'Keherwa', no: 'Dha^ Ge Na Ti | Na Ka Dhi Na', m: ['X', '0'], bpm: 150 } };
  const hash = '#share=' + Buffer.from(JSON.stringify(shared)).toString('base64url');

  it('asks before adding a shared theka, then plays it and shares it on with a link and QR code', async () => {
    const { page, errors } = await openApp(browser, PHONE, hash);
    await page.getByRole('heading', { name: 'A shared theka: Friend’s Keherwa' }).waitFor();
    await page.getByText('8 matras (4+4)').waitFor();
    // Nothing is added until asked.
    await page.getByRole('button', { name: 'Add to my thekas' }).click();
    await page.getByText('Added “Friend’s Keherwa” to your thekas.').waitFor();
    await page.getByRole('button', { name: 'Play it in the studio' }).click();
    await expect.poll(() => page.locator('#theka-select option:checked').textContent()).toContain('Friend’s Keherwa');
    await expect.poll(() => page.locator('.tempo__number').first().textContent()).toBe('150');

    await page.evaluate(() => (location.hash = '#thekas'));
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const link = await page.getByLabel('Link', { exact: true }).inputValue();
    expect(link.startsWith(appUrl() + '#share=')).toBe(true);
    await page.getByRole('img', { name: /QR code for the link/ }).waitFor();
    expect(await horizontalOverflow(page)).toBe(0);
    expect(await smallTapTargets(page)).toEqual([]);

    // The link it makes opens on another device and finds the copy already there on this one.
    await page.goto(link);
    await page.getByText('You already have this theka, as “Friend’s Keherwa”.').waitFor();
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('explains a damaged link instead of failing', async () => {
    const { page, errors } = await openApp(browser, PHONE, '#share=broken');
    await page.getByRole('heading', { name: 'This link can’t be used' }).waitFor();
    await page.getByText(/damaged or incomplete/).waitFor();
    expect(errors).toEqual([]);
    await page.context().close();
  });
});
