/**
 * Small JSON wrapper over localStorage that never throws: Safari in private mode, a full quota or
 * storage blocked by the browser must not break the instrument. Failures are reported through
 * the return value so the UI can tell the player their settings may not be saved.
 */

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStore(): KeyValueStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    // Accessing localStorage itself throws when storage is blocked.
    return null;
  }
}

export class JsonStore {
  constructor(private readonly store: KeyValueStore | null = defaultStore()) {}

  get available(): boolean {
    return this.store !== null;
  }

  read(key: string): unknown {
    if (!this.store) return undefined;
    try {
      const raw = this.store.getItem(key);
      return raw === null ? undefined : (JSON.parse(raw) as unknown);
    } catch {
      return undefined;
    }
  }

  /** Returns false when the value could not be saved (quota, blocked storage). */
  write(key: string, value: unknown): boolean {
    if (!this.store) return false;
    try {
      this.store.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  remove(key: string): void {
    try {
      this.store?.removeItem(key);
    } catch {
      // Nothing useful to do.
    }
  }
}
