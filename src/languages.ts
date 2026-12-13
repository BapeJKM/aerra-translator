export const PINNED_LANGUAGES = ["Russian", "English (US)", "English (UK)", "Ukrainian", "Bulgarian"];

const OTHER_LANGUAGES = [
  "Albanian", "Arabic", "Armenian", "Azerbaijani", "Belarusian", "Bengali", "Bosnian", "Catalan",
  "Chinese (Simplified)", "Chinese (Traditional)", "Croatian", "Czech", "Danish", "Dutch",
  "Estonian", "Filipino", "Finnish", "French", "Georgian", "German", "Greek", "Hebrew", "Hindi",
  "Hungarian", "Icelandic", "Indonesian", "Italian", "Japanese", "Kazakh", "Korean", "Latvian",
  "Lithuanian", "Macedonian", "Malay", "Norwegian", "Persian", "Polish", "Portuguese", "Romanian",
  "Serbian", "Slovak", "Slovenian", "Spanish", "Swahili", "Swedish", "Tamil", "Thai", "Turkish",
  "Urdu", "Uzbek", "Vietnamese",
];

export const LANGUAGES = [...PINNED_LANGUAGES, ...OTHER_LANGUAGES];

/** The variant used when only "English" is known (the model's detection tag, settings saved before the split). */
export const DEFAULT_ENGLISH = "English (US)";

export function isLanguage(name: string): boolean {
  return LANGUAGES.includes(name);
}

/** A list language for a name, or undefined: plain "English" becomes the default variant. */
export function toListLanguage(name: string): string | undefined {
  if (name === "English") return DEFAULT_ENGLISH;
  return isLanguage(name) ? name : undefined;
}

/** Spelling and vocabulary rule for a target language that has regional variants. */
export const VARIANT_RULES: Record<string, string> = {
  "English (US)": "Use American spelling and vocabulary (color, apartment, fall).",
  "English (UK)": "Use British spelling and vocabulary (colour, flat, autumn).",
};

/** ISO-639-1 code of each list language, for speech-to-text (OpenRouter's `language` field). */
export const LANGUAGE_CODES: Record<string, string> = {
  Russian: "ru", "English (US)": "en", "English (UK)": "en", Ukrainian: "uk", Bulgarian: "bg",
  Arabic: "ar", "Chinese (Simplified)": "zh", Czech: "cs", Danish: "da", Dutch: "nl", Estonian: "et",
  Finnish: "fi", French: "fr", Georgian: "ka", German: "de", Greek: "el", Hebrew: "he", Hindi: "hi",
  Hungarian: "hu", Indonesian: "id", Italian: "it", Japanese: "ja", Kazakh: "kk", Korean: "ko",
  Latvian: "lv", Lithuanian: "lt", Norwegian: "no", Polish: "pl", Portuguese: "pt", Romanian: "ro",
  Serbian: "sr", Slovak: "sk", Spanish: "es", Swedish: "sv", Turkish: "tr", Vietnamese: "vi",
  "Albanian": "sq",
  "Armenian": "hy",
  "Azerbaijani": "az",
  "Belarusian": "be",
  "Bengali": "bn",
  "Bosnian": "bs",
  "Catalan": "ca",
  "Chinese (Traditional)": "zh",
  "Croatian": "hr",
  "Filipino": "tl",
  "Icelandic": "is",
  "Macedonian": "mk",
  "Malay": "ms",
  "Persian": "fa",
  "Slovenian": "sl",
  "Swahili": "sw",
  "Tamil": "ta",
  "Thai": "th",
  "Urdu": "ur",
  "Uzbek": "uz",
};
