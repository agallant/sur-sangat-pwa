/**
 * Sharing a theka or a preset by link. Everything travels in the URL's hash
 * (`#share=<data>`), which the browser never sends to a server: the link works offline and
 * nothing about it is stored anywhere but in the link itself.
 *
 * The data is JSON with short keys, as base64url (so the link stays short enough for a QR code).
 * A preset's settings leave out every value that is still the default: reading fills those in
 * again, as it does for anything missing from a backup file.
 * An opened link is never applied on its own: the app shows what it holds and asks first, and
 * everything in it goes through the same checks as a backup file.
 */

import { DEFAULT_SETTINGS } from './settings';
import {
  isRejected,
  sanitizePreset,
  sanitizeUserTheka,
  thekaChecker,
  type Preset,
  type Rejected,
  type Session,
  type UserTheka,
  sessionOf,
} from './library';

export const SHARE_PREFIX = '#share=';
export const SHARE_VERSION = 1;
/** Longest share data accepted from a link; real ones are a few hundred characters. */
export const MAX_SHARE_LENGTH = 8000;

interface WireTheka {
  n: string;
  tl: string;
  no: string;
  m: string[];
  bpm: number;
  /** Its ending variation, if it has one: bols and every how many cycles. */
  e?: { no: string; ev: number };
}

interface Wire {
  v: number;
  /** A theka: shared on its own, or the user theka a shared preset plays. */
  t?: WireTheka;
  /** A preset: its name and settings. */
  p?: { n: string; s: Session };
}

export type Shared =
  | { kind: 'theka'; theka: UserTheka }
  | { kind: 'preset'; preset: Preset; theka: UserTheka | null };

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(data: string): string {
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function wireTheka(t: UserTheka): WireTheka {
  return { n: t.name, tl: t.taal, no: t.notation, m: t.markers, bpm: t.defaultTempo, ...(t.ending ? { e: { no: t.ending.notation, ev: t.ending.every } } : {}) };
}

/** The hash part of a link sharing `theka`. */
export function shareTheka(theka: UserTheka): string {
  const wire: Wire = { v: SHARE_VERSION, t: wireTheka(theka) };
  return SHARE_PREFIX + toBase64Url(JSON.stringify(wire));
}

const DEFAULT_SESSION = sessionOf(DEFAULT_SETTINGS);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** `value` without what equals `fallback` (key by key in objects), or undefined if all of it does. */
export function withoutDefaults(value: unknown, fallback: unknown): unknown {
  if (isPlainObject(value) && isPlainObject(fallback)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const slim = withoutDefaults(v, fallback[k]);
      if (slim !== undefined) out[k] = slim;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return JSON.stringify(value) === JSON.stringify(fallback) ? undefined : value;
}

/** The hash part of a link sharing `preset`, with the user theka it plays (if it plays one). */
export function sharePreset(preset: Preset, theka: UserTheka | null): string {
  const wire: Wire = { v: SHARE_VERSION, p: { n: preset.name, s: (withoutDefaults(preset.session, DEFAULT_SESSION) ?? {}) as Session }, ...(theka ? { t: wireTheka(theka) } : {}) };
  return SHARE_PREFIX + toBase64Url(JSON.stringify(wire));
}

/** Whether a share hash is short enough for `readShare` to accept, so the link can be offered. */
export function fitsInLink(hash: string): boolean {
  return hash.length - SHARE_PREFIX.length <= MAX_SHARE_LENGTH;
}

/** A full link for the app at `base` (e.g. https://user.github.io/sur-sangat-pwa/). */
export function shareUrl(base: string, hash: string): string {
  return base.replace(/#.*$/, '') + hash;
}

export function isShareHash(hash: string): boolean {
  return hash.startsWith(SHARE_PREFIX);
}

/** Reads a shared link's hash. Returns what it holds, or why it can't be used. */
export function readShare(hash: string): Shared | Rejected {
  const what = 'This link';
  if (!isShareHash(hash)) return { what, reason: 'it is not a SurSangat share link' };
  const data = hash.slice(SHARE_PREFIX.length);
  if (data.length === 0 || data.length > MAX_SHARE_LENGTH || !/^[\w-]+$/.test(data)) return { what, reason: 'it is damaged or incomplete' };
  let wire: unknown;
  try {
    wire = JSON.parse(fromBase64Url(data));
  } catch {
    return { what, reason: 'it is damaged or incomplete' };
  }
  if (typeof wire !== 'object' || wire === null) return { what, reason: 'it is damaged or incomplete' };
  const w = wire as Partial<Wire>;
  if (w.v !== SHARE_VERSION) return { what, reason: 'it was made by a newer version of the app; update it and try again' };

  let theka: UserTheka | null = null;
  if (w.t !== undefined) {
    const t = w.t as Partial<WireTheka> | null;
    // An ending goes through the same checks as one in a backup file; one that isn't an object is
    // passed on as it is, so those checks refuse it.
    const e = t && typeof t === 'object' ? (t.e as unknown) : undefined;
    const ending = e !== null && typeof e === 'object' ? { notation: (e as { no?: unknown }).no, every: (e as { ev?: unknown }).ev } : e;
    const raw = t && typeof t === 'object' ? { name: t.n, taal: t.tl, notation: t.no, markers: t.m, defaultTempo: t.bpm, ending } : null;
    const checked = sanitizeUserTheka(raw);
    if (isRejected(checked)) return checked;
    theka = checked;
  }
  if (w.p !== undefined) {
    const p = w.p as { n?: unknown; s?: unknown } | null;
    const raw = p && typeof p === 'object' ? { name: p.n, session: p.s } : null;
    // The preset may play the shared theka: point it at the copy this link brings.
    const session = raw?.session as { tabla?: { thekaId?: unknown } } | undefined;
    if (theka && session?.tabla && typeof session.tabla === 'object') session.tabla.thekaId = theka.id;
    const preset = sanitizePreset(raw, thekaChecker(theka ? [theka] : []));
    if (isRejected(preset)) return preset;
    return { kind: 'preset', preset, theka };
  }
  if (theka) return { kind: 'theka', theka };
  return { what, reason: 'it holds nothing to add' };
}
