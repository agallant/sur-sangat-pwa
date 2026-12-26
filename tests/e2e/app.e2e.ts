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
    // The 4-module light margin the QR standard asks for, so cameras find the code on the dark panel.
    const qr = await page.locator('.share__qr path').evaluate((path) => {
      const svg = path.closest('svg');
      const size = Number((svg?.getAttribute('viewBox') ?? '').split(' ')[2]);
      const moves = [...(path.getAttribute('d') ?? '').matchAll(/M(\d+) (\d+)/g)];
      const xs = moves.map((m) => Number(m[1]));
      const ys = moves.map((m) => Number(m[2]));
      // The light square behind the code, covering the whole viewBox, margin included.
      const rect = svg?.querySelector('rect');
      const style = rect && getComputedStyle(rect);
      const background = rect
        ? {
            fill: rect.getAttribute('fill'),
            box: [rect.x.baseVal.value, rect.y.baseVal.value, rect.width.baseVal.value, rect.height.baseVal.value],
            shown: style!.display !== 'none' && style!.visibility === 'visible' && Number(style!.opacity) === 1 && Number(style!.fillOpacity) === 1,
            // Painted first, under the modules.
            under: Boolean(rect.compareDocumentPosition(path) & Node.DOCUMENT_POSITION_FOLLOWING),
          }
        : null;
      return { size, modules: xs.length, background, margins: [Math.min(...xs), Math.min(...ys), size - 1 - Math.max(...xs), size - 1 - Math.max(...ys)] };
    });
    expect(qr.modules).toBeGreaterThan(0);
    expect(qr.background).toEqual({ fill: '#fff', box: [0, 0, qr.size, qr.size], shown: true, under: true });
    expect(Math.min(...qr.margins)).toBeGreaterThanOrEqual(4);
    expect(await horizontalOverflow(page)).toBe(0);
    expect(await smallTapTargets(page)).toEqual([]);

    // The link it makes opens on another device and finds the copy already there on this one.
    await page.goto(link);
    await page.getByText('You already have this theka, as “Friend’s Keherwa”.').waitFor();
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('shows each link it is given afresh, even one opened while another is on screen', async () => {
    const { page, errors } = await openApp(browser, PHONE, hash);
    await page.getByRole('button', { name: 'Add to my thekas' }).click();
    await page.getByText('Added “Friend’s Keherwa” to your thekas.').waitFor();
    // A second link, with a long unbroken name, opened without leaving the screen.
    const long = 'Ekdumlambanaamjismeinkoijagahnahinhaiyar' // 40 letters, the most a name may have;
    const other = { v: 1, t: { ...shared.t, n: long, no: 'Dha Dhin Dhin Dha | Dha Tin Tin Ta', bpm: 120 } };
    await page.evaluate((h) => (location.hash = h), '#share=' + Buffer.from(JSON.stringify(other)).toString('base64url'));
    await page.getByRole('heading', { name: `A shared theka: ${long}` }).waitFor();
    // It needs its own confirmation: nothing carries over from the first link.
    expect(await page.getByText('Added “Friend’s Keherwa”').count()).toBe(0);
    await page.getByRole('button', { name: 'Add to my thekas' }).click();
    await page.getByText(`Added “${long}” to your thekas.`).waitFor();
    expect(await horizontalOverflow(page)).toBe(0);
    // Its share panel fits a phone too.
    await page.evaluate(() => (location.hash = '#thekas'));
    await page.getByRole('button', { name: 'Share', exact: true }).last().click();
    await page.getByRole('img', { name: /QR code for the link/ }).waitFor();
    expect(await horizontalOverflow(page)).toBe(0);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('never reports a copy of an old link as a copy of the new one', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    // A clipboard that holds each copy until the test lets it finish.
    await page.evaluate(() => {
      const w = window as unknown as { finishCopy?: () => void };
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => new Promise<void>((done) => (w.finishCopy = done)) },
      });
    });
    await page.locator('#preset-name').fill('Riyaz');
    await page.getByRole('button', { name: 'Save current as preset' }).click();
    await page.getByText('Edit Riyaz').click();
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const before = await page.getByLabel('Link', { exact: true }).inputValue();
    await page.getByRole('button', { name: 'Copy link' }).click();
    // The preset changes while that copy is under way: its link changes.
    await page.locator('#theka-select').selectOption({ value: 't60' });
    await page.getByRole('button', { name: 'Save current here' }).click();
    await expect.poll(() => page.getByLabel('Link', { exact: true }).inputValue()).not.toBe(before);
    await page.evaluate(() => (window as unknown as { finishCopy: () => void }).finishCopy());
    await page.waitForTimeout(200);
    expect(await page.getByText('Link copied.').count()).toBe(0);
    // Copying the new link does say so.
    await page.getByRole('button', { name: 'Copy link' }).click();
    await page.evaluate(() => (window as unknown as { finishCopy: () => void }).finishCopy());
    await page.getByText('Link copied.').waitFor();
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

