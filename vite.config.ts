import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * The absolute path the site is served from (see "CI contract" in CLAUDE.md):
 * `/<repo>/` on main, `/<repo>/pr-preview/pr-N/` for previews, `/` locally.
 */
function basePath(): string {
  const raw = process.env.BASE_PATH?.trim() || '/';
  const withLeading = raw.startsWith('/') ? raw : `/${raw}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

const BASE = basePath();
const BUILD_SHA = process.env.BUILD_SHA ?? 'dev';
const BUILD_LABEL = process.env.BUILD_LABEL ?? 'local';

const APP_NAME = 'SurSangat — Indian Classical Music Studio';
const THEME = '#1a1815';

/** Files in public/ that belong in the offline precache, relative to the base. */
const PUBLIC_PRECACHE = [
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon.svg',
];

/**
 * Emits manifest.webmanifest and sw.js with the right scope for BASE_PATH, and a precache list
 * of every file in the build. Hand-written instead of Workbox so the preview exclusion and the
 * update flow stay small and explicit.
 */
function pwa(): Plugin {
  return {
    name: 'sursangat-pwa',
    transformIndexHtml() {
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: `${BASE}manifest.webmanifest` }, injectTo: 'head' },
      ];
    },
    generateBundle(_options, bundle) {
      const manifest = {
        id: BASE,
        name: APP_NAME,
        short_name: 'SurSangat',
        description: 'Digital tabla and tanpura for Indian classical music practice. Works offline.',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'any',
        background_color: THEME,
        theme_color: THEME,
        categories: ['music', 'education'],
        icons: [
          { src: `${BASE}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${BASE}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${BASE}icons/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      };
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify(manifest, null, 2),
      });

      const files = [
        '',
        'manifest.webmanifest',
        ...PUBLIC_PRECACHE,
        ...Object.keys(bundle).filter((f) => !f.endsWith('.map')),
      ];
      const precache = [...new Set(files)].sort();
      const version = createHash('sha256')
        .update(BUILD_SHA)
        .update(
          Object.values(bundle)
            .map((chunk) => (chunk.type === 'chunk' ? chunk.code : String(chunk.source)))
            .join('\n'),
        )
        .digest('hex')
        .slice(0, 12);
      const template = readFileSync(new URL('./src/pwa/service-worker.js', import.meta.url), 'utf8');
      const source = template
        .replace("'__PRECACHE__'", JSON.stringify(precache))
        .replace("'__VERSION__'", JSON.stringify(version));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: BASE,
  define: {
    __BUILD_SHA__: JSON.stringify(BUILD_SHA),
    __BUILD_LABEL__: JSON.stringify(BUILD_LABEL),
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0'),
  },
  plugins: [pwa()],
  build: {
    // CI and the deploy read the folder named by the BUILD_DIR repository variable.
    outDir: process.env.BUILD_DIR?.trim() || 'dist',
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
  },
});
