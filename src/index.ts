import { parseRequest } from "./prompt";
import { translate } from "./translate";
import { parseSpeakRequest, speak } from "./speak";
import { lookup, parseDictionaryRequest } from "./dictionary";
import { languageCode, transcribe, MAX_AUDIO_BYTES } from "./transcribe";
import { alternatives } from "./alternatives";
import { ipa } from "./ipa";
import { handleV1 } from "./apiV1";
import { appConfig } from "./config";
import { catalog } from "./catalog";
import { KEY_INFO_URL, KEY_REQUIRED, OWN_KEY_PATTERN, callerKey, limiterKeyFor } from "./ownKey";

export interface Env {
  /**
   * Set by the Worker per request from the caller's own key, never a binding: the server has no key
   * of its own since v2 (2026-12-13). A leftover secret of this name is always overwritten.
   */
  OPENROUTER_API_KEY?: string;
  /** Dictionary and speech: 30 a minute per key. */
  TRANSLATE_LIMITER?: Limiter;
  /** Translations and dictated phrases: 300 a minute each, one request per finished word or phrase. */
  LIVE_LIMITER?: Limiter;
  ASSETS?: { fetch(req: Request): Promise<Response> };
}

export type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

export interface Deps {
  fetch: typeof fetch;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export async function handle(req: Request, env: Env, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);

  // The public API takes calls from any origin with the caller's key (src/apiV1.ts).
  if (url.pathname.startsWith("/api/v1/")) return handleV1(req, url, env, deps);
  if (req.method === "GET" && url.pathname === "/api/config") return json(appConfig());
  if (req.method === "GET" && url.pathname === "/api/models") {
    // Advanced mode's model lists: the key and its limit keep the route from being a free proxy.
    const key = callerKey(req, false);
    if (!key) return json(KEY_REQUIRED, 401);
    if (!OWN_KEY_PATTERN.test(key)) return json({ error: "That is not an OpenRouter key" }, 400);
    const limiter = env.TRANSLATE_LIMITER;
    if (limiter && !(await limiter.limit({ key: await limiterKeyFor("models", key) })).success) {
      return json({ error: "Too many requests in a minute. Wait a moment." }, 429);
    }
    return catalog(url.searchParams.get("kind"), deps);
  }
  const route = req.method === "POST" ? POST_ROUTES[url.pathname] : undefined;
  if (route) {
    // Every model call runs on the caller's own key; there is no server key to fall back to.
    const key = callerKey(req, false);
    if (!key) return json(KEY_REQUIRED, 401);
    if (!OWN_KEY_PATTERN.test(key)) return json({ error: "That is not an OpenRouter key" }, 400);
    env = { ...env, OPENROUTER_API_KEY: key };
    const refused = await guardPost(req, url, env[route.limiter], await limiterKeyFor(route.limiterKey, key), route.contentType ?? "application/json");
    if (refused) return refused;
    if (route.contentType === "audio/wav") {
      // Refuse an oversized upload before reading it.
      if (Number(req.headers.get("Content-Length") ?? 0) > MAX_AUDIO_BYTES) return json({ error: "Recording is too long" }, 413);
      return route.run(await req.arrayBuffer(), req, env, deps);
    }
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Body must be JSON" }, 400);
    }
    return route.run(body, req, env, deps);
  }
  return json({ error: "Not found" }, 404);
}

type PostRoute = {
  limiter: "TRANSLATE_LIMITER" | "LIVE_LIMITER";
  limiterKey: string;
  /** Body type the route takes; JSON unless set. Both need a CORS preflight this Worker never approves. */
  contentType?: "application/json" | "audio/wav";
  run: (body: unknown, req: Request, env: Env, deps: Deps) => Promise<Response>;
};