describe('Carnatic talas', () => {
  it('plays Adi tala on the mridangam and shows its angas and hand gestures', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    await page.locator('#theka-select').selectOption({ value: 'c01' });
    await expect.poll(() => page.locator('.theka-info').first().textContent()).toContain('8 aksharas (4+2+2) · mridangam');
    await expect.poll(() => page.locator('.vibhag__marker--anga').allTextContents()).toEqual(['Sam · Laghu (4)', 'Drutam', 'Drutam']);
    expect(await page.locator('.matra__kriya .visually-hidden').allTextContents()).toEqual([
      'clap',
      'little finger',
      'ring finger',
      'middle finger',
      'clap',
      'wave',
      'clap',
      'wave',
    ]);
    await page.getByRole('button', { name: 'Play tabla' }).click();
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    expect(await outputLevel(page)).toBeGreaterThan(-40);
    await page.getByRole('button', { name: 'Stop tabla' }).click();
    await page.screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/carnatic.png` : undefined });
    // A tala can't seed one of your own thekas (they play on the tabla): the screen says so.
    await page.goto(page.url().split('#')[0] + '#thekas');
    await expect.poll(() => page.getByText("a Carnatic tala can't be used as a starting point yet").count()).toBe(1);
    expect(await page.getByRole('button', { name: /^Start from/ }).count()).toBe(0);
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('lehra', () => {
  it('plays a practice melody with a theka of the same length, even with the drums silent', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    await page.locator('#theka-select').selectOption({ value: 't60' }); // 8 matras
    const lehra = page.getByLabel('Lehra', { exact: true });
    await lehra.selectOption({ label: 'Bhupali · 8' });
    await expect.poll(() => page.locator('.lehra .tag').textContent()).toBe('Practice melody');
    // Silence both drums, so whatever reaches the meter is the lehra.
    await page.getByText('Drums and tuning').click();
    await page.getByRole('slider', { name: 'Dayan (right drum) level' }).fill('0');
    await page.getByRole('slider', { name: 'Bayan (left drum) level' }).fill('0');
    await page.getByRole('button', { name: 'Play tabla' }).click();
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    expect(await outputLevel(page)).toBeGreaterThan(-45);
    await page.getByRole('button', { name: 'Stop tabla' }).click();
    await page.waitForTimeout(800);
    expect(await outputLevel(page)).toBeLessThan(-70);

    // A theka of another length: the lehra says it is silent rather than playing out of cycle.
    await page.locator('#theka-select').selectOption({ value: 't00' });
    await expect.poll(() => page.locator('.lehra .note').first().textContent()).toContain('silent with this 16-matra theka');
    // The picker shows the silent melody, not "Off", so choosing Off really clears it: back on
    // an 8-matra theka it stays off.
    await expect.poll(() => lehra.inputValue()).toBe('l8-bhupali');
    await lehra.selectOption({ value: 'off' });
    await page.locator('#theka-select').selectOption({ value: 't60' });
    await expect.poll(() => lehra.inputValue()).toBe('off');
    expect(await page.locator('.lehra .tag').count()).toBe(0);
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('practice tools', () => {
  it('sets the tempo from taps', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    const tap = page.getByRole('button', { name: 'Tap tempo' });
    for (let i = 0; i < 5; i++) {
      await tap.dispatchEvent('pointerdown', { button: 0, isPrimary: true, pointerType: 'touch' });
      await page.waitForTimeout(500);
    }
    const tempo = Number(await page.locator('.tempo__number').first().textContent());
    // Five taps half a second apart: 120, give or take the browser's timer jitter.
    expect(tempo).toBeGreaterThan(108);
    expect(tempo).toBeLessThan(132);
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('counts one tap per press, from touch, mouse, keyboard or a click alone, and nothing else', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    const tap = page.getByRole('button', { name: 'Tap tempo' });
    const hint = page.locator('.tempo__tap .note');
    // A second finger and a right-click don't count.
    await tap.dispatchEvent('pointerdown', { button: 0, isPrimary: false, pointerType: 'touch' });
    await tap.dispatchEvent('pointerdown', { button: 2, isPrimary: true, pointerType: 'mouse' });
    expect(await hint.textContent()).toBe('Tap on the beat a few times');
    // A real mouse click is one tap (its pointerdown), not two.
    await tap.click();
    await expect.poll(() => hint.textContent()).toBe('Keep tapping on the beat');
    // Holding Enter repeats keydown: still one tap per press. 0.5 s later, a second press: 120.
    await page.waitForTimeout(500);
    await tap.focus();
    await page.keyboard.down('Enter');
    for (let i = 0; i < 5; i++) await tap.dispatchEvent('keydown', { key: 'Enter', repeat: true, bubbles: true });
    await page.keyboard.up('Enter');
    await expect.poll(async () => Number((await hint.textContent())!.replace(/\D/g, ''))).toBeGreaterThan(100);
    expect(Number((await hint.textContent())!.replace(/\D/g, ''))).toBeLessThan(140);
    // A click with no press behind it (assistive input) counts as a tap. After a pause longer than
    // the tap reset, that tap starts a new sequence, so the hint changes whatever the timing.
    await page.waitForTimeout(2700);
    expect(await hint.textContent()).toMatch(/^Tapped/);
    await tap.evaluate((b: HTMLElement) => b.click());
    await expect.poll(() => hint.textContent()).toBe('Keep tapping on the beat');
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('steps the tempo up at sam while the tabla plays', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    // Dadra (6 matras) at 320: a cycle lasts about 1.1 s.
    await page.locator('#theka-select').selectOption('t72');
    await page.getByRole('button', { name: '320' }).click();
    await page.locator('summary', { hasText: 'Practice' }).click();
    await page.getByRole('switch', { name: /Gradual tempo change/ }).click();
    await page.getByRole('slider', { name: 'Every' }).fill('1');
    await page.getByRole('slider', { name: 'Step' }).fill('10');
    await page.getByRole('slider', { name: 'Target tempo' }).fill('340');
    await page.getByRole('button', { name: 'Play tabla' }).click();
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    await expect.poll(() => page.locator('.tempo__number').first().textContent(), { timeout: 10_000 }).toBe('340');
    await page.getByText('At the target, 340').waitFor();
    await page.getByRole('button', { name: 'Stop tabla' }).click();
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('practice log and foot pedal', () => {
  it('shows logged sessions and the week, exports and clears them', async () => {
    const context = await browser.newContext(PHONE);
    const now = Date.now();
    await context.addInitScript((t: number) => {
      if (localStorage.getItem('sursangat:practice') === null) {
        localStorage.setItem(
          'sursangat:practice',
          JSON.stringify([
            { start: t - 26 * 3600e3, seconds: 900, thekas: ['Ektaal'], tempoMin: 40, tempoMax: 40 },
            { start: t - 3600e3, seconds: 1500, thekas: ['Teentaal', 'Jhaptaal'], tempoMin: 100, tempoMax: 160 },
          ]),
        );
      }
    }, now);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(appUrl() + '#practice');
    await page.getByRole('heading', { name: 'Sessions' }).waitFor();
    await page.getByText('Teentaal, Jhaptaal · 100–160').waitFor();
    await page.getByText('Ektaal · 40').waitFor();
    expect(await page.locator('.week__day').count()).toBe(7);
    expect(await page.locator('dt:has-text("Streak") + dd').textContent()).toMatch(/^\d+ days?\b/);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    expect((await download).suggestedFilename()).toMatch(/^sursangat-practice-\d{4}-\d\d-\d\d\.csv$/);
    await page.getByRole('button', { name: 'Clear log…' }).click();
    await page.getByRole('button', { name: 'Delete all sessions' }).click();
    await page.getByText('No sessions yet.').waitFor();
    expect(await page.evaluate(() => localStorage.getItem('sursangat:practice'))).toBe('[]');
    expect(errors).toEqual([]);
    await context.close();
  });

  it('saves a cleared log once storage works again, so a reload does not restore it', async () => {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((t: number) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('sursangat:practice', JSON.stringify([{ start: t, seconds: 900, thekas: ['Ektaal'], tempoMin: 40, tempoMax: 40 }]));
      const setItem = Storage.prototype.setItem;
      const w = window as unknown as { failLog: boolean };
      w.failLog = true;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (w.failLog && key === 'sursangat:practice') throw new DOMException('full', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
    }, Date.now() - 3600e3);
    const page = await context.newPage();
    await page.goto(appUrl() + '#practice');
    await page.getByText('Ektaal · 40').waitFor();
    await page.getByRole('button', { name: 'Clear log…' }).click();
    await page.getByRole('button', { name: 'Delete all sessions' }).click();
    await page.getByText("The practice log couldn't be saved").waitFor();
    // Storage works again while the app stays open: the cleared log is saved without a hide.
    await page.evaluate(() => {
      (window as unknown as { failLog: boolean }).failLog = false;
    });
    await page.getByText("The practice log couldn't be saved").waitFor({ state: 'detached', timeout: 10_000 });
    await page.reload();
    await page.getByText('No sessions yet.').waitFor();
    await context.close();
  });

  it('logs a session saved while the app was hidden, once, on the next start', async () => {
    const context = await browser.newContext(PHONE);
    const start = Date.now() - 3600e3;
    await context.addInitScript((t: number) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      // The single-entry form an earlier version wrote.
      localStorage.setItem('sursangat:practice-pending', JSON.stringify({ start: t, seconds: 600, thekas: ['Rupak'], tempoMin: 80, tempoMax: 80 }));
    }, start);
    const page = await context.newPage();
    await page.goto(appUrl() + '#practice');
    await page.getByText('Rupak · 80').waitFor();
    expect(await page.evaluate(() => localStorage.getItem('sursangat:practice-pending'))).toBeNull();
    await page.reload();
    await page.getByText('Rupak · 80').waitFor();
    expect(await page.getByText('Rupak · 80').count()).toBe(1);
    await context.close();
  });

  it('keeps the hidden-app copy, and warns, when the log cannot be saved', async () => {
    const context = await browser.newContext(PHONE);
    await context.addInitScript((t: number) => {
      localStorage.setItem('sursangat:practice-pending', JSON.stringify([{ start: t, seconds: 600, thekas: ['Rupak'], tempoMin: 80, tempoMax: 80 }]));
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'sursangat:practice') throw new DOMException('full', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
    }, Date.now() - 3600e3);
    const page = await context.newPage();
    await page.goto(appUrl() + '#practice');
    await page.getByText('Rupak · 80').waitFor();
    await page.getByText("The practice log couldn't be saved").waitFor();
    expect(await page.evaluate(() => localStorage.getItem('sursangat:practice-pending'))).not.toBeNull();
    await context.close();
  });

  it('keeps the part split off a 31-day session when the app is hidden and its save fails', async () => {
    const context = await browser.newContext(PHONE);
    await context.addInitScript(() => {
      const setItem = Storage.prototype.setItem;
      const w = window as unknown as { failLog: boolean; hide: () => void };
      w.failLog = false;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (w.failLog && key === 'sursangat:practice') throw new DOMException('full', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
      let hidden = false;
      Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
      w.hide = () => {
        hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
      };
    });
    const page = await context.newPage();
    await page.clock.install();
    await page.goto(appUrl());
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await expect.poll(() => page.locator('.practice-link__clock').textContent(), { timeout: 20_000 }).toMatch(/^0:0[1-9]$/);
    // Stop the clock so no refresh runs, then move it on 32 days without firing timers.
    const t = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(t + 1000);
    // The log was saved until now; from here its writes fail.
    await page.evaluate(() => {
      (window as unknown as { failLog: boolean }).failLog = true;
    });
    await page.clock.setSystemTime(t + 1000 + 32 * 24 * 3600e3);
    await page.evaluate(() => (window as unknown as { hide: () => void }).hide());
    const copies = JSON.parse((await page.evaluate(() => localStorage.getItem('sursangat:practice-pending'))) ?? '[]') as { seconds: number }[];
    // The 31-day part that couldn't be logged, and the open part after it.
    expect(copies.map((c) => c.seconds > 30 * 24 * 3600)).toEqual([true, false]);
    // On the next start (log writes work again), both parts are logged and the copies removed.
    const seconds = copies.map((c) => c.seconds);
    await page.reload();
    await expect
      .poll(async () => JSON.parse((await page.evaluate(() => localStorage.getItem('sursangat:practice'))) ?? '[]').map((e: { seconds: number }) => e.seconds).sort((x: number, y: number) => y - x))
      .toEqual(seconds);
    expect(await page.evaluate(() => localStorage.getItem('sursangat:practice-pending'))).toBeNull();
    await context.close();
  });

  it('keeps the copy of a paused session that expires as the app is hidden and fails to save', async () => {
    const context = await browser.newContext(PHONE);
    await context.addInitScript(() => {
      const setItem = Storage.prototype.setItem;
      const w = window as unknown as { failLog: boolean; hide: () => void };
      w.failLog = false;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (w.failLog && key === 'sursangat:practice') throw new DOMException('full', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
      let hidden = false;
      Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
      w.hide = () => {
        hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
      };
    });
    const page = await context.newPage();
    await page.clock.install();
    await page.goto(appUrl());
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await expect.poll(() => page.locator('.practice-link__clock').textContent(), { timeout: 20_000 }).toMatch(/^0:0[1-9]$/);
    // 40 s of playing, then the clock stops, so no refresh runs from here.
    const t = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(t + 40_000);
    await page.getByRole('button', { name: 'Stop tanpura' }).click();
    // The pause runs past the resume window (time moves without firing timers); writes fail.
    await page.evaluate(() => {
      (window as unknown as { failLog: boolean }).failLog = true;
    });
    await page.clock.setSystemTime(t + 40_000 + 130_000);
    await page.evaluate(() => (window as unknown as { hide: () => void }).hide());
    const copies = JSON.parse((await page.evaluate(() => localStorage.getItem('sursangat:practice-pending'))) ?? '[]') as { seconds: number }[];
    expect(copies.map((c) => c.seconds >= 40)).toEqual([true]);
    await context.close();
  });

  it('keeps a copy of every session, and refreshes the open one, while the log cannot be saved', async () => {
    const context = await browser.newContext(PHONE);
    await context.addInitScript(() => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'sursangat:practice') throw new DOMException('full', 'QuotaExceededError');
        return setItem.call(this, key, value);
      };
      // Let the test hide the page and move the clock on.
      let hidden = false;
      Object.defineProperty(document, 'visibilityState', { get: () => (hidden ? 'hidden' : 'visible') });
      (window as unknown as { hide: () => void }).hide = () => {
        hidden = true;
        document.dispatchEvent(new Event('visibilitychange'));
      };
    });
    const page = await context.newPage();
    await page.goto(appUrl());
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await expect.poll(() => page.locator('.practice-link__clock').textContent(), { timeout: 20_000 }).toMatch(/^0:0[1-9]$/);
    // A first session of 40 s ends after a pause longer than two minutes; its save fails.
    await page.clock.install();
    await page.clock.runFor(40_000);
    await page.getByRole('button', { name: 'Stop tanpura' }).click();
    await page.clock.runFor(130_000);
    const copies = async () => JSON.parse((await page.evaluate(() => localStorage.getItem('sursangat:practice-pending'))) ?? '[]') as { start: number; seconds: number }[];
    // The finished session couldn't be logged, so it waits among the copies.
    // (The app's once-a-second refresh was set before the fake clock, so it runs on real time.)
    await expect.poll(async () => (await copies()).length, { timeout: 5_000 }).toBe(1);
    const [ended] = await copies();
    expect(ended!.seconds).toBeGreaterThanOrEqual(40);
    // A second session of 40 s, then the app is hidden: its copy is still written.
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor({ timeout: 20_000 });
    await page.clock.runFor(40_000);
    await page.evaluate(() => (window as unknown as { hide: () => void }).hide());
    const open = async () => (await copies()).filter((c) => c.start !== ended!.start);
    expect(await copies()).toContainEqual(ended); // the other session's copy is kept
    const first = await open();
    expect(first).toHaveLength(1);
    expect(first[0]!.seconds).toBeGreaterThanOrEqual(40);
    // Still hidden and playing: the session's own copy is refreshed, not kept at the first snapshot.
    await page.clock.runFor(20_000);
    await expect.poll(async () => (await open()).map((c) => c.seconds >= first[0]!.seconds + 15), { timeout: 5_000 }).toEqual([true]);
    expect(await copies()).toContainEqual(ended);
    await context.close();
  });

  it('times the session in the top bar while playing', async () => {
    const { page, errors } = await openApp(browser, PHONE);
    await page.getByRole('button', { name: 'Play tanpura' }).click();
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor({ timeout: 20_000 });
    await expect.poll(() => page.locator('.practice-link__clock').textContent(), { timeout: 5000 }).toMatch(/^0:0[1-9]$/);
    await page.getByRole('button', { name: 'Stop tanpura' }).click();
    expect(errors).toEqual([]);
    await page.context().close();
  });

  it('plays and stops from a page-turner pedal once turned on', async () => {
    const { page, errors } = await openApp(browser, { viewport: { width: 1024, height: 768 } }, '#settings');
    await page.getByRole('switch', { name: /Use a foot pedal/ }).click();
    await page.getByLabel(/Right pedal/).selectOption('toggle-tanpura');
    await page.evaluate(() => (location.hash = ''));
    await page.locator('#master-title').waitFor();
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('PageDown');
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor({ timeout: 20_000 });
    await page.keyboard.press('PageDown');
    await page.getByRole('button', { name: 'Play tanpura' }).waitFor();
    // With the tempo slider focused, the pedal still acts and the slider keeps its value.
    const slider = page.locator('.tempo input[type="range"]').first();
    await slider.focus();
    const value = await slider.inputValue();
    await page.keyboard.press('PageDown');
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor({ timeout: 20_000 });
    expect(await slider.inputValue()).toBe(value);
    // Held down, the pedal acts once: the repeats are swallowed (so the page doesn't scroll), and
    // they don't stop the tanpura again.
    const swallowed = await slider.evaluate((el) =>
      [0, 1, 2].map(() => !el.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', repeat: true, bubbles: true, cancelable: true }))),
    );
    expect(swallowed).toEqual([true, true, true]);
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Stop tanpura' }).waitFor();
    await page.keyboard.press('PageDown');
    await page.getByRole('button', { name: 'Play tanpura' }).waitFor();
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    // The left pedal defaults to play/pause everything.
    await page.keyboard.press('PageUp');
    await page.getByRole('button', { name: 'Pause all' }).waitFor({ timeout: 20_000 });
    await page.keyboard.press('PageUp');
    await page.getByRole('button', { name: 'Play all' }).waitFor();
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('theka editor', () => {
  it('writes a theka with the bol buttons and an ending variation, and shows the ending as it plays', async () => {
    const { page, errors } = await openApp(browser, PHONE, '#thekas');
    await page.getByRole('button', { name: 'New theka' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Short with ending');
    const bols = page.getByLabel('Bols', { exact: true });
    await bols.fill('');
    const palette = page.getByRole('group', { name: 'Insert bols' });
    for (const b of ['Dha', 'Dhin', 'Na']) await palette.getByRole('button', { name: b, exact: true }).click();
    await palette.getByRole('button', { name: 'Accent ^' }).click();
    await palette.getByRole('button', { name: 'Vibhag |' }).click();
    await palette.getByRole('button', { name: 'Ta', exact: true }).click();
    // A space typed after a bol doesn't stop the next one joining its matra.
    await bols.press('End');
    await bols.pressSequentially(' ');
    await palette.getByRole('button', { name: '+ same matra' }).click();
    await palette.getByRole('button', { name: 'Ke', exact: true }).click();
    for (const b of ['Tin', 'Na']) await palette.getByRole('button', { name: b, exact: true }).click();
    expect(await bols.inputValue()).toBe('Dha Dhin Na^ | TaKe Tin Na');
    // Going straight on to another field keeps it: a bol button doesn't pull focus back later.
    const kept = await page.evaluate(async () => {
      const tin = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Insert bols"] button')].find((b) => b.textContent === 'Tin')!;
      tin.click();
      document.querySelector<HTMLInputElement>('#theka-markers')!.focus();
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50))));
      return document.activeElement?.id;
    });
    expect(kept).toBe('theka-markers');
    await bols.fill('Dha Dhin Na^ | TaKe Tin Na');
    await page.getByLabel('Vibhag markers').fill('X 0');

    await page.getByRole('switch', { name: 'Ending variation' }).click();
    await page.getByLabel('Ending bols').fill('TiRaKiTa Dha');
    await page.getByRole('radio', { name: '2 cycles', exact: true }).click();
    await page.getByText('the last ones of the cycle once every 2 cycles').waitFor();
    await page.getByRole('radio', { name: 'cycle', exact: true }).click();
    await page.getByText('the last ones of the cycle on every cycle').waitFor();
    await page.getByLabel('Suggested tempo (matras/min)').fill('200');
    expect(await smallTapTargets(page)).toEqual([]);
    expect(await horizontalOverflow(page)).toBe(0);
    await page.getByRole('button', { name: 'Save theka' }).click();
    await page.getByText('Saved "Short with ending".').waitFor();

    await page.getByRole('button', { name: 'Use in studio' }).click();
    await page.getByRole('button', { name: 'Play tabla' }).click();
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    // The last two matras play the ending every cycle: the display shows its bols there.
    await expect.poll(() => page.locator('.matra.is-varied .matra__alt').first().textContent(), { timeout: 5000 }).toMatch(/TiRaKiTa|Dha/);
    // Screen readers get the bols being played there too.
    await expect.poll(() => page.locator('.beats__vibhags').ariaSnapshot(), { timeout: 5000 }).toContain('TiRaKiTa');
    await page.getByRole('button', { name: 'Stop tabla' }).click();
    await expect.poll(() => page.locator('.matra.is-varied').count()).toBe(0);

    // Its share link carries the ending, and shows it before anything is added.
    await page.evaluate(() => (location.hash = '#thekas'));
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const link = await page.getByLabel('Link', { exact: true }).inputValue();
    await page.goto(link);
    await page.getByText('Ending, every cycle: TiRaKiTa Dha').waitFor();
    await page.getByText('You already have this theka, as “Short with ending”.').waitFor();

    // A one-matra cycle whose ending plays every other cycle: the display follows each cycle.
    const single = { v: 1, t: { n: 'One matra', tl: 'Folk', no: 'Dha', m: ['X'], bpm: 60, e: { no: 'Na', ev: 2 } } };
    await page.evaluate((h) => (location.hash = h), '#share=' + Buffer.from(JSON.stringify(single)).toString('base64url'));
    await page.getByRole('button', { name: 'Add to my thekas' }).click();
    await page.getByRole('button', { name: 'Play it in the studio' }).click();
    await page.getByRole('button', { name: 'Play tabla' }).click();
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    await expect.poll(() => page.locator('.matra.is-varied .matra__alt').textContent(), { timeout: 5000 }).toBe('Na');
    await expect.poll(() => page.locator('.matra.is-varied').count(), { timeout: 5000 }).toBe(0);
    await expect.poll(() => page.locator('.matra.is-varied').count(), { timeout: 5000 }).toBe(1);
    await page.getByRole('button', { name: 'Stop tabla' }).click();
    expect(errors).toEqual([]);
    await page.context().close();
  });
});

describe('Devanagari', () => {
  it('shows bols, swaras and the taal name in Devanagari when chosen', async () => {
    const { page, errors } = await openApp(browser, PHONE, '#settings');
    // The choice itself is marked as Hindi; the Latin one is not.
    expect(await page.locator('.segmented__option span[lang="hi"]').allTextContents()).toEqual(['धा धिं · सा प']);
    await page.getByRole('radio', { name: 'धा धिं · सा प' }).click();
    await page.evaluate(() => (location.hash = ''));
    await page.locator('.matra__bols:not(.matra__alt)').first().waitFor();
    expect(await page.locator('.matra__bols:not(.matra__alt)').first().textContent()).toBe('धा');
    expect(await page.locator('.theka-info [lang="hi"]').first().textContent()).toBe('तीनताल');
    await page.getByRole('radio', { name: 'प', exact: true }).waitFor();
    // Swaras are marked as Hindi; "(low)" and "Off" stay English.
    expect(await page.locator('.segmented__option [lang="hi"]', { hasText: 'प' }).count()).toBe(1);
    expect(await page.locator('.strings__label').allTextContents()).toEqual(['प (low)', 'सा', 'सा', 'सा (low)']);
    expect(await page.locator('.strings__label [lang="hi"]').allTextContents()).toEqual(['प', 'सा', 'सा', 'सा']);
    // The beat list's spoken name stays in one language (English, Latin letters).
    expect(await page.locator('.beats__vibhags').getAttribute('aria-label')).toMatch(/^Teentaal: 16 matras/);
    // The densest theka still fits a small phone in Devanagari.
    await page.setViewportSize({ width: 360, height: 740 });
    await page.locator('#theka-select').selectOption('t05');
    await expect.poll(() => page.locator('.matra__bols:not(.matra__alt)').nth(2).textContent()).toBe('तिरकिट');
    expect(await horizontalOverflow(page)).toBe(0);
    // Carnatic sollukattu too: Adi tala on the mridangam.
    await page.locator('#theka-select').selectOption('c01');
    await expect.poll(() => page.locator('.matra__bols:not(.matra__alt)').first().textContent()).toBe('त');
    // An ending variation's bols, while it plays, in the same script.
    const ended = { v: 1, t: { n: 'With ending', tl: 'My own taal', no: 'Dha Ge Na Ti | Na Ka Dhi Na', m: ['X', '0'], bpm: 240, e: { no: 'TiRaKiTa Dha', ev: 1 } } };
    await page.evaluate((h) => (location.hash = h), '#share=' + Buffer.from(JSON.stringify(ended)).toString('base64url'));
    await page.getByRole('button', { name: 'Add to my thekas' }).click();
    await page.getByRole('button', { name: 'Play it in the studio' }).click();
    // A taal name the app can't write in Devanagari stays as written, and isn't marked as Hindi.
    await expect.poll(() => page.locator('#theka-select option:checked').textContent()).toContain('With ending');
    const info = page.locator('.theka-info', { hasText: 'My own taal' });
    await info.waitFor();
    expect(await info.locator('[lang="hi"]').count()).toBe(0);
    await page.getByRole('button', { name: 'Play tabla' }).click();
    await page.getByRole('button', { name: 'Stop tabla' }).waitFor({ timeout: 20_000 });
    await expect.poll(() => page.locator('.matra.is-varied .matra__alt').first().textContent(), { timeout: 5000 }).toMatch(/^(तिरकिट|धा)$/);
    await page.getByRole('button', { name: 'Stop tabla' }).click();
    // Back to Latin letters.
    await page.evaluate(() => (location.hash = '#settings'));
    await page.getByRole('radio', { name: 'Dha Dhin · Sa Pa' }).click();
    await page.evaluate(() => (location.hash = ''));
    // (the theka from the link, which starts on Dha)
    await expect.poll(() => page.locator('.matra__bols:not(.matra__alt)').first().textContent()).toBe('Dha');
    expect(errors).toEqual([]);
    await page.context().close();
  });
});
