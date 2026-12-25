import { defineConfig } from 'vitest/config';

/**
 * Browser tests: build the app as it is served on GitHub Pages, preview it, and drive it with
 * Playwright at phone, tablet and desktop sizes, in Chromium and in WebKit (Safari's engine).
 * Run with `npm run test:e2e` (both engines), `npm run test:e2e:chromium` or
 * `npm run test:e2e:webkit`; they need Playwright's browsers
 * (`npx playwright install --with-deps chromium webkit` once per Playwright version). CI runs them
 * as "test:e2e".
 *
 * The engine comes from Vitest's `--mode` (`--mode webkit`, otherwise Chromium) rather than a
 * `VAR=value` prefix in the npm script, which Windows' cmd.exe can't run. It's handed to the tests
 * as E2E_BROWSER, set here so a value inherited from the shell can't override the script's choice.
 */
export default defineConfig(({ mode }) => ({
  test: {
    env: { E2E_BROWSER: mode === 'webkit' ? 'webkit' : 'chromium' },
    include: ['tests/e2e/**/*.e2e.ts'],
    globalSetup: ['tests/e2e/global-setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
}));
