import { describe, expect, it } from 'vitest';
import {
  MAX_ENTRIES,
  MAX_SESSION_S,
  MAX_THEKAS,
  PracticeTracker,
  RESUME_GAP_MS,
  addEntry,
  dailyTotals,
  dayKey,
  formatClock,
  formatDuration,
  sanitizeLog,
  streak,
  toCsv,
  type PracticeEntry,
} from '../../src/state/practice';

const S = 1000;
const MIN = 60 * S;
const on = (theka?: string, tempo = 120) => ({ playing: true, tabla: theka ? { theka, tempo } : null });
const off = { playing: false, tabla: null };

function tracker() {
  const entries: PracticeEntry[] = [];
  return { t: new PracticeTracker((e) => entries.push(e)), entries };
}

describe('PracticeTracker', () => {
  it('logs playing time, not the gaps of a short pause', () => {
    const { t, entries } = tracker();
    const t0 = Date.UTC(2026, 0, 5, 9);
    t.update(on('Teentaal', 100), t0);
    t.update(off, t0 + 10 * MIN);
    t.update(on('Teentaal', 140), t0 + 11 * MIN); // back after a minute: same session
    expect(t.elapsed(t0 + 12 * MIN)).toBeCloseTo(11 * 60, 6);
    t.update(off, t0 + 21 * MIN);
    t.expire(t0 + 21 * MIN + RESUME_GAP_MS + S);
    expect(entries).toEqual([{ start: t0, seconds: 20 * 60, thekas: ['Teentaal'], tempoMin: 100, tempoMax: 140 }]);
    expect(t.elapsed(t0 + 30 * MIN)).toBe(0);
  });

  it('starts a new session after a long pause', () => {
    const { t, entries } = tracker();
    t.update(on(), 0 + 1);
    t.update(off, 5 * MIN);
    t.update(on('Jhaptaal'), 5 * MIN + RESUME_GAP_MS + S);
    expect(entries).toHaveLength(1);
    t.flush(20 * MIN);
    expect(entries).toHaveLength(2);
    expect(entries[1]!.thekas).toEqual(['Jhaptaal']);
    expect(entries[0]!.tempoMin).toBeNull(); // tanpura only
  });

  it('skips sessions under half a minute', () => {
    const { t, entries } = tracker();
    t.update(on(), 1);
    t.update(off, 20 * S);
    t.flush(10 * MIN);
    expect(entries).toEqual([]);
  });

  it('notes every theka heard, once each', () => {
    const { t, entries } = tracker();
    t.update(on('Teentaal'), 1);
    t.update(on('Ektaal', 40), 2 * MIN);
    t.update(on('Teentaal', 200), 4 * MIN);
    t.flush(6 * MIN);
    expect(entries[0]).toMatchObject({ thekas: ['Teentaal', 'Ektaal'], tempoMin: 40, tempoMax: 200 });
  });

  it('checks the minimum before rounding', () => {
    const { t, entries } = tracker();
    t.update(on(), 0);
    t.flush(29.5 * S); // would round to 30
    t.update(on(), 10 * MIN);
    t.flush(10 * MIN + 30 * S);
    expect(entries.map((e) => e.seconds)).toEqual([30]);
  });

  it('forgets the current session when discarded', () => {
    const { t, entries } = tracker();
    t.update(on(), 0);
    t.update(off, 5 * MIN);
    t.discard();
    t.expire(10 * MIN);
    t.flush(10 * MIN);
    expect(entries).toEqual([]);
    expect(t.elapsed(10 * MIN)).toBe(0);
  });

  it('snapshots the session as it would be logged, without ending it', () => {
    const { t, entries } = tracker();
    t.update(on('Teentaal'), 0);
    expect(t.snapshot(20 * S)).toBeNull(); // too short to log
    expect(t.snapshot(2 * MIN)).toMatchObject({ start: 0, seconds: 120, thekas: ['Teentaal'] });
    t.update(off, 3 * MIN);
    expect(t.snapshot(4 * MIN)).toMatchObject({ seconds: 180 }); // the pause doesn't count
    expect(entries).toEqual([]);
    t.update(on(), 4 * MIN); // still within the resume window: the same session
    t.flush(5 * MIN);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ start: 0, seconds: 240 });
  });
});

