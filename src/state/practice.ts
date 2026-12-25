/**
 * The practice log: how long, and on which days, the player practised. Kept on this device only,
 * separate from settings, and exportable as CSV.
 *
 * A session is time with any instrument playing. Short gaps (a pause to retune, a phone call of
 * under two minutes) continue the same session; the time counted is playing time, not the gap.
 * Sessions shorter than half a minute aren't logged (a quick listen to a preset isn't practice).
 */

export interface PracticeEntry {
  /** Start, in milliseconds since the epoch. */
  start: number;
  /** Seconds of playing time. */
  seconds: number;
  /** Theka names heard in the session, in order, without repeats. */
  thekas: string[];
  /** Slowest and fastest tabla tempo heard, or null if the tabla didn't play. */
  tempoMin: number | null;
  tempoMax: number | null;
}

export const MAX_ENTRIES = 1000;
/** A pause up to this long continues the session. */
export const RESUME_GAP_MS = 2 * 60 * 1000;
/** Sessions shorter than this aren't logged. */
export const MIN_SESSION_S = 30;
/** Longest session the stored log accepts: far beyond any real session, which a pause ends. */
export const MAX_SESSION_S = 31 * 24 * 3600;
/** Most theka names kept for one session (well above what a session plays). */
export const MAX_THEKAS = 100;
/** Longest theka name kept. */
const MAX_NAME = 80;

/** What is playing at a moment, as the tracker needs it. */
export interface PlayingState {
  playing: boolean;
  /** The theka's name and tempo when the tabla is playing, else null. */
  tabla: { theka: string; tempo: number } | null;
}

interface OpenSession {
  start: number;
  /** Playing time banked before the current stretch. */
  banked: number;
  /** When the current playing stretch started, or null while paused. */
  since: number | null;
  /** When playing last stopped. */
  pausedAt: number | null;
  thekas: string[];
  tempoMin: number | null;
  tempoMax: number | null;
  /** What the tabla plays now, or null when it isn't playing. */
  current: { theka: string; tempo: number } | null;
}

/** Turns play/stop changes into log entries. Times are passed in, so it is testable. */
export class PracticeTracker {
  private open: OpenSession | null = null;

  constructor(private readonly onEntry: (entry: PracticeEntry) => void) {}

  /** Seconds of playing time in the current session (0 when there is none). */
  elapsed(now: number): number {
    const o = this.open;
    if (!o) return 0;
    return (o.banked + (o.since === null ? 0 : now - o.since)) / 1000;
  }

  /** Call on every change of what is playing (and whenever the tabla's theka or tempo changes). */
  update(state: PlayingState, now: number): void {
    this.expire(now);
    let o = this.open;
    if (state.playing) {
      if (!o) {
        o = { start: now, banked: 0, since: now, pausedAt: null, thekas: [], tempoMin: null, tempoMax: null, current: null };
        this.open = o;
      } else if (o.since === null) {
        o.since = now;
        o.pausedAt = null;
      }
      o.current = state.tabla;
      if (state.tabla) {
        const name = state.tabla.theka.slice(0, MAX_NAME);
        if (o.thekas.length < MAX_THEKAS && !o.thekas.includes(name)) o.thekas.push(name);
        o.tempoMin = o.tempoMin === null ? state.tabla.tempo : Math.min(o.tempoMin, state.tabla.tempo);
        o.tempoMax = o.tempoMax === null ? state.tabla.tempo : Math.max(o.tempoMax, state.tabla.tempo);
      }
    } else if (o && o.since !== null) {
      o.banked += now - o.since;
      o.since = null;
      o.pausedAt = now;
    }
  }

  /**
   * Ends a paused session once the resume window has passed, and splits one that reaches the
   * longest session the log keeps. Call now and then (and on hide).
   */
  expire(now: number): void {
    const limit = MAX_SESSION_S * 1000;
    let o = this.open;
    // Played without a break past the limit: log the first part, carry on in a new session.
    while (o && o.since !== null && o.banked + (now - o.since) >= limit) {
      const cut = o.since + (limit - o.banked);
      o.banked = limit;
      this.close();
      // The new part starts with what is playing at the cut.
      const c = o.current;
      o = { start: cut, banked: 0, since: cut, pausedAt: null, thekas: c ? [c.theka.slice(0, MAX_NAME)] : [], tempoMin: c?.tempo ?? null, tempoMax: c?.tempo ?? null, current: c };
      this.open = o;
    }
    if (o && o.since === null && o.pausedAt !== null && now - o.pausedAt > RESUME_GAP_MS) this.close();
  }

