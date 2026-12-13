/**
 * Dictation cleanup: drops hesitation sounds ("эм", "ммм", "хм", "um", "uh") that speech-to-text
 * writes down, so humming does not land in the input and get translated.
 *
 * MAI-Transcribe's own "clean" style removes English fillers but kept every Russian one in the
 * 2026-12-10 test, and the Nemotron fallback has no such switch, so this runs on every result.
 *
 * Only sounds that are never words are listed. Left out on purpose: "а" (and), "е" (Bulgarian "is"),
 * "ее" (её written without ё), "ем" (I eat), "ну", "ах", "er" (German "he"), "uh-huh" and "mm-hmm"
 * (they mean yes), and a single Latin "m" (metres). "м" and "мм" right after a number are units.
 */
const CYRILLIC = /^(?:э+м*|э+(?:-э+)+|а{2,}|а+м+|а+(?:-а+)+|м+|м+(?:-м+)+|х+м+)$/u;
const LATIN = /^(?:u+h+|u+m+|u+h+m+|e+r+m+|h+m+|m{2,}|m+(?:-m+)+)$/u;
const NUMBER = /^\p{N}+$/u;

/** A word, numbers included; hyphens and apostrophes join parts ("э-э", "don't"). */
const WORD = /([\p{L}\p{M}\p{N}]+(?:[-'’][\p{L}\p{M}\p{N}]+)*)/u;

export function isFiller(word: string, previous?: string): boolean {
  const w = word.toLowerCase();
  if (!CYRILLIC.test(w) && !LATIN.test(w)) return false;
  return !(previous && NUMBER.test(previous) && /^м+$/u.test(w));
}

/** Sentence-end marks in a separator; an ellipsis is a pause, not an end. */
function sentenceEnd(sep: string): string | undefined {
  return sep.replace(/\.{2,}|…/g, "").match(/[.!?]+/)?.[0];
}

/**
 * Joins the separators on both sides of a removed filler. A sentence end survives; commas that
 * wrapped the filler go with it, like any removed aside; pauses ("...", dashes) are dropped.
 */
function joinSeparators(before: string, after: string, last: boolean): { sep: string; endsSentence: boolean } {
  const endBefore = sentenceEnd(before);
  const end = endBefore ?? sentenceEnd(after);
  if (last) return { sep: end ?? "", endsSentence: false };
  const commaBefore = !endBefore && before.includes(",");
  const commaAfter = after.includes(",");
  const space = (before + after).match(/\n+/)?.[0] ?? " ";
  if (end) return { sep: end + space, endsSentence: !!endBefore };
  if (commaBefore && !commaAfter) return { sep: "," + space, endsSentence: false };
  return { sep: space, endsSentence: false };
}

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const isUpper = (word: string) => word.charAt(0) !== word.charAt(0).toLowerCase();

export function stripFillers(text: string): string {
  const parts = text.split(WORD); // [sep, word, sep, word, ..., sep]
  const words = parts.filter((_, i) => i % 2 === 1);
  if (!words.some((w, i) => isFiller(w, words[i - 1]))) return text.trim();

  const seps = [parts[0]];
  const kept: string[] = [];
  let capitalizeNext = false;
  for (let k = 0; k < words.length; k++) {
    const word = words[k];
    const after = parts[2 * k + 2];
    if (isFiller(word, kept[kept.length - 1])) {
      const before = seps.pop()!;
      if (kept.length === 0) {
        // Opening filler: the next word starts the text, capitalised if the filler was.
        seps.push("");
        capitalizeNext ||= isUpper(word);
      } else {
        const joined = joinSeparators(before, after, k === words.length - 1);
        seps.push(joined.sep);
        capitalizeNext ||= joined.endsSentence && isUpper(word);
      }
      continue;
    }
    kept.push(capitalizeNext ? capitalize(word) : word);
    capitalizeNext = false;
    seps.push(after);
  }
  if (kept.length === 0) return "";
  let out = seps[0];
  kept.forEach((w, i) => (out += w + seps[i + 1]));
  return out.trim();
}
