import type { Deps, Env } from "./index";
import { DEFAULT_VOICE_ID, findVoice, personaFor, type VoiceClip } from "./voices";
import { toListLanguage } from "./languages";
import { CUSTOM_MODEL_ID } from "./models";
import { KeyProblemError, keyProblem, keyProblemResponse, throwIfKeyProblem } from "./keyProblems";

export const TTS_MODEL = "fish-audio/s3-pro:free";
export const MAX_SPEAK_CHARS = 3000;
const SPEECH_URL = "https://openrouter.ai/api/v1/audio/speech";
// Real speech is kilobytes; a few hundred bytes means the provider returned silence.
const MIN_AUDIO_BYTES = 1000;

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export interface SpeakRequest {
  text: string;
  voice: string;
  language?: string;
  /** Advanced mode: another OpenRouter speech model, its voice name and its audio format. */
  model?: string;
  modelVoice?: string;
  format?: "mp3" | "wav";
}

const FORMATS = ["mp3", "wav"] as const;

export function parseSpeakRequest(body: unknown): { ok: true; req: SpeakRequest } | { ok: false; status: 400 | 413; error: string } {
  const b = (body ?? {}) as { text?: unknown; voice?: unknown; language?: unknown };
  const bad = (error: string) => ({ ok: false as const, status: 400 as const, error });
  if (typeof b.text !== "string" || !b.text.trim()) return bad("Text is empty");
  if (b.text.length > MAX_SPEAK_CHARS) return { ok: false, status: 413, error: `Text is longer than ${MAX_SPEAK_CHARS} characters` };
  const voice = b.voice === undefined ? DEFAULT_VOICE_ID : b.voice;
  if (typeof voice !== "string" || !findVoice(voice)) return bad("Unknown voice");
  if (b.language !== undefined && b.language !== null && typeof b.language !== "string") return bad("Unknown language");
  // A name outside the list (the model's detection can return any) just means "language unknown".
  const language = typeof b.language === "string" ? toListLanguage(b.language) : undefined;
  const req: SpeakRequest = { text: b.text, voice, language };
  const x = b as { model?: unknown; modelVoice?: unknown; format?: unknown };
  if (x.model !== undefined) {
    if (typeof x.model !== "string" || !CUSTOM_MODEL_ID.test(x.model)) return bad("Unknown speech model");
    req.model = x.model;
  }
  if (x.modelVoice !== undefined) {
    if (typeof x.modelVoice !== "string" || !/^[\w .:-]{1,80}$/.test(x.modelVoice)) return bad("Unknown voice");
    req.modelVoice = x.modelVoice;
  }
  if (x.format !== undefined) {
    if (!FORMATS.includes(x.format as "mp3")) return bad("Format must be mp3 or wav");
    req.format = x.format as "mp3" | "wav";
  }
  return { ok: true, req };
}

/** Text to speech through OpenRouter. Any failure returns JSON so the page can use the browser voice. */
// Cached per assets binding (one per isolate in production), keyed by clip path.
const clipCache = new WeakMap<object, Map<string, string>>();

/** Reads a voice clip from the static assets as a base64 data URI, cached per isolate. */
async function loadClip(env: Env, preset: VoiceClip): Promise<string | null> {
  if (!env.ASSETS) return null;
  let cache = clipCache.get(env.ASSETS);
  if (!cache) clipCache.set(env.ASSETS, (cache = new Map()));
  const cached = cache.get(preset.clip);
  if (cached) return cached;
  try {
    const res = await env.ASSETS.fetch(new Request(`https://assets.local${preset.clip}`));
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const uri = `data:audio/mpeg;base64,${btoa(binary)}`;
    cache.set(preset.clip, uri);
    return uri;
  } catch {
    return null;
  }
}

/** The language's own clip locks the voice with native pronunciation; otherwise a native-speaker persona. */
async function voiceParams(voice: string, language: string | undefined, env: Env) {
  const preset = findVoice(voice)!;
  const ref = language ? preset.clips[language] : undefined;
  const clip = ref ? await loadClip(env, ref) : null;
  if (ref && clip) {
    return { input_references: [{ type: "input_audio", input_audio: { data: clip } }, { type: "text", text: ref.transcript }] };
  }
  return { instructions: personaFor(preset, language) };
}

/** Advanced mode: the chosen speech model, or null when it fails (the caller falls back to Fish). */
async function speakWith(req: SpeakRequest, env: Env, deps: Deps, signal: AbortSignal): Promise<Response | null> {
  const format = req.format ?? "mp3";
  try {
    const res = await deps.fetch(SPEECH_URL, {
      method: "POST",
      signal,
      headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: req.model, input: req.text, ...(req.modelVoice ? { voice: req.modelVoice } : {}), response_format: format }),
    });
    throwIfKeyProblem(res.status);
    if (!res.ok) return null;
    const audio = await res.arrayBuffer();
    if (audio.byteLength < MIN_AUDIO_BYTES) return null;
    return new Response(audio, { headers: { "Content-Type": format === "wav" ? "audio/wav" : "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof KeyProblemError || signal.aborted) throw e;
    return null;
  }
}

export async function speak(req: SpeakRequest, env: Env, deps: Deps, signal: AbortSignal): Promise<Response> {
  if (req.model) {
    let chosen: Response | null = null;
    try {
      chosen = await speakWith(req, env, deps, signal);
    } catch (e) {
      if (e instanceof KeyProblemError) return keyProblemResponse(e.problem);
    }
    if (chosen) return chosen;
  }
  const { text, voice, language } = req;
  const references = await voiceParams(voice, language, env);
  const unavailable = () => json({ error: "Speech is unavailable right now" }, 502);
  let res: Response;
  try {
    res = await deps.fetch(SPEECH_URL, {
      method: "POST",
      signal,
      headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: TTS_MODEL, input: text, response_format: "mp3", ...references }),
    });
  } catch {
    return unavailable();
  }
  if (!res.ok) {
    const problem = keyProblem(res.status);
    return problem ? keyProblemResponse(problem) : unavailable();
  }
  const audio = await res.arrayBuffer();
  if (audio.byteLength < MIN_AUDIO_BYTES) return unavailable();
  return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
}