const POST_ROUTES: Record<string, PostRoute> = {
  "/api/translate": {
    limiter: "LIVE_LIMITER",
    limiterKey: "translate",
    run: async (body, req, env, deps) => {
      const parsed = parseRequest(body);
      if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
      return translate(parsed.req, env, deps, req.signal);
    },
  },
  "/api/dictionary": {
    limiter: "TRANSLATE_LIMITER",
    limiterKey: "dictionary",
    run: async (body, req, env, deps) => {
      const parsed = parseDictionaryRequest(body);
      if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
      return lookup(parsed.req, env, deps, req.signal);
    },
  },
  "/api/ipa": {
    // Follows finished translations, Live ones included, so it shares the higher live-typing limit.
    limiter: "LIVE_LIMITER",
    limiterKey: "ipa",
    run: async (body, req, env, deps) => ipa(body, env, deps, req.signal),
  },
  "/api/alternatives": {
    limiter: "TRANSLATE_LIMITER",
    limiterKey: "alternatives",
    run: async (body, req, env, deps) => alternatives(body, env, deps, req.signal),
  },
  "/api/transcribe": {
    // Dictation sends one request per spoken phrase, so it shares the higher live-typing limit.
    limiter: "LIVE_LIMITER",
    limiterKey: "transcribe",
    contentType: "audio/wav",
    // ?language=<list language> from the source picker; none or "auto" lets the model detect it.
    // ?model=<OpenRouter id> from advanced mode is tried first, the default models after it.
    run: async (body, req, env, deps) => {
      const params = new URL(req.url).searchParams;
      return transcribe(body as ArrayBuffer, languageCode(params.get("language")), env, deps, req.signal, params.get("model"));
    },
  },
  "/api/key": {
    // The settings form checks a pasted key before saving it.
    limiter: "TRANSLATE_LIMITER",
    limiterKey: "key",
    run: async (_body, req, env, deps) => {
      let res: Response;
      try {
        res = await deps.fetch(KEY_INFO_URL, { signal: req.signal, headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}` } });
      } catch {
        return json({ error: "Could not reach OpenRouter. Try again." }, 502);
      }
      if (res.status === 401 || res.status === 403) return json({ error: "OpenRouter rejected this key" }, 400);
      if (!res.ok) return json({ error: "Could not check the key right now. Try again." }, 502);
      // Spend and limit for the settings form; the key itself never comes back.
      const info = ((await res.json().catch(() => null)) as { data?: Record<string, unknown> } | null)?.data ?? {};
      const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
      return json({
        ok: true,
        limit: num(info.limit),
        remaining: num(info.limit_remaining),
        reset: typeof info.limit_reset === "string" ? info.limit_reset : null,
        monthly: num(info.usage_monthly),
      });
    },
  },
  "/api/speak": {
    limiter: "TRANSLATE_LIMITER",
    limiterKey: "speak",
    run: async (body, req, env, deps) => {
      const parsed = parseSpeakRequest(body);
      if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
      return speak(parsed.req, env, deps, req.signal);
    },
  },
};

/** Checks every paid POST: content type, same origin, the key's rate limit. Returns a refusal or null. */
async function guardPost(req: Request, url: URL, limiter: Limiter | undefined, limiterKey: string, contentType: string): Promise<Response | null> {
  // Cross-site requests cannot set a JSON or WAV content type without a preflight this Worker never approves.
  if (!(req.headers.get("Content-Type") ?? "").startsWith(contentType)) {
    return json({ error: `Content-Type must be ${contentType}` }, 415);
  }
  const site = req.headers.get("Sec-Fetch-Site");
  const origin = req.headers.get("Origin");
  if ((site && site !== "same-origin" && site !== "none") || (origin && origin !== url.origin)) {
    return json({ error: "Cross-site request refused" }, 403);
  }
  // Abuse protection per key: each key spends its owner's money, the limit keeps one caller from
  // flooding the Worker.
  if (limiter) {
    const { success } = await limiter.limit({ key: limiterKey });
    if (!success) return json({ error: "Too many requests in a minute. Wait a moment." }, 429);
  }
  return null;
}

const realDeps: Deps = {
  fetch: (...args) => fetch(...args),
};

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env, realDeps);
  },
};
