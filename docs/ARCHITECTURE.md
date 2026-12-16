# Architecture

SurSangat is a client-only PWA. Everything below runs in the browser.

## Layers

```
UI (Preact components, src/screens, src/components)
  │  reads/writes signals; never touches audio nodes
  ▼
State (src/state)  settings + presets as plain data, sanitized on every write, auto-saved
  │  effects push changes into the engine
  ▼
AudioEngine (src/audio/AudioEngine.ts)   lifecycle: start/stop per instrument, master
  │                                       pause/play, interruption recovery
  ├─ AudioContextManager   the one shared AudioContext; unlock on tap; status + diagnostics
  ├─ AudioMixer            channel per instrument → master → limiter → speakers
  └─ Instruments           implement `Instrument` (src/audio/types.ts)
       ├─ Tanpura          4 strings, pluck pattern, tuning
       └─ Tabla            TaalSequencer + theka library + synthesized strokes
Music logic (src/music)  pure TypeScript: pitch maths, taal cycles, pluck sequences. No DOM,
                          no Web Audio, fully unit-tested.
```

### Rules that keep timing right

- **The audio clock is the only musical clock.** Notes are scheduled on
  `AudioContext.currentTime` with a lookahead (the "two clocks" pattern): a coarse JS timer wakes
  every ~25 ms and schedules every note due in the next ~150 ms at its exact audio time. A late
  timer can't make a late note, only a shorter lookahead margin.
- **Tempo changes never restart.** The scheduler keeps the position in the cycle and the time of
  the next beat; a new tempo only changes the spacing of beats scheduled from then on.
- **No catch-up bursts.** When the clock stops (backgrounding, an iOS interruption), instruments
  are stopped and remembered; one tap restarts them from the current time.
- **Click-free changes.** Every gain change goes through `smoothSet` (a short exponential glide).
- **No clipping.** A limiter on the master bus catches peaks when everything is turned up.

### Extension points

- A new instrument (shruti box, harmonium, lehra, metronome) implements `Instrument` and calls
  `engine.register(...)`. It gets its own mixer channel, volume and mute without changes to the
  engine or mixer.
- Sound sources sit behind a small interface (synthesized buffers today), so recorded samples
  can replace them later without touching the schedulers or the UI.
- Settings have one sanitizer per section, so stored data from older versions (or a hand-edited
  backup) always loads.

## Tabla

- **Rhythm** (`src/music/tabla`, no audio code): `notation.ts` parses theka text into vibhags,
  matras and bols; `bols.ts` maps each bol to dayan and bayan strokes; `TaalSequencer` turns a
  theka and tempo into timed strokes. Times come from an anchor by multiplication, so there is
  no drift over hours; a tempo change re-anchors at the current position (no restart, no jump);
  a theka change starts the new theka from sam at the next matra. Laya thresholds are settings
  (`tempo.ts`).
- **Sound** (`src/instruments/tabla`): strokes are synthesized offline in a worker from modal
  models (the dayan's near-harmonic 1:2:3:4:5 modes, closed-stroke damping, the bayan's settling
  pitch), three seeded variants each. `TablaInstrument` plays them through separate dayan and
  bayan gains; a new stroke damps the same drum's ringing. Natural variation adds a few ms of
  lateness (never early), level and pitch differences. Pitch changes glide ringing strokes and
  re-render in the background.
- **Display**: `BeatDisplay` reads the scheduled matra starts against `AudioContext.currentTime`
  in an animation frame loop, so the highlighted matra and the beat light match what is heard.
- **Library**: 60 entries, see [TAALS.md](TAALS.md) for sources and which are original practice
  patterns.

## Offline and updates

`vite.config.ts` emits `manifest.webmanifest` and `sw.js` for the `BASE_PATH` of each build
(`/sur-sangat-pwa/`, or `/sur-sangat-pwa/pr-preview/pr-N/` for a preview). The service worker:

- precaches every file of the build, so the app opens offline after the first visit;
- ignores requests under `pr-preview/`, so the live app never hijacks a preview;
- names its caches by scope, so the live app and previews never delete each other's caches;
- waits to take over until the page asks: at launch (nothing playing yet) it updates straight
  away; during a session it shows an "Update" button instead of reloading under the player.

## iOS Safari notes

- An `AudioContext` only starts inside a tap handler, so every play button resumes it first.
- `navigator.audioSession.type = 'playback'` (Safari 16.4+) stops the ring/silent switch from
  muting the instruments; older versions follow the switch.
- iOS can put the context in an `interrupted` state (calls, Siri, other apps). The engine reports
  it and the studio shows a one-tap **Resume audio** banner.
- Safari may clear storage for sites not on the home screen: the Settings screen offers
  persistent storage and (with presets) a JSON backup.

## Delivery plan

1. **Foundation** (this PR): build, PWA, audio engine core, mixer, settings, studio shell.
2. **Tanpura**: pitch C (lower octave) to F# (upper), cents, Pa/Ma/Ni/off, Hindustani and
   Carnatic patterns, speed, per-string level, sustain, tone, synthesized jawari strings.
3. **Tabla**: lookahead scheduler, the 60-entry catalog (reconciled with the Milan+ manual's
   numbered list), tempo 10–600 matras/min with laya ranges, dayan/bayan levels, teep, beat
   display.
4. **Presets**: 10+ named presets, auto-save, custom thekas, JSON import/export with validation.
5. **Polish**: keyboard shortcuts, browser tests at phone and tablet sizes, offline checks.
