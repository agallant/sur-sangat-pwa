import type { TestProject } from 'vitest/node';
import { build, preview, type PreviewServer } from 'vite';

/** Where the site is served from on GitHub Pages, so the test covers the real base path. */
export const E2E_BASE = '/sur-sangat-pwa/';
const OUT_DIR = 'build/e2e';

let server: PreviewServer | null = null;

export async function setup(project: TestProject): Promise<void> {
  process.env.BASE_PATH = E2E_BASE;
  process.env.BUILD_DIR = OUT_DIR;
  process.env.BUILD_LABEL = 'e2e';
  // Vitest sets NODE_ENV=test, which would make this a development build without the service
  // worker. Build exactly what ships.
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({ mode: 'production', logLevel: 'warn' });
  } finally {
    process.env.NODE_ENV = nodeEnv;
  }
  server = await preview({ preview: { port: 0, strictPort: false, host: '127.0.0.1' }, build: { outDir: OUT_DIR }, base: E2E_BASE, logLevel: 'warn' });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('The preview server did not report a URL.');
  project.provide('baseUrl', url);
}

export async function teardown(): Promise<void> {
  await server?.close();
}

declare module 'vitest' {
  export interface ProvidedContext {
    baseUrl: string;
  }
}
