/**
 * The built-in theka library: 60 entries, numbered as on the reference device (00–16, 20–25,
 * 30–33, 40–47, 50–59, 60–74). The device's manual lists only names, so the bols here come from
 * standard published notation where the theka is well established, and are marked `traditional`.
 *
 * Where there is no single reliable published theka (numbered variants such as "Teen 3", and
 * regional or rarer taals), the entry is an original practice pattern written for this app,
 * marked `practice` and labelled as such in the interface. These follow the taal's usual matra
 * count and vibhag structure, with lighter strokes in khali vibhags, but are not traditional
 * compositions. docs/TAALS.md lists every entry with its source and caveats.
 */

import { parseEnding, parseTheka, type ParsedTheka } from './notation';
import type { Tradition } from './bols';
import { angaMarkers, parseAngas } from './carnatic';

export type Provenance = 'traditional' | 'practice';

export interface ThekaSpec {
  /** Stable id, used in settings and presets. */
  id: string;
  /** The device-style number ("00"–"74"); empty for custom thekas. */
  number: string;
  /** Short name as it appears in the list ("Teen 1"). */
  name: string;
  /** The taal it belongs to ("Teentaal"). */
  taal: string;
  notation: string;
  /** Vibhag markers in order: X (sam), 0 (khali), or tali numbers. */
  markers: string[];
  provenance: Provenance;
  /** A comfortable starting tempo, in matras per minute. */
  defaultTempo: number;
  note?: string;
  /** Carnatic talas: played on the mridangam, counted by angas ("I4 O O"). */
  tradition?: Tradition;
  angas?: string;
  /** An ending variation: bols for the last matras, played every `every` cycles. */
  ending?: { notation: string; every: number };
}

export interface Theka extends ThekaSpec {
  parsed: ParsedTheka;
}

const PRACTICE = 'Original practice pattern written for SurSangat, not a traditional composition.';

function entry(
  number: string,
  name: string,
  taal: string,
  notation: string,
  markers: string,
  provenance: Provenance,
  defaultTempo: number,
  note?: string,
): ThekaSpec {
  const n = provenance === 'practice' ? [PRACTICE, note].filter(Boolean).join(' ') : note;
  return { id: `t${number}`, number, name, taal, notation, markers: markers.split(' '), provenance, defaultTempo, ...(n ? { note: n } : {}) };
}

const TEEN = 'Dha Dhin Dhin Dha | Dha Dhin Dhin Dha | Dha Tin Tin Ta | Ta Dhin Dhin Dha';
const EKTAAL = 'Dhin Dhin | DhaGe TiRaKiTa | Tu Na | Kat Ta | DhaGe TiRaKiTa | Dhi Na';
const UNVERIFIED_COUNT = 'Its matra count varies between sources; this follows the most common one.';

