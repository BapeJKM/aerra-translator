// When live translation fires after an edit. The middle ground between translating every word and
// waiting for a long pause: a finished sentence (., !, ?, … or a line break typed) is translated at
// once, anything else after a short pause in typing. Spaces between words do not trigger a request,
// so a sentence typed in one go costs one request, not one per word.

/** History steps and the single-word dictionary wait for this longer pause in typing. */
export const SETTLE_PAUSE_MS = 1000;
/** A stop this long mid-sentence (thinking, a typo fix) translates what is there. */
export const TYPING_PAUSE_MS = 600;

// Characters that end a sentence, with closing quotes or brackets after them.
const SENTENCE_END = /[.!?…。！？]["'»”)\]]*$/u;

/** True when this input event finished a sentence or a line. */
export function endsSentence(inputType, data) {
  if (inputType === "insertLineBreak" || inputType === "insertParagraph") return true;
  return inputType === "insertText" && typeof data === "string" && SENTENCE_END.test(data);
}

/** Milliseconds to wait before translating after an input event; pauseMs is the model's own pause. */
export function translateDelay(inputType, data, pauseMs = TYPING_PAUSE_MS) {
  return endsSentence(inputType, data) ? 0 : pauseMs;
}
