/**
 * Advanced mode (2026-12-13): the OpenRouter model lists the Settings pickers offer. Fetched without
 * the caller's key (an authenticated list would add the caller's own presets to a shared cache) and
 * kept per isolate for an hour.
 */
import type { Deps } from "./index";

export const CATALOG_URLS = {
  text: "https://openrouter.ai/api/v1/models",
  stt: "https://openrouter.ai/api/v1/audio/transcriptions/models",
  tts: "https://openrouter.ai/api/v1/audio/speech/models",
} as const;
export type CatalogKind = keyof typeof CATALOG_URLS;
export const CATALOG_TTL_MS = 60 * 60 * 1000;

export type CatalogModel = { id: string; name: string; free?: true; format?: "mp3" | "wav"; voices?: string[] };

const cache = new Map<CatalogKind, { at: number; models: CatalogModel[] }>();

/** Tests start from an empty cache. */
export function clearCatalogCache() {
  cache.clear();
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Raw = { id?: unknown; name?: unknown; pricing?: { prompt?: unknown; completion?: unknown }; output_modalities?: unknown };
type Param = { type?: string; values?: unknown[] };

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function toModel(kind: CatalogKind, m: Raw): CatalogModel | null {
  if (typeof m.id !== "string") return null;
  const out: CatalogModel = { id: m.id, name: typeof m.name === "string" ? m.name : m.id };
  if (kind === "text") {
    const zero = (v: unknown) => v === "0" || v === 0;
    if (m.id.endsWith(":free") || (zero(m.pricing?.prompt) && zero(m.pricing?.completion))) out.free = true;
  }
  if (kind === "tts") {
    // The page plays mp3 or wav; raw pcm needs a decoder, so models with only pcm are left out.
    const speech = (Array.isArray(m.output_modalities) ? m.output_modalities : []).find((o: any) => o?.type === "speech") as
      | { supported_parameters?: Record<string, Param> }
      | undefined;
    const params = speech?.supported_parameters ?? {};
    const formats = strings(params.response_format?.values);
    if (formats.includes("mp3")) out.format = "mp3";
    else if (formats.includes("wav")) out.format = "wav";
    else return null;
    const voices = params.voice?.type === "enum" ? strings(params.voice.values) : [];
    if (voices.length) out.voices = voices;
  }
  return out;
}

/** GET /api/models?kind=text|stt|tts */
export async function catalog(kind: string | null, deps: Deps, now = Date.now()): Promise<Response> {
  if (kind !== "text" && kind !== "stt" && kind !== "tts") return json({ error: "kind must be text, stt or tts" }, 400);
  const hit = cache.get(kind);
  if (hit && now - hit.at < CATALOG_TTL_MS) return json({ models: hit.models });
  let res: Response;
  try {
    res = await deps.fetch(CATALOG_URLS[kind]);
  } catch {
    return json({ error: "Could not load the model list. Try again." }, 502);
  }
  if (!res.ok) return json({ error: "Could not load the model list. Try again." }, 502);
  const data = ((await res.json().catch(() => null)) as { data?: Raw[] } | null)?.data;
  if (!Array.isArray(data)) return json({ error: "Could not load the model list. Try again." }, 502);
  const models = data.map((m) => toModel(kind, m)).filter((m): m is CatalogModel => m !== null);
  cache.set(kind, { at: now, models });
  return json({ models });
}