describe('practice log', () => {
  it('keeps a session longer than a day through a reload', () => {
    const T0 = Date.UTC(2026, 0, 5, 9);
    const { t, entries } = tracker();
    t.update(on(), T0);
    t.flush(T0 + 25 * 3600 * S);
    expect(sanitizeLog(JSON.parse(JSON.stringify(entries)))[0]!.seconds).toBe(25 * 3600);
    expect(sanitizeLog([{ start: T0, seconds: MAX_SESSION_S + 1, thekas: [] }])).toEqual([]);
  });

  it('splits a session at the longest the log keeps, so every part survives a reload', () => {
    const T0 = Date.UTC(2026, 0, 5, 9);
    const DAY = 24 * 3600 * S;
    const { t, entries } = tracker();
    t.update(on('Teentaal'), T0);
    t.flush(T0 + 40 * DAY);
    expect(entries.map((e) => e.seconds)).toEqual([MAX_SESSION_S, 40 * 24 * 3600 - MAX_SESSION_S]);
    expect(entries[1]).toMatchObject({ start: T0 + MAX_SESSION_S * S, thekas: ['Teentaal'] });
    expect(sanitizeLog(JSON.parse(JSON.stringify(entries)))).toEqual(entries);
  });

  it('splits a session past the limit before taking a snapshot of it', () => {
    const T0 = Date.UTC(2026, 0, 5, 9);
    const DAY = 24 * 3600 * S;
    const { t, entries } = tracker();
    t.update(on('Teentaal'), T0);
    const snap = t.snapshot(T0 + 32 * DAY);
    expect(entries.map((e) => e.seconds)).toEqual([MAX_SESSION_S]);
    expect(snap).toMatchObject({ start: T0 + MAX_SESSION_S * S, seconds: 24 * 3600 });
    expect(sanitizeLog([snap])).toEqual([snap]);
  });

  it('starts the new part with the theka and tempo playing at the split, or none', () => {
    const T0 = Date.UTC(2026, 0, 5, 9);
    const DAY = 24 * 3600 * S;
    const a = tracker();
    a.t.update(on('Teentaal', 100), T0);
    a.t.update(on('Ektaal', 60), T0 + DAY);
    a.t.update(on('Teentaal', 120), T0 + 2 * DAY); // back to the first theka
    a.t.flush(T0 + 32 * DAY);
    expect(a.entries[1]).toMatchObject({ thekas: ['Teentaal'], tempoMin: 120, tempoMax: 120 });
    const b = tracker();
    b.t.update(on('Teentaal'), T0);
    b.t.update(on(), T0 + DAY); // tabla stops, tanpura plays on
    b.t.flush(T0 + 32 * DAY);
    expect(b.entries[1]).toMatchObject({ thekas: [], tempoMin: null, tempoMax: null });
  });

  it('keeps every theka a session can record through a reload', () => {
    const T0 = Date.UTC(2026, 0, 5, 9);
    const { t, entries } = tracker();
    for (let i = 0; i < 30; i++) t.update(on(`Theka ${i}`), T0 + i * S);
    t.flush(T0 + 10 * MIN);
    expect(entries[0]!.thekas).toHaveLength(30);
    expect(sanitizeLog(JSON.parse(JSON.stringify(entries)))[0]!.thekas).toEqual(entries[0]!.thekas);
    const many = tracker();
    for (let i = 0; i < MAX_THEKAS + 5; i++) many.t.update(on(`Theka ${i}`), T0 + i * S);
    many.t.flush(T0 + 10 * MIN);
    expect(many.entries[0]!.thekas).toHaveLength(MAX_THEKAS);
  });

  const day = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();

  it('keeps valid entries only, sorted, newest MAX_ENTRIES', () => {
    const log = sanitizeLog([{ start: 5, seconds: 60 }, 'x', { start: 1, seconds: 120, thekas: ['A', 3] }, { start: 2, seconds: -1 }, { start: 3, seconds: 1e9 }]);
    expect(log).toEqual([
      { start: 1, seconds: 120, thekas: ['A'], tempoMin: null, tempoMax: null },
      { start: 5, seconds: 60, thekas: [], tempoMin: null, tempoMax: null },
    ]);
    expect(sanitizeLog('nope')).toEqual([]);
    let big: PracticeEntry[] = [];
    for (let i = 1; i <= MAX_ENTRIES + 5; i++) big = addEntry(big, { start: i, seconds: 60, thekas: [], tempoMin: null, tempoMax: null });
    expect(big).toHaveLength(MAX_ENTRIES);
    expect(big[0]!.start).toBe(6);
  });

  it('totals each local day and counts the streak', () => {
    const e = (start: number, seconds: number): PracticeEntry => ({ start, seconds, thekas: [], tempoMin: null, tempoMax: null });
    const log = [e(day(2026, 3, 1), 600), e(day(2026, 3, 3), 300), e(day(2026, 3, 4, 8), 120), e(day(2026, 3, 4, 20), 60), e(day(2026, 3, 5), 900)];
    const totals = dailyTotals(log, day(2026, 3, 5, 22), 5);
    expect(totals).toEqual([
      { day: '2026-03-01', seconds: 600 },
      { day: '2026-03-02', seconds: 0 },
      { day: '2026-03-03', seconds: 300 },
      { day: '2026-03-04', seconds: 180 },
      { day: '2026-03-05', seconds: 900 },
    ]);
    expect(streak(log, day(2026, 3, 5, 22))).toBe(3);
    // Nothing yet today: the streak up to yesterday still counts.
    expect(streak(log, day(2026, 3, 6, 9))).toBe(3);
    expect(streak(log, day(2026, 3, 8))).toBe(0);
    expect(dayKey(day(2026, 12, 31, 23))).toBe('2026-12-31');
  });

  it('formats durations and clocks', () => {
    expect(formatDuration(45)).toBe('45 s');
    expect(formatDuration(12 * 60 + 20)).toBe('12 min');
    expect(formatDuration(65 * 60)).toBe('1 h 05 min');
    expect(formatClock(754)).toBe('12:34');
    expect(formatClock(3723)).toBe('1:02:03');
  });

  it('exports CSV that a spreadsheet reads as text', () => {
    const csv = toCsv([{ start: day(2026, 3, 5, 7), seconds: 1500, thekas: ['=HYPERLINK("x")', 'Teen "1"'], tempoMin: 80, tempoMax: 120 }]);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('"Date","Start","Minutes","Thekas","Slowest tempo","Fastest tempo"');
    expect(lines[1]).toBe(`"2026-03-05","07:00","25.0","'=HYPERLINK(""x""); Teen ""1""","80","120"`);
  });
});