  /** Ends the session now (closing the app), logging it if it was long enough. */
  flush(now: number): void {
    this.expire(now);
    const o = this.open;
    if (!o) return;
    if (o.since !== null) {
      o.banked += now - o.since;
      o.since = null;
    }
    this.close();
  }

  /** Forgets the current session without logging it (the log was cleared). */
  discard(): void {
    this.open = null;
  }

  /** The entry the session would log if it ended now, or null if it wouldn't be logged. */
  snapshot(now: number): PracticeEntry | null {
    this.expire(now); // a session past the longest the log keeps is split first, so this is valid
    const o = this.open;
    if (!o) return null;
    return entryOf(o, o.banked + (o.since === null ? 0 : now - o.since));
  }

  private close(): void {
    const o = this.open;
    this.open = null;
    if (!o) return;
    const entry = entryOf(o, o.banked);
    if (entry) this.onEntry(entry);
  }
}

function entryOf(o: OpenSession, playedMs: number): PracticeEntry | null {
  // Compare before rounding: 29.5 s of playing is under the minimum.
  if (playedMs < MIN_SESSION_S * 1000) return null;
  return { start: o.start, seconds: Math.round(playedMs / 1000), thekas: [...o.thekas], tempoMin: o.tempoMin, tempoMax: o.tempoMax };
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Valid entries from anything stored, oldest first, at most MAX_ENTRIES (the newest). */
export function sanitizeLog(input: unknown): PracticeEntry[] {
  if (!Array.isArray(input)) return [];
  const out: PracticeEntry[] = [];
  for (const raw of input) {
    if (typeof raw !== 'object' || raw === null) continue;
    const o = raw as Record<string, unknown>;
    const start = num(o.start);
    const seconds = num(o.seconds);
    if (start === null || seconds === null || start <= 0 || seconds <= 0 || seconds > MAX_SESSION_S) continue;
    const thekas = Array.isArray(o.thekas) ? o.thekas.filter((t): t is string => typeof t === 'string').map((t) => t.slice(0, MAX_NAME)).slice(0, MAX_THEKAS) : [];
    const tMin = num(o.tempoMin);
    const tMax = num(o.tempoMax);
    out.push({ start, seconds: Math.round(seconds), thekas, tempoMin: tMin, tempoMax: tMax });
  }
  out.sort((a, b) => a.start - b.start);
  return out.slice(-MAX_ENTRIES);
}

/** Adds an entry, keeping the newest MAX_ENTRIES. */
export function addEntry(log: readonly PracticeEntry[], entry: PracticeEntry): PracticeEntry[] {
  return [...log, entry].slice(-MAX_ENTRIES);
}

/** Local calendar day of a time, as "YYYY-MM-DD". */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Seconds practised on each of the last `days` local days, oldest first, ending today. */
export function dailyTotals(log: readonly PracticeEntry[], now: number, days = 7): { day: string; seconds: number }[] {
  const totals = new Map<string, number>();
  for (const e of log) totals.set(dayKey(e.start), (totals.get(dayKey(e.start)) ?? 0) + e.seconds);
  const out: { day: string; seconds: number }[] = [];
  const today = new Date(now);
  for (let i = days - 1; i >= 0; i--) {
    // Step by calendar days, not 24 h, so daylight-saving changes don't skip or repeat a day.
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12);
    const key = dayKey(d.getTime());
    out.push({ day: key, seconds: totals.get(key) ?? 0 });
  }
  return out;
}

/** Consecutive days with practice, ending today (or yesterday, if today has none yet). */
export function streak(log: readonly PracticeEntry[], now: number): number {
  const days = new Set(log.map((e) => dayKey(e.start)));
  const today = new Date(now);
  let i = days.has(dayKey(now)) ? 0 : 1;
  let count = 0;
  for (;;) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12);
    if (!days.has(dayKey(d.getTime()))) return count;
    count++;
    i++;
  }
}

/** "1 h 05 min", "12 min", "45 s". */
export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** "12:34" or "1:02:03" for a running timer. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const p = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h > 0 ? `${h}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
}

function csvField(v: string): string {
  // Quote everything; neutralize a leading formula character so a spreadsheet shows it as text.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** The log as CSV, one session per row, local date and time. */
export function toCsv(log: readonly PracticeEntry[]): string {
  const rows = [['Date', 'Start', 'Minutes', 'Thekas', 'Slowest tempo', 'Fastest tempo'].map(csvField).join(',')];
  for (const e of log) {
    const d = new Date(e.start);
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    rows.push(
      [dayKey(e.start), time, (e.seconds / 60).toFixed(1), e.thekas.join('; '), e.tempoMin?.toString() ?? '', e.tempoMax?.toString() ?? '']
        .map(csvField)
        .join(','),
    );
  }
  return rows.join('\r\n') + '\r\n';
}
