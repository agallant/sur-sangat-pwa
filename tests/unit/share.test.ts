import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import { isRejected, sessionOf, type Preset, type UserTheka } from '../../src/state/library';
import { DEFAULT_SETTINGS } from '../../src/state/settings';
import { MAX_SHARE_LENGTH, SHARE_PREFIX, fitsInLink, isShareHash, readShare, sharePreset, shareTheka, shareUrl } from '../../src/state/share';
import { importSharedPreset, importSharedTheka, library, saveUserTheka } from '../../src/state/store';

const theka: UserTheka = {
  id: 'u-mine',
  name: 'Keherwa with Tiṭa',
  taal: 'Keherwa',
  notation: 'Dha^ Ge Na Ti | Na Ka Dhi Na_',
  markers: ['X', '0'],
  defaultTempo: 140,
  updatedAt: 1,
};

const preset = (thekaId: string): Preset => ({
  id: 'p-x',
  name: 'Evening Yaman',
  session: { ...sessionOf(DEFAULT_SETTINGS), tabla: { ...DEFAULT_SETTINGS.tabla, thekaId, tempo: 88 } },
  updatedAt: 1,
});

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('share links', () => {
  it('carry a theka through a link and back, names in any script included', () => {
    const hash = shareTheka(theka);
    expect(isShareHash(hash)).toBe(true);
    expect(hash).toMatch(/^#share=[\w-]+$/); // safe in a URL as it is
    const back = readShare(hash);
    if (isRejected(back) || back.kind !== 'theka') throw new Error('expected a theka');
    expect(back.theka).toMatchObject({ name: theka.name, taal: 'Keherwa', notation: theka.notation, markers: ['X', '0'], defaultTempo: 140 });
    expect(back.theka.id).toMatch(/^u-/);
  });

  it('carry the ending variation of a theka, and refuse a link whose ending cannot play', () => {
    const withEnding: UserTheka = { ...theka, ending: { notation: 'TiRaKiTa Dha', every: 4 } };
    const back = readShare(shareTheka(withEnding));
    if (isRejected(back) || back.kind !== 'theka') throw new Error('expected a theka');
    expect(back.theka.ending).toEqual({ notation: 'TiRaKiTa Dha', every: 4 });
    // A theka without one carries none.
    const plain = readShare(shareTheka(theka));
    if (isRejected(plain) || plain.kind !== 'theka') throw new Error('expected a theka');
    expect(plain.theka.ending).toBeUndefined();
    const t = { n: 'X', tl: 'Keherwa', no: 'Dha Ge Na Ti | Na Ka Dhi Na', m: ['X', '0'], bpm: 100 };
    const reason = (e: unknown) => {
      const r = readShare(SHARE_PREFIX + b64({ v: 1, t: { ...t, e } }));
      return isRejected(r) ? r.reason : 'accepted';
    };
    expect(reason({ no: 'Dha', ev: 3 })).toMatch(/every 1, 2, 4 or 8/);
    expect(reason({ no: Array(9).fill('Dha').join(' '), ev: 1 })).toMatch(/cycle only 8/);
    expect(reason('Dha')).toMatch(/ending variation is not readable/);
    expect(reason({ no: 5, ev: 1 })).toMatch(/ending variation is not readable/);
  });

  it('carry a preset, with its own theka when it plays one', () => {
    const plain = readShare(sharePreset(preset('t00'), null));
    if (isRejected(plain) || plain.kind !== 'preset') throw new Error('expected a preset');
    expect(plain.theka).toBeNull();
    expect(plain.preset.session.tabla).toMatchObject({ thekaId: 't00', tempo: 88 });

    const withOwn = readShare(sharePreset(preset(theka.id), theka));
    if (isRejected(withOwn) || withOwn.kind !== 'preset') throw new Error('expected a preset');
    expect(withOwn.theka!.notation).toBe(theka.notation);
    // The preset points at the theka that came with it, not at an id from someone else's phone.
    expect(withOwn.preset.session.tabla.thekaId).toBe(withOwn.theka!.id);
  });

  it('carry every setting of a preset, leaving defaults out of the link', () => {
    const d = DEFAULT_SETTINGS;
    const changed: Preset = {
      ...preset('t60'),
      session: {
        ...sessionOf(d),
        pitch: { ...d.pitch, tonic: d.pitch.tonic + 2 },
        tabla: { ...d.tabla, thekaId: 't60', tempo: 72, countIn: 4, lehra: { id: 'l8-yaman', volume: 35 }, ramp: { ...d.tabla.ramp, on: true } },
      },
    };
    const hash = sharePreset(changed, null);
    const back = readShare(hash);
    if (isRejected(back) || back.kind !== 'preset') throw new Error('expected a preset');
    expect(back.preset.session).toEqual(changed.session);
    // Only what differs from the defaults travels.
    const sent = JSON.parse(atob(hash.slice(SHARE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/'))) as { p: { s: Record<string, unknown> } };
    expect(Object.keys(sent.p.s).sort()).toEqual(['pitch', 'tabla']);
    expect(Object.keys(sent.p.s.tabla as object).sort()).toEqual(['countIn', 'lehra', 'ramp', 'tempo', 'thekaId']);
    // A preset of nothing but defaults still opens as one.
    const plain = readShare(sharePreset({ ...changed, session: sessionOf(d) }, null));
    if (isRejected(plain) || plain.kind !== 'preset') throw new Error('expected a preset');
    expect(plain.preset.session).toEqual(sessionOf(d));
  });

  it('are short enough for a QR code a phone camera reads easily', () => {
    const url = shareUrl('https://example.github.io/sur-sangat-pwa/', sharePreset(preset(theka.id), theka));
    expect(url.length).toBeLessThan(1200);
    expect(encode(url, { ecc: 'M' }).version).toBeLessThanOrEqual(25);
  });

  it('builds the link on the app address, dropping any hash already there', () => {
    expect(shareUrl('https://a.b/app/#settings', '#share=xyz')).toBe('https://a.b/app/#share=xyz');
  });

  it('know when a theka is too long for a link, so none is offered that would not open', () => {
    expect(fitsInLink(shareTheka(theka))).toBe(true);
    // The longest theka the editor accepts: 128 vibhags of 13 bols, names of 40 Devanagari letters.
    const huge: UserTheka = {
      ...theka,
      name: 'क'.repeat(40),
      taal: 'ख'.repeat(40),
      notation: Array.from({ length: 128 }, () => Array(13).fill('Dha').join(' ')).join(' | '),
      markers: ['X', ...Array<string>(127).fill('9')],
    };
    const hash = shareTheka(huge);
    expect(fitsInLink(hash)).toBe(false);
    expect(isRejected(readShare(hash))).toBe(true);
    // Whatever fits is accepted when read back.
    expect(isRejected(readShare(shareTheka(theka)))).toBe(false);
  });

  it('refuse damaged, oversized, unknown and invalid links with a reason', () => {
    const reason = (h: string) => {
      const r = readShare(h);
      return isRejected(r) ? r.reason : 'accepted';
    };
    expect(reason('#settings')).toMatch(/not a SurSangat share link/);
    expect(reason(SHARE_PREFIX)).toMatch(/damaged/);
    expect(reason(SHARE_PREFIX + 'not json')).toMatch(/damaged/);
    expect(reason(SHARE_PREFIX + '%%%')).toMatch(/damaged/);
    expect(reason(SHARE_PREFIX + 'a'.repeat(MAX_SHARE_LENGTH + 1))).toMatch(/damaged/);
    expect(reason(SHARE_PREFIX + b64({ v: 99, t: {} }))).toMatch(/newer version/);
    expect(reason(SHARE_PREFIX + b64({ v: 1 }))).toMatch(/nothing to add/);
    expect(reason(SHARE_PREFIX + b64({ v: 1, t: { n: 'Bad', tl: 'x', no: 'Dha Zap', m: ['X'], bpm: 100 } }))).toMatch(/Unknown bol "Zap"/);
    expect(reason(SHARE_PREFIX + b64({ v: 1, p: { n: '', s: {} } }))).toMatch(/no name/);
  });

  it('never lets a link set values outside what the app accepts', () => {
    const wild = { ...preset('t00'), session: { ...preset('t00').session, tabla: { ...preset('t00').session.tabla, tempo: 99999, thekaId: 'u-elsewhere' } } };
    const r = readShare(sharePreset(wild, null));
    if (isRejected(r) || r.kind !== 'preset') throw new Error('expected a preset');
    expect(r.preset.session.tabla.tempo).toBeLessThanOrEqual(600);
    expect(r.preset.session.tabla.thekaId).toBe('t00'); // an unknown theka falls back to the default
  });
});

describe('adding what a link shares', () => {
  it('adds a theka once: a second import finds the copy you have', () => {
    const before = library.peek().thekas.length;
    const first = importSharedTheka({ ...theka, id: 'u-1' });
    expect(first).toMatchObject({ ok: true, existing: false });
    const again = importSharedTheka({ ...theka, id: 'u-2', name: 'Renamed by a friend' });
    expect(again).toEqual({ ok: true, id: first.ok ? first.id : '', existing: true });
    expect(library.peek().thekas.length).toBe(before + 1);
  });

  it('keeps a shared ending, and counts the same bols with another ending as another theka', () => {
    const bols = { ...theka, notation: 'Dha Dhin Dhin Dha | Dha Tin Tin Ta', markers: ['X', '0'] };
    const plain = importSharedTheka({ ...bols, id: 'u-p' });
    const ended = importSharedTheka({ ...bols, id: 'u-e', ending: { notation: 'TiRaKiTa Dha', every: 2 } });
    expect(plain).toMatchObject({ ok: true, existing: false });
    expect(ended).toMatchObject({ ok: true, existing: false });
    const added = library.peek().thekas.find((x) => ended.ok && x.id === ended.id)!;
    expect(added.ending).toEqual({ notation: 'TiRaKiTa Dha', every: 2 });
    // The same ending again is the copy you have.
    expect(importSharedTheka({ ...bols, id: 'u-e2', ending: { notation: 'TiRaKiTa Dha', every: 2 } })).toMatchObject({ existing: true, id: ended.ok ? ended.id : '' });
  });

  it('adds a preset with its theka, pointing at the copy on this device', () => {
    const own = { ...theka, notation: 'Dha Dhin Na | Ta Tin Na', markers: ['X', '0'], name: 'My Dadra' };
    const r = importSharedPreset(preset('u-from-link'), own);
    expect(r.ok).toBe(true);
    const added = library.peek().presets.find((p) => r.ok && p.id === r.id)!;
    const thekaOnDevice = library.peek().thekas.find((t) => t.notation === own.notation)!;
    expect(added.session.tabla.thekaId).toBe(thekaOnDevice.id);
  });

  it('says why when there is no room', () => {
    while (library.peek().thekas.length < 50) saveUserTheka({ name: `T${library.peek().thekas.length}`, taal: 'x', notation: `Dha ${'Na '.repeat(library.peek().thekas.length % 7)}`.trim() + ` Ta${'-Ta'.repeat(library.peek().thekas.length % 9)}`, markers: ['X'], defaultTempo: 100 });
    const r = importSharedTheka({ ...theka, notation: 'Tin Tin Na | Dhi Na | Dhi Na', markers: ['0', '1', '2'] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/50 thekas/);
  });
});
