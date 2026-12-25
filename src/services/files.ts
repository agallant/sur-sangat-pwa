/**
 * Saving and opening files without a server. Saving prefers the share sheet where it can carry
 * files (iOS and Android, where a plain download from an installed app is unreliable) and falls
 * back to a download link elsewhere.
 */

export async function saveTextFile(name: string, text: string, type = 'application/json'): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = new Blob([text], { type });
  const file = typeof File === 'function' ? new File([blob], name, { type }) : null;
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (coarse && file && nav.canShare?.({ files: [file] }) && typeof nav.share === 'function') {
    try {
      await nav.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      // The player closed the share sheet: that's a choice, not a failure.
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      // Otherwise fall through to a download.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

/** A file name with today's date: sursangat-backup-2026-12-16.json */
export function datedName(base: string, now = new Date(), ext = 'json'): string {
  const d = now.toISOString().slice(0, 10);
  return `${base}-${d}.${ext}`;
}
