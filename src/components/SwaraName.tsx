import { swaraParts, type Script } from '../music/script';

/** A label that starts with a swara, with the swara in the chosen script and marked as Hindi. */
export function SwaraName({ label, script }: { label: string; script: Script }) {
  const { swara, rest, lang } = swaraParts(label, script);
  return lang ? (
    <>
      <span lang={lang}>{swara}</span>
      {rest}
    </>
  ) : (
    <>{rest}</>
  );
}