export const THEKA_SPECS: readonly ThekaSpec[] = [
  // 00–16: sixteen and fourteen matra taals
  entry('00', 'Teen 1', 'Teentaal', TEEN, 'X 2 0 3', 'traditional', 120),
  entry('01', 'Teen 2', 'Teentaal', 'Dha Dhin Dhin DhaGe | Dha Dhin Dhin DhaGe | Dha Tin Tin TaKe | Ta Dhin Dhin DhaGe', 'X 2 0 3', 'practice', 120, 'Teentaal with a Ge/Ke lead-in to each vibhag.'),
  entry('02', 'Teen 3', 'Teentaal', 'Dha DhinNa DhinNa DhaGe | Dha DhinNa DhinNa DhaGe | Dha TinNa TinNa TaKe | Ta DhinNa DhinNa DhaGe', 'X 2 0 3', 'practice', 90, 'Teentaal with off-beat fillers.'),
  entry('03', 'Teen 4', 'Teentaal', 'DhaDhin DhinDha DhaDhin DhinDha | DhaTin TinTa TaDhin DhinDha | DhaDhin DhinDha DhaDhin DhinDha | DhaTin TinTa TaDhin DhinDha', 'X 2 0 3', 'practice', 80, 'The Teentaal theka in dugun (two bols per matra), for practising layakari.'),
  entry('04', 'Teen 5', 'Teentaal', 'Dha TiRaKiTa Dhin Dha | Dha Dhin Dhin Dha | Dha TiRaKiTa Tin Ta | Ta Dhin Dhin Dha', 'X 2 0 3', 'practice', 100),
  entry('05', 'Teen 6', 'Teentaal', 'DhaGe NaDha TiRaKiTa DhinNa | DhaGe NaDha TiRaKiTa DhinNa | TaKe NaTa TiRaKiTa TinNa | DhaGe NaDha TiRaKiTa DhinNa', 'X 2 0 3', 'practice', 80, 'A rela-like filled theka.'),
  entry('06', 'Tilwada', 'Tilwada', 'Dha TiRaKiTa Dhin Dhin | Dha Dha Tin Tin | Ta TiRaKiTa Dhin Dhin | Dha Dha Dhin Dhin', 'X 2 0 3', 'traditional', 40),
  entry('07', 'Addha Teen', 'Addha Teentaal', 'Dha Dhin S Dha | Dha Dhin S Dha | Dha Tin S Ta | Ta Dhin S Dha', 'X 2 0 3', 'traditional', 100),
  entry('08', 'Chachar', 'Chachar', 'Dha Dhin-Dha S | Dha DhaGe Tin S | Ta Tin-Ta S | Dha DhaGe Dhin S', 'X 2 0 3', 'practice', 90, `Counted here in 14 matras (3+4+3+4), like Deepchandi. ${UNVERIFIED_COUNT}`),
  entry('09', 'Punjabi', 'Punjabi', 'Dha S-Dhin S-Dha Dha | Dha S-Dhin S-Dha Dha | Ta S-Tin S-Ta Ta | Dha S-Dhin S-Dha Dha', 'X 2 0 3', 'practice', 100, 'A Teentaal-based swinging theka in 16 matras.'),
  entry('10', 'Deepchandi 1', 'Deepchandi', 'Dha Dhin S | Dha Dha Tin S | Ta Tin S | Dha Dha Dhin S', 'X 2 0 3', 'traditional', 90),
  entry('11', 'Deepchandi 2', 'Deepchandi', 'Dha DhinNa S-Dha | Dha DhaGe Tin S | Ta TinNa S-Ta | Dha DhaGe Dhin S', 'X 2 0 3', 'practice', 90),
  entry('12', 'Dhamar', 'Dhamar', 'Ka Dhi Ta Dhi Ta | Dha S | Ga Ti Ta | Ti Ta Ta S', 'X 2 0 3', 'traditional', 70),
  entry('13', 'Ada Chautal 1', 'Ada Chautal', 'Dhin TiRaKiTa | Dhi Na | Tu Na | Kat Ta | TiRaKiTa Dhi | Na Dhi | Dhi Na', 'X 2 0 3 0 4 0', 'traditional', 70),
  entry('14', 'Ada Chautal 2', 'Ada Chautal', 'Dhin TiRaKiTa | DhiNa DhiNa | Tu Na | Kat TaTa | TiRaKiTa Dhi | Na Dhi | DhiDhi Na', 'X 2 0 3 0 4 0', 'practice', 70),
  entry('15', 'Jhoomra 1', 'Jhoomra', 'Dhin S-Dha TiRaKiTa | Dhin Dhin DhaGe TiRaKiTa | Tin S-Ta TiRaKiTa | Dhin Dhin DhaGe TiRaKiTa', 'X 2 0 3', 'traditional', 36),
  entry('16', 'Jhoomra 2', 'Jhoomra', 'Dhin S-Dha TiRaKiTa | Dhin DhinNa DhaGe TiRaKiTa | Tin S-Ta TiRaKiTa | Dhin DhinNa DhaGe TiRaKiTa', 'X 2 0 3', 'practice', 36),

  // 20–25: seven matra taals
  entry('20', 'Rupak 1', 'Rupak', 'Tin Tin Na | Dhi Na | Dhi Na', '0 1 2', 'traditional', 100, 'Sam falls on the khali.'),
  entry('21', 'Rupak 2', 'Rupak', 'Tin Tin NaNa | Dhi DhiNa | Dhi DhiNa', '0 1 2', 'practice', 100),
  entry('22', 'Rupak 3', 'Rupak', 'TinNa TiRaKiTa Na | Dhi Na | DhiNa DhiNa', '0 1 2', 'practice', 90),
  entry('23', 'Rupak 4', 'Rupak', 'TinTin NaDhi NaDhi | NaTin TinNa | DhiNa DhiNa', '0 1 2', 'practice', 70, 'The Rupak theka in dugun.'),
  entry('24', 'Teevra', 'Teevra', 'Dha Din Ta | TiTa KaTa | GaDi GaNa', 'X 2 3', 'traditional', 100),
  entry('25', 'Pashto', 'Pashto', 'Dha S-Ge Na | Dhin Na | Tin Na', 'X 2 0', 'practice', 110, `Counted here in 7 matras (3+2+2). ${UNVERIFIED_COUNT}`),

  // 30–33: twelve matra taals
  entry('30', 'Vilambit Ek', 'Ektaal', EKTAAL, 'X 0 2 0 3 4', 'traditional', 24, 'The Ektaal theka at a slow (vilambit) starting tempo.'),
  entry('31', 'Ek 1', 'Ektaal', EKTAAL, 'X 0 2 0 3 4', 'traditional', 140),
  entry('32', 'Ek 2', 'Ektaal', 'Dhin Dhin | DhaGe TiRaKiTa | Tu Na | Kat Ta | DhaGe TiRaKiTa | DhiNa DhaGe', 'X 0 2 0 3 4', 'practice', 200),
  entry('33', 'Chau', 'Chautal', 'Dha Dha | Din Ta | KiTa Dha | Din Ta | TiTa KaTa | GaDi GaNa', 'X 0 2 0 3 4', 'traditional', 100),

  // 40–47: ten matra taals
  entry('40', 'Jhap 1', 'Jhaptaal', 'Dhi Na | Dhi Dhi Na | Ti Na | Dhi Dhi Na', 'X 2 0 3', 'traditional', 110),
  entry('41', 'Jhap 2', 'Jhaptaal', 'Dhi Na | DhiNa Dhi Na | Ti Na | DhiNa Dhi Na', 'X 2 0 3', 'practice', 110),
  entry('42', 'Jhap 3', 'Jhaptaal', 'Dhi Na | Dhi DhiNa TiRaKiTa | Ti Na | Dhi DhiNa TiRaKiTa', 'X 2 0 3', 'practice', 90),
  entry('43', 'Jhap 4', 'Jhaptaal', 'DhiNa DhiDhi | NaTi NaDhi DhiNa | DhiNa DhiDhi | NaTi NaDhi DhiNa', 'X 2 0 3', 'practice', 70, 'The Jhaptaal theka in dugun.'),
  entry('44', 'Sool 1', 'Sooltaal', 'Dha Dha | Din Ta | KiTa Dha | TiTa KaTa | GaDi GaNa', 'X 0 2 3 0', 'traditional', 100),
  entry('45', 'Sool 2', 'Sooltaal', 'Dha Dha | DinTa KiTa | Dha Din | TiTa KaTa | GaDi GaNa', 'X 0 2 3 0', 'practice', 100),
  entry('46', 'Surfakta', 'Surfakta', 'Dha S | KiTa Dha | S Dha | KiTa Ta | KaTa GaDi', 'X 0 2 3 0', 'practice', 100, `Counted here in 10 matras (5 × 2). ${UNVERIFIED_COUNT}`),
  entry('47', 'Sadra', 'Sadra', 'Dha DhaGe | Dhin Na Dha | Ti Na | Dhin DhaGe Na', 'X 2 0 3', 'practice', 90, `Counted here in 10 matras (2+3+2+3). ${UNVERIFIED_COUNT}`),

  // 50–59: taals of 9 to 15 matras
  entry('50', 'Jhampak', 'Jhampak', 'Dha Dhin Na | Dha Na | Tin Tin Na | Dha Na', 'X 2 0 3', 'practice', 100, `Counted here in 10 matras (3+2+3+2). ${UNVERIFIED_COUNT}`),
  entry('51', 'Matta 1', 'Matta', 'Dha Dhin | Na Dha | Tin Na | Dhin Dhin Na', 'X 2 0 3', 'practice', 100, 'Counted here in 9 matras (2+2+2+3); some traditions count Matta in 18.'),
  entry('52', 'Matta 2', 'Matta', 'DhaGe Dhin | NaDha Dha | TiNa Na | DhaGe DhinNa Na', 'X 2 0 3', 'practice', 90, 'Counted here in 9 matras (2+2+2+3); some traditions count Matta in 18.'),
  entry('53', 'Rudra 1', 'Rudra', 'Dha Dhin Na | Dha Na | Tin Na | Dhin Na | DhaGe Na', 'X 2 0 3 4', 'practice', 100, `Counted here in 11 matras (3+2+2+2+2). ${UNVERIFIED_COUNT}`),
  entry('54', 'Rudra 2', 'Rudra', 'Dha DhinNa Na | DhaGe Na | TiNa Na | DhinNa Na | DhaGe TiRaKiTa', 'X 2 0 3 4', 'practice', 90, `Counted here in 11 matras (3+2+2+2+2). ${UNVERIFIED_COUNT}`),
  entry('55', 'Jai 1', 'Jai', 'Dha Dhin Na | Dhin Na | Tin Na | Dha Dhin Na | Dha Ge Na', 'X 2 0 3 4', 'practice', 100, `Counted here in 13 matras (3+2+2+3+3). ${UNVERIFIED_COUNT}`),
  entry('56', 'Jai 2', 'Jai', 'Dha DhinNa Na | DhinNa Na | TinNa Na | Dha DhinNa Na | DhaGe Dhin Na', 'X 2 0 3 4', 'practice', 90, `Counted here in 13 matras (3+2+2+3+3). ${UNVERIFIED_COUNT}`),
  entry('57', 'Jai 3', 'Jai', 'Dha TiRaKiTa Dhin | Na Dhin | Tin Na | Dha TiRaKiTa Dhin | DhaGe Dhin Na', 'X 2 0 3 4', 'practice', 70, `Counted here in 13 matras (3+2+2+3+3). ${UNVERIFIED_COUNT}`),
  entry('58', 'Pancham Savari 1', 'Pancham Savari', 'Dhi Na Dhin | Dha Dhin Na TiRaKiTa | Ti Na Tin Ta | Dhin Dhin DhaGe TiRaKiTa', 'X 2 0 3', 'practice', 80, 'Counted here in 15 matras (3+4+4+4).'),
  entry('59', 'Pancham Savari 2', 'Pancham Savari', 'Dhi Na DhinNa | Dha DhinNa Na TiRaKiTa | Ti NaNa Tin Ta | DhinNa Dhin DhaGe TiRaKiTa', 'X 2 0 3', 'practice', 70, 'Counted here in 15 matras (3+4+4+4).'),

  // 60–74: light and folk taals
  entry('60', 'Keherwa 1', 'Keherwa', 'Dha Ge Na Ti | Na Ka Dhi Na', 'X 0', 'traditional', 160),
  entry('61', 'Keherwa 2', 'Keherwa', 'DhaGe NaTi NaKa DhiNa | TaKe NaTi NaKa DhiNa', 'X 0', 'practice', 80, 'Keherwa with two bols per matra.'),
  entry('62', 'Keherwa 3', 'Keherwa', 'Dha Dhin Na Dhin | Ta Tin Na Dhin', 'X 0', 'practice', 140),
  entry('63', 'Keherwa 4', 'Keherwa', 'Dha S-Ge Na Ti | Na Ka Dhin Na', 'X 0', 'practice', 150),
  entry('64', 'Bhajan', 'Bhajani', 'Dha Dhin S-Na Dhin | Ta Tin S-Na Dhin', 'X 0', 'practice', 130, 'A bhajan-style theka in 8 matras.'),
  entry('65', 'Garba', 'Garba', 'Dha Ge Dhin | Ta Ke Tin', 'X 0', 'practice', 180, 'Counted here in 6 matras (3+3).'),
  entry('66', 'Dhumali', 'Dhumali', 'Dha Dhin S-Dha Tin | Ta Tin S-Ta Dhin', 'X 0', 'practice', 150, 'Counted here in 8 matras (4+4).'),
  entry('67', 'Lok 1', 'Folk', 'DhaGe NaDha GeNa Dha | TaKe NaTa KeNa Dha', 'X 0', 'practice', 110),
  entry('68', 'Lok 2', 'Folk', 'Dha TiTa DhaGe Na | Ta TiTa DhaGe Na', 'X 0', 'practice', 130),
  entry('69', 'Lok 3', 'Folk', 'Dha Dha Ge | Na Ti Na', 'X 0', 'practice', 170),
  entry('70', 'Jat 1', 'Jat', 'Dha S Dhin S | Dha Dha Tin S | Ta S Tin S | Dha Dha Dhin S', 'X 2 0 3', 'traditional', 90),
  entry('71', 'Jat 2', 'Jat', 'Dha S-Ge Dhin S | Dha Dha Tin S | Ta S-Ke Tin S | Dha Dha Dhin S', 'X 2 0 3', 'practice', 90),
  entry('72', 'Dadra 1', 'Dadra', 'Dha Dhi Na | Dha Ti Na', 'X 0', 'traditional', 150),
  entry('73', 'Dadra 2', 'Dadra', 'Dha Dhin Na | Ta Tin Na', 'X 0', 'practice', 150),
  entry('74', 'Dadra 3', 'Dadra', 'DhaGe NaDhi Na | TaKe NaTi Na', 'X 0', 'practice', 120),
];

