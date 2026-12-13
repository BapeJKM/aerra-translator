// Google-style "Source language: X" suggestion. Given the language the model detected and the
// current languages, returns the languages to switch to, or null when nothing needs fixing.
const DEFAULT_ENGLISH = "English (US)";
const isEnglish = (l) => typeof l === "string" && l.startsWith("English");

// The model names the language, not the regional variant, so any English matches either English
// variant and becomes the one already chosen on screen (US when none is).
function resolve(detected, { source, target }) {
  if (!isEnglish(detected)) return detected;
  if (isEnglish(source)) return source;
  if (isEnglish(target)) return target;
  return detected === "English" ? DEFAULT_ENGLISH : detected;
}

/** True when the detected language is the given list language (any English matches either variant). */
export function sameLanguage(detected, language) {
  if (!detected || !language) return false;
  return isEnglish(detected) ? isEnglish(language) : detected === language;
}

/**
 * Where to translate when auto-detect finds the text already in the target (DeepL): the target used
 * before this one, else English, or Russian when the target is English.
 */
export function altTargetFor(target, prevTarget, languages) {
  if (prevTarget && prevTarget !== target && !sameLanguage(prevTarget, target) && languages.includes(prevTarget)) return prevTarget;
  return isEnglish(target) ? "Russian" : DEFAULT_ENGLISH;
}

export function suggestSource(detected, langs) {
  if (!detected) return null;
  const { source, target } = langs;
  detected = resolve(detected, langs);
  if (source === "auto") {
    if (detected !== target) return null; // auto-detect already handles it
    return { source: detected, target: isEnglish(detected) ? "Russian" : DEFAULT_ENGLISH };
  }
  if (detected === source) return null;
  // Text is in the target language: swap, like forgetting to flip the languages.
  return { source: detected, target: detected === target ? source : target };
}
