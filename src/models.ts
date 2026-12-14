export type Effort = "none" | "minimal" | "low" | "medium" | "high";

export interface ModelEntry {
  /** OpenRouter `model` value: a preset or a plain model id. */
  id: string;
  label: string;
  /** Reasoning levels the app offers for this model, lowest first. One level means no picker. */
  efforts: Effort[];
  recommended: Effort;
  /** Short note shown next to the name in the model list. */
  tag: string;
  /** Live mode: pause in typing mid-sentence before translating (a finished sentence goes at once). */
  livePauseMs: number;
  /** False: no Live translation with this model, only the Translate button or its key (cost). */
  live: boolean;
  /**
   * False: no Raw chat style. Rule (2026-12-10): a model that handles a style badly loses
   * it. Luna flipped a meaning in Raw ("не теряй меня" became "don't wait for me").
   */
  raw: boolean;
  /** An OpenRouter model picked in advanced mode, outside this list: sent without a reasoning field. */
  custom?: boolean;
}

/**
 * The only models the app offers. Add a model by adding one line.
 * Effort levels after the 2026-12-08 bench (15 trap texts per level):
 * - Sol: the preset reported 0 reasoning tokens at minimal and medium, so no picker.
 * - DeepSeek: off the list (2026-12-09). At every effort it rendered slang and idioms word for word,
 *   and at medium and high it got the Bulgarian false friend "неделя" (Sunday) wrong. It stays only
 *   as the hidden fallback: another vendor answers when an OpenAI model is down.
 * - Luna: Off only (2026-12-09). Low and medium were 2-2.5x slower to the first word with no fewer
 *   meaning errors; in a whole text the context settles false friends. The dictionary still runs
 *   Luna at low, where a lone word has no context (src/dictionary.ts).
 * With one level per model the effort picker is hidden.
 */
// Names without version numbers: The presets always point at the latest model of each line.
export const TERRA_MODEL_ID = "~openai/gpt-terra-latest";

// Terra and Sol translate on demand. Luna keeps Live with a 0.8 s mid-sentence pause.
export const MODELS: ModelEntry[] = [
  { id: "@preset/gpt-sol-latest", label: "Sol", tag: "Highest accuracy", efforts: ["minimal"], recommended: "minimal", livePauseMs: 800, live: false, raw: true },
  { id: TERRA_MODEL_ID, label: "Terra", tag: "Recommended", efforts: ["none"], recommended: "none", livePauseMs: 800, live: false, raw: true },
  { id: "@preset/gpt-luna", label: "Luna", tag: "Fast, cheap", efforts: ["none"], recommended: "none", livePauseMs: 800, live: true, raw: false },
];

/** Not in the picker: answers only when the chosen model fails. The preset name is \"flast\". */
export const FALLBACK_MODEL: ModelEntry = {
  id: "@preset/deepseek-flast-latest", label: "DeepSeek Flash", tag: "", efforts: ["none"], recommended: "none", livePauseMs: 600, live: true, raw: true,
};

/**
 * What each preset holds (read from OpenRouter 2026-12-10). A preset works only with a key
 * from his account and every call runs on the caller's key, so requests send this model and provider routing.
 * Change a preset in OpenRouter and this table together.
 */
export const PRESET_ROUTES: Record<string, { model: string; provider: Record<string, unknown> }> = {
  "@preset/gpt-sol-latest": { model: "~openai/gpt-sol-latest", provider: { order: ["Google", "OpenAI"], allow_fallbacks: true } },
  "@preset/gpt-luna": { model: "~openai/gpt-luna-latest", provider: { order: ["Google", "OpenAI"], allow_fallbacks: true } },
  "@preset/deepseek-flast-latest": {
    model: "~deepseek/deepseek-flash-latest",
    provider: { sort: "throughput", order: ["Relace", "Wafer"], allow_fallbacks: true },
  },
};

export const DEFAULT_MODEL_ID = TERRA_MODEL_ID;
export const FALLBACK_MODEL_ID = FALLBACK_MODEL.id;

/** What an OpenRouter model id looks like: author/slug, with an optional :variant (":free"). */
export const CUSTOM_MODEL_ID = /^[a-z0-9][a-z0-9._-]*\/[A-Za-z0-9._:~-]{1,120}$/;

/** Advanced mode (2026-12-13): any OpenRouter model, one effort, Live and every style allowed. */
export function customModel(id: string): ModelEntry {
  return { id, label: id, tag: "", efforts: ["none"], recommended: "none", livePauseMs: 800, live: true, raw: true, custom: true };
}

/** A listed model, else an advanced-mode model when the id looks like an OpenRouter id. */
export function resolveModel(id: string): ModelEntry | undefined {
  return findModel(id) ?? (CUSTOM_MODEL_ID.test(id) ? customModel(id) : undefined);
}

export function findModel(id: string): ModelEntry | undefined {
  // Open tabs can still submit the previous Terra ID until their config is refreshed.
  const modelId = id === "openai/gpt-6.1-terra" ? TERRA_MODEL_ID : id;
  return MODELS.find((m) => m.id === modelId);
}
