# The theka library

SurSangat's tabla has 60 built-in thekas (and 11 Carnatic talas, played on a mridangam voice: see the end of this page), numbered as on the reference device so players who
know it can find their way: 00–16, 20–25, 30–33, 40–47, 50–59 and 60–74. The device's manual
lists only names and numbers, not bols or matra counts, so each entry here had to be filled in.

## How the bols were chosen

- **Traditional (17 entries).** The standard theka as published in mainstream Hindustani
  notation (Bhatkhande-style), for taals where one theka is generally agreed on: Teentaal,
  Tilwada, Addha, Deepchandi, Dhamar, Ada Chautal, Jhoomra, Rupak, Teevra, Ektaal, Chautal,
  Jhaptaal, Sooltaal, Keherwa, Jat and Dadra. Gharanas differ in details; these are the common
  forms.
- **Practice (43 entries).** Where there is no single reliable theka to copy (the numbered
  variants such as "Teen 3", and regional or rarer taals), the entry is an **original practice
  pattern** written for SurSangat. It keeps the taal's matra count and vibhag structure and uses
  lighter strokes in khali vibhags, but it is **not** a traditional composition and isn't
  presented as one: the app labels it "Practice pattern" and shows a note.
- Some taals' **matra counts differ between sources** (Matta is 9 or 18; Chachar, Pashto,
  Surfakta, Sadra, Jhampak, Rudra and Jai vary). Those entries say which count they use.

If you know a well-sourced traditional theka for one of the practice entries, a correction is
welcome. Change `src/music/tabla/catalog.ts` and update the table below; a unit test checks that the two agree. Custom thekas
(coming with presets) will let you play your own version meanwhile.

## Notation

Thekas are written as text (see `src/music/tabla/notation.ts`):

- `|` separates vibhags; spaces separate matras.
- Several bols in one matra form one word: `DhaGe` is two strokes, `TiRaKiTa` four.
- `S` (or `-`) is a rest; `S-Dha` is a rest then Dha within one matra.
- `^` after a bol accents it, `_` softens it: `Dha^`, `Ge_`.
- Vibhag markers: `X` sam, `0` khali, numbers for talis. Rupak's sam falls on its khali, so its
  first marker is `0`.

How each bol is played (dayan and bayan strokes) is in `src/music/tabla/bols.ts`. In fast
phrases (`TiRaKiTa`, `TiTa`, `KiTa`, `KaTa`), `Ti` and `Ta` are closed strokes rather than the
open `Tin` and rim `Na` they are on their own.

## The 60 entries

