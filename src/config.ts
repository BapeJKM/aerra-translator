// GET /api/config and /api/v1/config: what the page and the extension build their lists from.
import { DEFAULT_MODEL_ID, MODELS } from "./models";
import { LANGUAGES, PINNED_LANGUAGES } from "./languages";
import { VOICES } from "./voices";
import { MAX_TERM_CHARS, MAX_TERM_WORDS } from "./dictionary";

export function appConfig() {
  const voices = VOICES.map(({ id, label }) => ({ id, label }));
  const dictionary = { maxChars: MAX_TERM_CHARS, maxWords: MAX_TERM_WORDS };
  return { models: MODELS, defaultModel: DEFAULT_MODEL_ID, languages: LANGUAGES, pinned: PINNED_LANGUAGES, voices, dictionary, alternatives: true };
}
