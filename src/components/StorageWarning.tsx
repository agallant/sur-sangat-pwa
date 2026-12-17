import { settingsSaved } from '../state/store';

/** Says so when the last save to this device failed: what's on screen is then not kept. */
export function StorageWarning() {
  if (settingsSaved.value) return null;
  return (
    <div class="banner banner--warn" role="alert">
      <span>
        Changes can't be saved on this device right now (storage is full or blocked, as in private
        browsing). They'll be lost when the app closes.
      </span>
    </div>
  );
}