const CARNATIC_NOTE =
  'Carnatic music has no fixed theka; the mridangam improvises within the tala. This practice pattern spells each anga with the standard counting syllables.';

function tala(number: string, name: string, taal: string, angas: string, notation: string, defaultTempo: number, note?: string): ThekaSpec {
  return {
    id: `c${number}`,
    number: `C${number}`,
    name,
    taal,
    notation,
    markers: angaMarkers(parseAngas(angas)),
    provenance: 'practice',
    defaultTempo,
    note: [CARNATIC_NOTE, note].filter(Boolean).join(' '),
    tradition: 'carnatic',
    angas,
  };
}

/**
 * Carnatic talas. The anga structures are the standard ones (Adi is chatusra jati triputa:
 * a laghu of four and two drutams; Rupaka is counted here as drutam and laghu of four, as it is
 * in the sapta tala system). The patterns are practice patterns: see `CARNATIC_NOTE`.
 */
export const TALA_SPECS: readonly ThekaSpec[] = [
  tala('01', 'Adi', 'Adi tala', 'I4 O O', 'Tha^ Dhi Thom Nam | Ta Ka | Dhi Mi', 90),
  tala('02', 'Adi 2', 'Adi tala', 'I4 O O', 'Tha^Dhi ThomNam ThaDhi ThomNam | TaKa DhiMi | TaKa JhamNam', 70, 'Two syllables per akshara.'),
  tala('03', 'Rupaka', 'Rupaka tala', 'O I4', 'Tha^ Ka | Tha Dhi Thom Nam', 100, 'Counted as drutam and laghu (2+4).'),
  tala('04', 'Misra Chapu', 'Misra chapu', 'C3 C2 C2', 'Ta^ Ki Ta | Ta Ka | Dhi Mi', 120, 'Counted 3+2+2.'),
  tala('05', 'Khanda Chapu', 'Khanda chapu', 'C2 C3', 'Ta^ Ka | Ta Ki Ta', 140, 'Counted 2+3.'),
  tala('06', 'Tisra Triputa', 'Tisra jati triputa', 'I3 O O', 'Ta^ Ki Ta | Ta Ka | Dhi Mi', 110),
  tala('07', 'Khanda Ata', 'Khanda jati ata', 'I5 I5 O O', 'Ta^ Dhi Ki Na Thom | Ta Dhi Ki Na Thom | Ta Ka | Dhi Mi', 100),
  tala('08', 'Misra Jhampa', 'Misra jati jhampa', 'I7 U O', 'Ta^ Ki Ta Ta Ka Dhi Mi | Thom | Ta Ka', 110),
  tala('09', 'Chatusra Matya', 'Chatusra jati matya', 'I4 O I4', 'Tha^ Dhi Thom Nam | Ta Ka | Ta Ka Dhi Mi', 100),
  tala('10', 'Chatusra Dhruva', 'Chatusra jati dhruva', 'I4 O I4 I4', 'Tha^ Dhi Thom Nam | Ta Ka | Ta Ka Dhi Mi | Tha Dhi Thom Nam', 100),
  tala('11', 'Chatusra Eka', 'Chatusra jati eka', 'I4', 'Tha^ Dhi Thom Nam', 120),
];

