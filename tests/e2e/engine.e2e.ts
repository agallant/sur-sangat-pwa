import { describe, expect, it } from 'vitest';
import { engine, launch } from './browser';

describe('engine', () => {
  it('runs the browser it was asked for', async () => {
    const browser = await launch();
    try {
      const page = await browser.newPage();
      const ua = await page.evaluate(() => navigator.userAgent);
      // WebKit says "Safari" without "Chrome"; Chromium says both.
      expect(/Chrome\//.test(ua)).toBe(engine === 'chromium');
      expect(ua).toContain('AppleWebKit');
    } finally {
      await browser.close();
    }
  });
});
