/**
 * Voice input: the page records the microphone as 16 kHz mono WAV and posts the raw bytes here; this
 * route forwards them to OpenRouter speech-to-text and returns the text.
 *
 * MAI-Transcribe 2.5 first (AA-WER v2.2 bench: 1.9% word errors, about $0.10 an hour; it
 * also kept punctuation and RU+EN code switching right in the 2026-12-09 test). Nemotron 3.5 Transcribe
 * (2.8%, about $0.06 an hour) answers when MAI fails. MAI rejects browser WebM, which is why the page
 * sends WAV.
 *
 * The page passes the chosen source language, so the model does not have to guess it; with
 * auto-detect it passes none and the model detects. A language hint does not break mixed RU+EN
 * speech (checked 2026-12-09). Swear words come back as spoken: Azure, which serves MAI, masks them
 * with asterisks by default, so its profanity filter is turned off (Nemotron does not mask).
 */
import type { Deps, Env } from "./index";
import { stripFillers } from "./fillers";
import { KeyProblemError, keyProblemResponse, throwIfKeyProblem } from "./keyProblems";
import { LANGUAGE_CODES } from "./languages";
import { CUSTOM_MODEL_ID } from "./models";

export const TRANSCRIBE_URL = "https://openrouter.ai/api/v1/audio/transcriptions";
export const TRANSCRIBE_MODELS = ["microsoft/mai-transcribe-2.5", "nvidia/nemotron-3.5-transcribe"];
/** Five minutes of 16 kHz mono 16-bit WAV is 9.6 MB; the page stops recording before that. */
export const MAX_AUDIO_BYTES = 10_000_000;
/**
 * Language hints each model rejects with HTTP 400 "unsupported language" (every LANGUAGE_CODES code
 * probed on 2026-12-11). For these the model gets no hint and detects the language itself.
 */
export const UNSUPPORTED_HINTS: Record<string, ReadonlySet<string>> = {
  "microsoft/mai-transcribe-2.5": new Set(["be", "ka", "sq", "tl", "uz"]),
  "nvidia/nemotron-3.5-transcribe": new Set([
    "az", "be", "bs", "ca", "fa", "hy", "is", "ka", "kk", "mk", "ms", "no", "sq", "sr", "sw", "ur", "uz",
  ]),
};
/**
 * Azure (MAI) options, under Azure's own field names. Profanity comes back as spoken. The "clean"
 * style drops English fillers and false starts (MAI defaults to verbatim); it has to sit inside
 * `enhancedMode`, a top-level `modelOptions` was ignored (tested 2026-12-10). It kept Russian
 * fillers, which `stripFillers` removes for every model.
 */
const AZURE_OPTIONS = {
  profanityFilterMode: "None",
  enhancedMode: { modelOptions: { transcribeStyle: "clean" } },
};
/** A WAV header alone is 44 bytes; anything this small holds no speech. */
const MIN_AUDIO_BYTES = 1000;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** True when the bytes start like a WAV file (RIFF....WAVE). */
export function isWav(bytes: Uint8Array): boolean {
  const tag = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));
  return bytes.length >= 12 && tag(0) === "RIFF" && tag(8) === "WAVE";
}

/** ISO code for a list language, or undefined (auto-detect, or a name outside the list). */
export function languageCode(name: string | null | undefined): string | undefined {
  return name && Object.hasOwn(LANGUAGE_CODES, name) ? LANGUAGE_CODES[name] : undefined;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * One model, one try (a second only without a rejected language hint). The text, or null so the caller can try the next model. JSON with base64 audio,
 * not multipart: only the JSON body carries provider options (the Azure profanity switch).
 */
async function transcribeWith(model: string, audio: string, language: string | undefined, env: Env, deps: Deps, signal: AbortSignal): Promise<string | null> {
  const hint = language && !UNSUPPORTED_HINTS[model]?.has(language) ? language : undefined;
  const body = {
    model,
    input_audio: { data: audio, format: "wav" },
    ...(hint ? { language: hint } : {}),
    provider: { options: { azure: AZURE_OPTIONS } },
  };
  try {
    const res = await deps.fetch(TRANSCRIBE_URL, {
      method: "POST",
      signal,
      headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json", "X-Title": "translate.aerra.io" },
      body: JSON.stringify(body),
    });
    // A hint the model stopped accepting is a 400: try once more and let it detect the language.
    if (res.status === 400 && hint) return transcribeWith(model, audio, undefined, env, deps, signal);
    throwIfKeyProblem(res.status); // the same key fails on every model: stop and say why
    if (!res.ok) return null;
    const text = ((await res.json()) as { text?: unknown })?.text;
    return typeof text === "string" ? stripFillers(text) : null;
  } catch (e) {
    if (e instanceof KeyProblemError || signal.aborted) throw e;
    return null;
  }
}

/** The models to try in order: an advanced-mode choice first (when it looks like a model id), then the defaults. */
export function transcribeModels(chosen: string | null | undefined): string[] {
  if (!chosen || !CUSTOM_MODEL_ID.test(chosen) || TRANSCRIBE_MODELS.includes(chosen)) return TRANSCRIBE_MODELS;
  return [chosen, ...TRANSCRIBE_MODELS];
}

export async function transcribe(body: ArrayBuffer, language: string | undefined, env: Env, deps: Deps, signal: AbortSignal, chosen?: string | null): Promise<Response> {
  const audio = new Uint8Array(body);
  if (audio.length > MAX_AUDIO_BYTES) return json({ error: "Recording is too long" }, 413);
  if (audio.length < MIN_AUDIO_BYTES || !isWav(audio)) return json({ error: "Body must be a WAV recording" }, 400);
  const data = toBase64(audio);
  for (const model of transcribeModels(chosen)) {
    if (signal.aborted) break;
    let text: string | null;
    try {
      text = await transcribeWith(model, data, language, env, deps, signal);
    } catch (e) {
      if (e instanceof KeyProblemError) return keyProblemResponse(e.problem);
      text = null;
    }
    if (text !== null) return json({ text });
  }
  return json({ error: "Speech recognition is unavailable right now" }, 502);
}
