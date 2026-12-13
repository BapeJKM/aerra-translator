// Advanced mode (Settings, off by default): any OpenRouter model for translation, dictation and
// speech. These helpers turn the saved choices into request fields; app.js wires the dialog.

/** Model and effort for a translation request: the custom model in advanced mode, else the main picker's. */
export function requestModel(settings) {
  if (settings.advanced && settings.customText) return { model: settings.customText, effort: "none" };
  return { model: settings.model, effort: settings.effort[settings.model] };
}

/** Extra /api/speak fields for a custom speech model; none while advanced mode is off. */
export function speechExtras(settings) {
  if (!settings.advanced || !settings.customTts) return {};
  return {
    model: settings.customTts,
    ...(settings.customTtsVoice ? { modelVoice: settings.customTtsVoice } : {}),
    ...(settings.customTtsFormat ? { format: settings.customTtsFormat } : {}),
  };
}

/** Query string part for /api/transcribe with a custom dictation model, or "". */
export function sttQuery(settings) {
  if (!settings.advanced || !settings.customStt) return "";
  return `model=${encodeURIComponent(settings.customStt)}`;
}

/** Picker options for one model list: "Default" (named after the app's own model) first, free ones tagged. */
export function modelOptions(list, defaultName) {
  return [
    { value: "", label: "Default", hint: defaultName },
    ...list.map((m) => ({ value: m.id, label: m.name, hint: m.free ? "Free" : "" })),
  ];
}
