/** Where trailing spaces and tabs start in `text`; line breaks are kept. A backward scan, so a long
 *  run of spaces costs one pass (an end-anchored regex retries from every space). */
function trailingBlankStart(text: string): number {
  let i = text.length;
  while (i > 0 && (text[i - 1] === ' ' || text[i - 1] === '\t')) i--;
  return i;
}

/**
 * Inserts `text` into notation `value` between `start` and `end` (replacing any selection), as one
 * word: spaces are added around it unless it joins a word (an accent mark, or a bol added to a
 * matra with "+"). A joined bol joins the matra before it across any spaces typed after that matra,
 * but not across a line break, which the player put there to separate matras.
 */
export function insertBol(value: string, start: number, end: number, text: string, join: boolean): { value: string; caret: number } {
  const head = value.slice(0, start);
  const before = join ? head.slice(0, trailingBlankStart(head)) : head;
  const after = value.slice(end);
  const pad = join || before === '' || /\s$/.test(before) ? '' : ' ';
  const tail = join || after === '' || /^\s/.test(after) ? '' : ' ';
  return { value: before + pad + text + tail + after, caret: before.length + pad.length + text.length };
}
