# SurSangat — Indian Classical Music Studio

A digital **tabla and tanpura** for Indian classical music practice, as an installable web app
for phones, tablets and desktops. It runs entirely on your device: no account, no server, no
downloads after the first visit, and it keeps working offline.

**Live app:** https://agallant.github.io/sur-sangat-pwa/

## Status

SurSangat is being built in small steps, each one a reviewed pull request. What works today and
what's next is tracked here, honestly:

| Area | Status |
| --- | --- |
| App shell, offline install, settings that survive restarts | ✅ Working |
| Shared audio engine: start on tap, master volume and mute, limiter, interruption recovery | ✅ Working |
| Tanpura: Sa from A2 to B4, fine tuning, concert pitch A = 415–466 Hz, pure or equal-tempered intervals, Pa/Ma/Ni/off, Hindustani and Carnatic plucking | ✅ Working |
| Tabla: 60-entry theka library ([sources](docs/TAALS.md)), 10–600 matras/min, laya, dayan and bayan levels, teep, beat display | ✅ Working |
| Presets (10 to start, up to 50), your own thekas, JSON backup and restore | ✅ Working |
| Keyboard shortcuts (listed in Settings), browser tests at phone, tablet and desktop sizes in Chromium and WebKit (Safari's engine) | ✅ Working |
| Devanagari option: bols in the beat display, the tanpura’s swaras and taal names as written in Hindi notation (the rest of the app is in English) | ✅ Working |
| Keeps the screen on while playing (Screen Wake Lock: Safari on iOS 16.4+, home-screen app on iOS 18.4+), on by default | ✅ Working |
| Synthesized sound, no recordings: adjustable bayan glide on Ge, shimmering dayan overtones, softer strokes darker, tanpura jawari swirl and pitch settle. No CC0 tabla recordings were found, so every sound is synthesized | ✅ Working |
| Practice tools: gradual tempo increase at sam (step, every how many cycles, up to a target), tap tempo, and a count-in before the theka starts | ✅ Working |
| Practice timer and log: a session clock in the top bar, a goal per session, the week and streak, export to CSV; and foot pedal support for Bluetooth page-turner pedals | ✅ Working |
| Lehra: an original practice melody (Yaman, Bhupali, Bhairav) for 6, 7, 8, 10, 12, 14 and 16 matras, in the chosen tuning | ✅ Working |
| Carnatic talas on a synthesized mridangam: Adi, Rupaka, Misra and Khanda Chapu, Tisra Triputa, Khanda Ata, Misra Jhampa and more, with angas and hand gestures shown ([sources](docs/TAALS.md#carnatic-talas)) | ✅ Working |
| Share your thekas and presets by link or QR code: everything travels in the link, nothing is uploaded, and the person opening it is asked before anything is added | ✅ Working |
| Theka editor: bol buttons for writing on a phone (with accents, soft bols and several bols per matra), and an ending variation that replaces the last matras every 1, 2, 4 or 8 cycles, shown in the beat display as it plays | ✅ Working |

## Install it on your phone or tablet

- **iPhone / iPad (Safari):** open the live app, tap **Share**, then **Add to Home Screen**.
- **Android (Chrome):** open the live app and tap **Install app** in the menu, or the install
  button in SurSangat's Settings.
- **Desktop (Chrome, Edge):** click the install icon in the address bar.

The installed app opens full screen and works with no connection. Safari can clear data for
sites that aren't on the home screen, so install it if you want your settings kept.

## Run it locally

Needs Node.js 24 (see `.nvmrc`; 22 also works).

```sh
npm install
npm run dev        # development server at http://localhost:5173/
npm test           # unit tests (Vitest, no browser or audio device needed)
npm run typecheck
npm run lint
npm run build      # static site in dist/
npm run test:e2e   # browser tests (below)
```

The browser tests build the site as GitHub Pages serves it, preview it, and drive it in two
engines: Chromium, and WebKit (Safari's engine, the one every iPhone and iPad browser uses). In
each they cover seven sizes, from a 360 px phone to a desktop, portrait and landscape. They check
that every screen fits with no sideways scrolling, that tap targets are at least 44 × 44 px, that
there are no console errors, that both instruments play and fall silent on Stop all, that the beat
display follows the tabla, that keyboard shortcuts work, and that the app opens and plays offline.
CI runs them on every pull request, after the unit tests. Locally they need Playwright's browsers
(`npx playwright install --with-deps chromium webkit`, once per Playwright version, so again after
an upgrade). `npm run test:e2e:chromium` or `npm run test:e2e:webkit` runs one engine. To use a
Chromium that's already installed instead, give its path:
`CHROMIUM_PATH=/path/to/chromium npm run test:e2e`.

### Keyboard shortcuts

| Key | Does |
| --- | --- |
| Space | Play or pause everything |
| Esc | Stop everything |
| M | Mute or unmute the master output |
| 1 / 2 | Start or stop the tanpura / the tabla |
| `]` / `[` | Tabla tempo up / down by 1 |
| `}` / `{` | Tabla tempo up / down by 10 |
| `.` / `,` | Sa up / down a semitone |

They are ignored while typing in a field or with Ctrl, Alt or ⌘ held, and Space on a focused
button presses that button.

To try the production build, including the service worker and offline mode, at the same path as
GitHub Pages:

```sh
BASE_PATH=/sur-sangat-pwa/ npm run build
BASE_PATH=/sur-sangat-pwa/ npx vite preview   # http://localhost:4173/sur-sangat-pwa/
```

## Stack

- **TypeScript** throughout, **Vite** for the build.
- **Preact** with **@preact/signals** for the UI: React's component model at about a tenth of
  the size, and signals update only the controls that changed, so the UI never re-renders the
  audio path.
- **Web Audio API** for all sound: one shared `AudioContext`, a mixer with a channel per
  instrument, and audio-clock scheduling (no `setInterval` timing). Sounds are synthesized on the
  device, so no recordings are downloaded or licensed.
- A small hand-written **service worker** (`src/pwa/service-worker.js`) instead of Workbox: it
  precaches the build, stays out of PR previews and never reloads during a practice session.
- **Vitest** for unit tests against an in-memory fake `AudioContext`.
- Settings in `localStorage`; presets and custom thekas will use IndexedDB.

How the pieces fit together, and the plan for the rest: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## How changes land

Every change is a pull request that has to pass CI, CodeQL, zizmor, dependency review, a
Lighthouse audit of a live preview, and a CodeRabbit review before it merges and deploys. See
[.github/setup/README.md](.github/setup/README.md) for the pipeline and
[CLAUDE.md](CLAUDE.md) for how work is done here.

## Credits

SurSangat is an original app. Its feature set takes the Radel Milan+ digital tabla-tanpura as a
reference point, but it uses none of Radel's branding, artwork, recordings or software.