function build(spec: ThekaSpec): Theka {
  const parsed = parseTheka(spec.notation, spec.markers, spec.tradition);
  if (spec.ending) parsed.ending = parseEnding(spec.ending.notation, spec.ending.every, parsed.matras.length);
  return { ...spec, parsed };
}

export const THEKAS: readonly Theka[] = [...THEKA_SPECS, ...TALA_SPECS].map(build);

const BY_ID = new Map(THEKAS.map((t) => [t.id, t]));

export const DEFAULT_THEKA_ID = 't00';

export function thekaById(id: string): Theka | undefined {
  return BY_ID.get(id);
}

/** Groups for the picker, in device order. */
export const THEKA_GROUPS: readonly { label: string; ids: string[] }[] = [
  { label: '16 and 14 matras', ids: THEKAS.filter((t) => +t.number <= 16).map((t) => t.id) },
  { label: '7 matras', ids: THEKAS.filter((t) => +t.number >= 20 && +t.number <= 25).map((t) => t.id) },
  { label: '12 matras', ids: THEKAS.filter((t) => +t.number >= 30 && +t.number <= 33).map((t) => t.id) },
  { label: '10 matras', ids: THEKAS.filter((t) => +t.number >= 40 && +t.number <= 47).map((t) => t.id) },
  { label: '9 to 15 matras', ids: THEKAS.filter((t) => +t.number >= 50 && +t.number <= 59).map((t) => t.id) },
  { label: 'Light and folk', ids: THEKAS.filter((t) => +t.number >= 60).map((t) => t.id) },
  { label: 'Carnatic talas (mridangam)', ids: THEKAS.filter((t) => t.tradition === 'carnatic').map((t) => t.id) },
];

/** Builds a theka from a spec, e.g. a user's own (throws NotationError if it doesn't parse). */
export function makeTheka(spec: ThekaSpec): Theka {
  return build(spec);
}
