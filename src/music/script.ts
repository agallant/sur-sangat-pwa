/**
 * Bols, swaras and taal names in Devanagari, as they are written in Hindi notation (Bhatkhande
 * style: "ऽ" holds a rest). Display only: notation is always typed and stored in Latin letters.
 */

export type Script = 'latin' | 'devanagari';
export const SCRIPTS: readonly Script[] = ['latin', 'devanagari'];

/** Canonical bol spellings (as in bols.ts) to Devanagari. */
const BOL_DEVANAGARI: Record<string, string> = {
  Dha: 'धा',
  Dhin: 'धिं',
  Dhi: 'धि',
  Din: 'दिं',
  Dhet: 'धेत्',
  Ta: 'ता',
  Na: 'ना',
  Tin: 'तिं',
  Ti: 'ति',
  Di: 'दि',
  Tu: 'तू',
  Tun: 'तुन्',
  Te: 'ते',
  Tet: 'तेत्',
  Ra: 'र',
  Re: 'रे',
  Ki: 'कि',
  Ke: 'के',
  Ka: 'क',
  Kat: 'कत्',
  Ge: 'गे',
  Ga: 'ग',
  Ghe: 'घे',
  // Carnatic sollukattu.
  Tha: 'त',
  Dheem: 'धीं',
  Nam: 'नं',
  Mi: 'मि',
  Chapu: 'चापु',
  Thom: 'तों',
  Jham: 'झं',
};

const BY_LOWER = new Map(Object.entries(BOL_DEVANAGARI).map(([k, v]) => [k.toLowerCase(), v]));

/** A rest. */
const REST = { latin: 'S', devanagari: 'ऽ' } as const;

/**
 * One matra's bols as one word, as the beat display shows it ("TiRaKiTa", "Dha-S" with a rest).
 * In Devanagari the "Ta" that closes "TiRaKiTa" is written ट, as players write it.
 */
export function matraText(bols: readonly (string | null)[], script: Script = 'latin'): string {
  const words = bols.map((b, i) => {
    if (b === null || b === 'S') return REST[script];
    if (script === 'latin') return b;
    if (b.toLowerCase() === 'ta' && bols[i - 1]?.toLowerCase() === 'ki') return 'ट';
    return BY_LOWER.get(b.toLowerCase()) ?? b;
  });
  const hasRest = bols.some((b) => b === null || b === 'S');
  return words.length > 1 && hasRest ? words.join('-') : words.join('');
}

/** Swara names: Sa Re Ga Ma Pa Dha Ni. */
const SWARA_DEVANAGARI: Record<string, string> = { Sa: 'सा', Re: 'रे', Ga: 'ग', Ma: 'म', Pa: 'प', Dha: 'ध', Ni: 'नि' };

export function swaraText(swara: string, script: Script = 'latin'): string {
  return script === 'devanagari' ? (SWARA_DEVANAGARI[swara] ?? swara) : swara;
}

/** A label that starts with a swara ("Pa (low)"), with the swara in the chosen script. */
export function swaraLabel(label: string, script: Script = 'latin'): string {
  return script === 'latin' ? label : label.replace(/^(Sa|Re|Ga|Ma|Pa|Dha|Ni)\b/, (m) => swaraText(m, script));
}

const TAAL_DEVANAGARI: Record<string, string> = {
  'Ada Chautal': 'आड़ा चौताल',
  'Addha Teentaal': 'अद्धा तीनताल',
  Bhajani: 'भजनी',
  Chachar: 'चाचर',
  Chautal: 'चौताल',
  Dadra: 'दादरा',
  Deepchandi: 'दीपचंदी',
  Dhamar: 'धमार',
  Dhumali: 'धुमाली',
  Ektaal: 'एकताल',
  Folk: 'लोक',
  Garba: 'गरबा',
  Jai: 'जय',
  Jat: 'जत',
  Jhampak: 'झंपक',
  Jhaptaal: 'झपताल',
  Jhoomra: 'झूमरा',
  Keherwa: 'कहरवा',
  Matta: 'मत्त',
  'Pancham Savari': 'पंचम सवारी',
  Pashto: 'पश्तो',
  Punjabi: 'पंजाबी',
  Rudra: 'रुद्र',
  Rupak: 'रूपक',
  Sadra: 'सादरा',
  Sooltaal: 'सूलताल',
  Surfakta: 'सूलफ़ाक्ता',
  Teentaal: 'तीनताल',
  Teevra: 'तीव्रा',
  Tilwada: 'तिलवाड़ा',
};

/** A taal's name; one the app doesn't know (a player's own) stays as written. */
export function taalText(taal: string, script: Script = 'latin'): string {
  return script === 'devanagari' ? (TAAL_DEVANAGARI[taal] ?? taal) : taal;
}

/** The lang attribute for text in this script, so it is shaped and read aloud correctly. */
export function scriptLang(script: Script): string | undefined {
  return script === 'devanagari' ? 'hi' : undefined;
}
