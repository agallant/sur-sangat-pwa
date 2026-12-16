import { defineConfig } from 'vitest/config';

/**
 * Browser tests: build the app as it is served on GitHub Pages, preview it, and drive it with
 * Playwright's Chromium at phone, tablet and desktop sizes. Run with `npm run test:e2e`; they need
 * a Playwright Chromium (`npx playwright install chromium` once), so CI's `test` doesn't run them.
 */
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.e2e.ts'],
    globalSetup: ['tests/e2e/global-setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