| No. | Name | Taal | Matras | Vibhags | Source | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| 00 | Teen 1 | Teentaal | 16 (4+4+4+4) | X 2 0 3 | Traditional |  |
| 01 | Teen 2 | Teentaal | 16 (4+4+4+4) | X 2 0 3 | Practice | Teentaal with a Ge/Ke lead-in to each vibhag. |
| 02 | Teen 3 | Teentaal | 16 (4+4+4+4) | X 2 0 3 | Practice | Teentaal with off-beat fillers. |
| 03 | Teen 4 | Teentaal | 16 (4+4+4+4) | X 2 0 3 | Practice | The Teentaal theka in dugun (two bols per matra), for practising layakari. |
| 04 | Teen 5 | Teentaal | 16 (4+4+4+4) | X 2 0 3 | Practice |  |
| 05 | Teen 6 | Teentaal | 16 (4+4+4+4) | X 2 0 3 | Practice | A rela-like filled theka. |
| 06 | Tilwada | Tilwada | 16 (4+4+4+4) | X 2 0 3 | Traditional |  |
| 07 | Addha Teen | Addha Teentaal | 16 (4+4+4+4) | X 2 0 3 | Traditional |  |
| 08 | Chachar | Chachar | 14 (3+4+3+4) | X 2 0 3 | Practice | Counted here in 14 matras (3+4+3+4), like Deepchandi. Its matra count varies between sources; this follows the most common one. |
| 09 | Punjabi | Punjabi | 16 (4+4+4+4) | X 2 0 3 | Practice | A Teentaal-based swinging theka in 16 matras. |
| 10 | Deepchandi 1 | Deepchandi | 14 (3+4+3+4) | X 2 0 3 | Traditional |  |
| 11 | Deepchandi 2 | Deepchandi | 14 (3+4+3+4) | X 2 0 3 | Practice |  |
| 12 | Dhamar | Dhamar | 14 (5+2+3+4) | X 2 0 3 | Traditional |  |
| 13 | Ada Chautal 1 | Ada Chautal | 14 (2+2+2+2+2+2+2) | X 2 0 3 0 4 0 | Traditional |  |
| 14 | Ada Chautal 2 | Ada Chautal | 14 (2+2+2+2+2+2+2) | X 2 0 3 0 4 0 | Practice |  |
| 15 | Jhoomra 1 | Jhoomra | 14 (3+4+3+4) | X 2 0 3 | Traditional |  |
| 16 | Jhoomra 2 | Jhoomra | 14 (3+4+3+4) | X 2 0 3 | Practice |  |
| 20 | Rupak 1 | Rupak | 7 (3+2+2) | 0 1 2 | Traditional | Sam falls on the khali. |
| 21 | Rupak 2 | Rupak | 7 (3+2+2) | 0 1 2 | Practice |  |
| 22 | Rupak 3 | Rupak | 7 (3+2+2) | 0 1 2 | Practice |  |
| 23 | Rupak 4 | Rupak | 7 (3+2+2) | 0 1 2 | Practice | The Rupak theka in dugun. |
| 24 | Teevra | Teevra | 7 (3+2+2) | X 2 3 | Traditional |  |
| 25 | Pashto | Pashto | 7 (3+2+2) | X 2 0 | Practice | Counted here in 7 matras (3+2+2). Its matra count varies between sources; this follows the most common one. |
| 30 | Vilambit Ek | Ektaal | 12 (2+2+2+2+2+2) | X 0 2 0 3 4 | Traditional | The Ektaal theka at a slow (vilambit) starting tempo. |
| 31 | Ek 1 | Ektaal | 12 (2+2+2+2+2+2) | X 0 2 0 3 4 | Traditional |  |
| 32 | Ek 2 | Ektaal | 12 (2+2+2+2+2+2) | X 0 2 0 3 4 | Practice |  |
| 33 | Chau | Chautal | 12 (2+2+2+2+2+2) | X 0 2 0 3 4 | Traditional |  |
| 40 | Jhap 1 | Jhaptaal | 10 (2+3+2+3) | X 2 0 3 | Traditional |  |
| 41 | Jhap 2 | Jhaptaal | 10 (2+3+2+3) | X 2 0 3 | Practice |  |
| 42 | Jhap 3 | Jhaptaal | 10 (2+3+2+3) | X 2 0 3 | Practice |  |
| 43 | Jhap 4 | Jhaptaal | 10 (2+3+2+3) | X 2 0 3 | Practice | The Jhaptaal theka in dugun. |
| 44 | Sool 1 | Sooltaal | 10 (2+2+2+2+2) | X 0 2 3 0 | Traditional |  |
| 45 | Sool 2 | Sooltaal | 10 (2+2+2+2+2) | X 0 2 3 0 | Practice |  |
| 46 | Surfakta | Surfakta | 10 (2+2+2+2+2) | X 0 2 3 0 | Practice | Counted here in 10 matras (5 × 2). Its matra count varies between sources; this follows the most common one. |
| 47 | Sadra | Sadra | 10 (2+3+2+3) | X 2 0 3 | Practice | Counted here in 10 matras (2+3+2+3). Its matra count varies between sources; this follows the most common one. |
| 50 | Jhampak | Jhampak | 10 (3+2+3+2) | X 2 0 3 | Practice | Counted here in 10 matras (3+2+3+2). Its matra count varies between sources; this follows the most common one. |
| 51 | Matta 1 | Matta | 9 (2+2+2+3) | X 2 0 3 | Practice | Counted here in 9 matras (2+2+2+3); some traditions count Matta in 18. |
| 52 | Matta 2 | Matta | 9 (2+2+2+3) | X 2 0 3 | Practice | Counted here in 9 matras (2+2+2+3); some traditions count Matta in 18. |
| 53 | Rudra 1 | Rudra | 11 (3+2+2+2+2) | X 2 0 3 4 | Practice | Counted here in 11 matras (3+2+2+2+2). Its matra count varies between sources; this follows the most common one. |
| 54 | Rudra 2 | Rudra | 11 (3+2+2+2+2) | X 2 0 3 4 | Practice | Counted here in 11 matras (3+2+2+2+2). Its matra count varies between sources; this follows the most common one. |
| 55 | Jai 1 | Jai | 13 (3+2+2+3+3) | X 2 0 3 4 | Practice | Counted here in 13 matras (3+2+2+3+3). Its matra count varies between sources; this follows the most common one. |
| 56 | Jai 2 | Jai | 13 (3+2+2+3+3) | X 2 0 3 4 | Practice | Counted here in 13 matras (3+2+2+3+3). Its matra count varies between sources; this follows the most common one. |
| 57 | Jai 3 | Jai | 13 (3+2+2+3+3) | X 2 0 3 4 | Practice | Counted here in 13 matras (3+2+2+3+3). Its matra count varies between sources; this follows the most common one. |
| 58 | Pancham Savari 1 | Pancham Savari | 15 (3+4+4+4) | X 2 0 3 | Practice | Counted here in 15 matras (3+4+4+4). |
| 59 | Pancham Savari 2 | Pancham Savari | 15 (3+4+4+4) | X 2 0 3 | Practice | Counted here in 15 matras (3+4+4+4). |
| 60 | Keherwa 1 | Keherwa | 8 (4+4) | X 0 | Traditional |  |
| 61 | Keherwa 2 | Keherwa | 8 (4+4) | X 0 | Practice | Keherwa with two bols per matra. |
| 62 | Keherwa 3 | Keherwa | 8 (4+4) | X 0 | Practice |  |
| 63 | Keherwa 4 | Keherwa | 8 (4+4) | X 0 | Practice |  |
| 64 | Bhajan | Bhajani | 8 (4+4) | X 0 | Practice | A bhajan-style theka in 8 matras. |
| 65 | Garba | Garba | 6 (3+3) | X 0 | Practice | Counted here in 6 matras (3+3). |
| 66 | Dhumali | Dhumali | 8 (4+4) | X 0 | Practice | Counted here in 8 matras (4+4). |
| 67 | Lok 1 | Folk | 8 (4+4) | X 0 | Practice |  |
| 68 | Lok 2 | Folk | 8 (4+4) | X 0 | Practice |  |
| 69 | Lok 3 | Folk | 6 (3+3) | X 0 | Practice |  |
| 70 | Jat 1 | Jat | 16 (4+4+4+4) | X 2 0 3 | Traditional |  |
| 71 | Jat 2 | Jat | 16 (4+4+4+4) | X 2 0 3 | Practice |  |
| 72 | Dadra 1 | Dadra | 6 (3+3) | X 0 | Traditional |  |
| 73 | Dadra 2 | Dadra | 6 (3+3) | X 0 | Practice |  |
| 74 | Dadra 3 | Dadra | 6 (3+3) | X 0 | Practice |  |

