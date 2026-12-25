import { useSignal } from '@preact/signals';
import { clearPracticeLog, goalReached, practiceLog, practiceSaved, sessionSeconds } from '../app/practice';
import { Slider } from '../components/Slider';
import { datedName, saveTextFile } from '../services/files';
import { dailyTotals, formatClock, formatDuration, streak, toCsv } from '../state/practice';
import { GOAL_MAX_MINUTES } from '../state/settings';
import { settings, updateSettings } from '../state/store';

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const WHEN = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Week() {
  const now = Date.now();
  const days = dailyTotals(practiceLog.value, now, 7);
  const most = Math.max(60, ...days.map((d) => d.seconds));
  return (
    <ol class="week" aria-label="Practice over the last seven days">
      {days.map((d) => {
        const [y, m, day] = d.day.split('-').map(Number) as [number, number, number];
        const label = WEEKDAY.format(new Date(y, m - 1, day, 12));
        return (
          <li key={d.day} class="week__day">
            <span class="week__bar" style={{ blockSize: `${Math.round((d.seconds / most) * 100)}%` }} aria-hidden="true" />
            <span class="week__label">{label}</span>
            <span class="week__value">{d.seconds > 0 ? formatDuration(d.seconds) : '—'}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** The practice timer's goal, today's and this week's practice, and the session log. */
export function PracticeScreen() {
  const confirmClear = useSignal(false);
  const message = useSignal('');
  const log = practiceLog.value;
  const now = Date.now();
  const today = dailyTotals(log, now, 1)[0]!.seconds;
  const days = streak(log, now);
  const goal = settings.value.practice.goalMinutes;
  const recent = log.slice(-30).reverse();

  const exportCsv = async () => {
    try {
      const r = await saveTextFile(datedName('sursangat-practice', new Date(), 'csv'), toCsv(log), 'text/csv');
      message.value = r === 'cancelled' ? '' : r === 'shared' ? 'Shared.' : 'Downloaded.';
    } catch {
      message.value = 'Could not save the file.';
    }
  };

  return (
    <div class="app">
      <header class="topbar">
        <a class="btn" href="#">
          ← Studio
        </a>
        <h1 class="topbar__title">Practice</h1>
        <span />
      </header>
      {!practiceSaved.value && (
        <div class="banner banner--warn" role="alert">
          <span>The practice log couldn't be saved on this device (private browsing or full storage).</span>
        </div>
      )}
      <main class="settings">
        <section class="panel" aria-labelledby="timer-title">
          <h2 id="timer-title" class="panel__title">
            Session timer
          </h2>
          <p class="timer" aria-live="off">
            <span class="timer__clock">{formatClock(sessionSeconds.value)}</span>
            <span class="timer__label">{sessionSeconds.value > 0 ? 'playing time this session' : 'starts when you play'}</span>
          </p>
          <Slider
            label="Goal per session"
            value={goal}
            min={0}
            max={GOAL_MAX_MINUTES}
            step={5}
            onChange={(goalMinutes) => updateSettings((s) => ({ ...s, practice: { goalMinutes: Math.round(goalMinutes) } }))}
            format={(v) => (v === 0 ? 'none' : `${v} min`)}
          />
          {goal > 0 && (
            <p class="note" role="status">
              {goalReached.value ? `Goal reached: ${goal} minutes. Well played.` : `The studio shows when you reach ${goal} minutes.`}
            </p>
          )}
          <p class="note">
            Time counts while anything plays. A pause of up to two minutes continues the same
            session; sessions under half a minute aren't logged.
          </p>
        </section>

        <section class="panel" aria-labelledby="week-title">
          <h2 id="week-title" class="panel__title">
            This week
          </h2>
          <dl class="facts">
            <dt>Today</dt>
            <dd>{today > 0 ? formatDuration(today) : 'not yet'}</dd>
            <dt>Streak</dt>
            <dd>{days === 0 ? '—' : days === 1 ? '1 day' : `${days} days in a row`}</dd>
          </dl>
          <Week />
        </section>

        <section class="panel" aria-labelledby="log-title">
          <h2 id="log-title" class="panel__title">
            Sessions
          </h2>
          {recent.length === 0 ? (
            <p class="note">No sessions yet. Play the tanpura or tabla for half a minute or more and it appears here.</p>
          ) : (
            <ul class="sessions">
              {recent.map((e) => (
                <li key={e.start} class="sessions__item">
                  <span class="sessions__when">{WHEN.format(new Date(e.start))}</span>
                  <span class="sessions__len">{formatDuration(e.seconds)}</span>
                  <span class="sessions__what">
                    {e.thekas.length > 0 ? e.thekas.join(', ') : 'Tanpura'}
                    {e.tempoMin !== null && (e.tempoMin === e.tempoMax ? ` · ${e.tempoMin}` : ` · ${e.tempoMin}–${e.tempoMax}`)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p class="note">
            {log.length} {log.length === 1 ? 'session' : 'sessions'} kept on this device (the newest 1000). Safari can clear
            storage for sites not added to the home screen, so export now and then.
          </p>
          <div class="actions">
            <button type="button" class="btn" disabled={log.length === 0} onClick={() => void exportCsv()}>
              Export CSV
            </button>
            {confirmClear.value ? (
              <>
                <button
                  type="button"
                  class="btn btn--danger"
                  onClick={() => {
                    clearPracticeLog();
                    confirmClear.value = false;
                    message.value = 'Log cleared.';
                  }}
                >
                  Delete all sessions
                </button>
                <button type="button" class="btn" onClick={() => (confirmClear.value = false)}>
                  Keep them
                </button>
              </>
            ) : (
              <button type="button" class="btn" disabled={log.length === 0} onClick={() => (confirmClear.value = true)}>
                Clear log…
              </button>
            )}
          </div>
          <p class="note" role="status">
            {message.value}
          </p>
        </section>
      </main>
    </div>
  );
}
