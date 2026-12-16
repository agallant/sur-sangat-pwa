declare const __BUILD_SHA__: string;
declare const __BUILD_LABEL__: string;
declare const __APP_VERSION__: string;

/** Which build this device is running (see "CI contract" in CLAUDE.md). */
export const BUILD = {
  version: __APP_VERSION__,
  sha: __BUILD_SHA__,
  shortSha: __BUILD_SHA__.slice(0, 7),
  label: __BUILD_LABEL__,
} as const;