## Carnatic talas

The 11 Carnatic talas (numbered C01–C11) play on a synthesized mridangam rather than the tabla.
A Carnatic tala is a counting structure, not a fixed drum part, so the structure and the drum
pattern have separate sources:

- **Structure (standard).** Each tala is built from its angas, as in the Suladi sapta tala
  system: a **laghu** (a clap and finger counts; its length is the jati: tisra 3, chatusra 4,
  khanda 5, misra 7), a **drutam** (a clap and a wave, 2 aksharas) and an **anudrutam** (one
  clap). Adi tala is chatusra jati triputa (laghu of 4, drutam, drutam: 8 aksharas). The chapu
  talas (Misra 3+2+2, Khanda 2+3) are counted in groups. The beat display shows the gesture
  for each akshara: ✋ clap, finger numbers from the little finger, and ↺ wave.
- **Pattern (practice).** There is no traditional fixed theka to copy: a mridangam player
  improvises within the tala. Each pattern here is an **original practice pattern** that spells
  the angas with the standard counting syllables: Ta Ki Ta (3), Tha Dhi Thom Nam or Ta Ka Dhi Mi
  (4), Ta Dhi Ki Na Thom (5), Ta Ki Ta Ta Ka Dhi Mi (7), Ta Ka (2). The app labels them
  "Practice pattern".
- **Rupaka** is counted here as in the sapta tala system (drutam then laghu of 4, 6 aksharas).
  In concerts it is often counted in 3, which is the same cycle at half the count.

How each syllable is played on the mridangam is in `src/music/tabla/bols.ts` (`SOLLU`).

| No. | Name | Tala | Aksharas | Angas | Source | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| C01 | Adi | Adi tala | 8 (4+2+2) | I4 O O | Practice |  |
| C02 | Adi 2 | Adi tala | 8 (4+2+2) | I4 O O | Practice | Two syllables per akshara. |
| C03 | Rupaka | Rupaka tala | 6 (2+4) | O I4 | Practice | Counted as drutam and laghu (2+4). |
| C04 | Misra Chapu | Misra chapu | 7 (3+2+2) | C3 C2 C2 | Practice | Counted 3+2+2. |
| C05 | Khanda Chapu | Khanda chapu | 5 (2+3) | C2 C3 | Practice | Counted 2+3. |
| C06 | Tisra Triputa | Tisra jati triputa | 7 (3+2+2) | I3 O O | Practice |  |
| C07 | Khanda Ata | Khanda jati ata | 14 (5+5+2+2) | I5 I5 O O | Practice |  |
| C08 | Misra Jhampa | Misra jati jhampa | 10 (7+1+2) | I7 U O | Practice |  |
| C09 | Chatusra Matya | Chatusra jati matya | 10 (4+2+4) | I4 O I4 | Practice |  |
| C10 | Chatusra Dhruva | Chatusra jati dhruva | 14 (4+2+4+4) | I4 O I4 I4 | Practice |  |
| C11 | Chatusra Eka | Chatusra jati eka | 4 (4) | I4 | Practice |  |
