/**
 * Public API v1 (2026-12-13): the same translation, dictionary, IPA and speech the site uses, for
 * the browser extension and scripts. The caller's own OpenRouter key goes in
 * `Authorization: Bearer <key>`; there are no app-issued keys. CORS is open: the key, not the
 * origin, decides who pays. Docs: public/docs.html (/docs).
 */
import type { Deps, Env } from "./index";
import { DEFAULT_MODEL_ID, resolveModel } from "./models";
import { parseRequest } from "./prompt";
import { translate } from "./translate";
import { lookup, parseDictionaryRequest } from "./dictionary";
import { ipa } from "./ipa";
import { alternatives } from "./alternatives";
import { parseSpeakRequest, speak } from "./speak";
import { appConfig } from "./config";
import { OWN_KEY_PATTERN, callerKey, limiterKeyFor } from "./ownKey";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
export const V1_KEY_REQUIRED = { error: "own OpenRouter key required", code: "key_required" } as const;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** The same answer with the CORS headers added. */
function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

type Route = {
  limiter: "TRANSLATE_LIMITER" | "LIVE_LIMITER";
  /** Same buckets as the site's routes, so the API and the page share one limit per key. */
  limiterKey: string;
  run: (body: Record<string, unknown>, req: Request, env: Env, deps: Deps) => Promise<Response>;
};

/** Reads an NDJSON answer of the site's routes into its events. */
async function readEvents(res: Response): Promise<Record<string, unknown>[]> {
  const text = await res.text();
  return text.split("\n").filter((l) => l.trim()).map((l) => {
    try {
      return JSON.parse(l) as Record<string, unknown>;
    } catch {
      return {};
    }
  });
}

const ROUTES: Record<string, Route> = {
  "/api/v1/translate": {
    limiter: "LIVE_LIMITER",
    limiterKey: "translate",
    run: async (b, req, env, deps) => {
      const model = typeof b.model === "string" ? b.model : DEFAULT_MODEL_ID;
      const effort = typeof b.effort === "string" ? b.effort : resolveModel(model)?.recommended;
      const parsed = parseRequest({ ...b, source: b.source ?? "auto", model, effort });
      if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
      const res = await translate(parsed.req, env, deps, req.signal);
      if (b.stream === true) return res;
      let translation = "";
      let detected: string | undefined;
      let used: string | undefined;
      for (const e of await readEvents(res)) {
        if (typeof e.error === "string") return json({ error: e.error }, 502);
        if (typeof e.t === "string") translation += e.t;
        if (typeof e.detected === "string") detected = e.detected;
        if (typeof e.model === "string") used = e.model;
      }
      return json({ translation, ...(detected ? { detected } : {}), model: used });
    },
  },
  "/api/v1/dictionary": {
    limiter: "TRANSLATE_LIMITER",
    limiterKey: "dictionary",
    run: async (b, req, env, deps) => {
      const parsed = parseDictionaryRequest({ ...b, source: b.source ?? "auto" });
      if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
      const res = await lookup(parsed.req, env, deps, req.signal);
      if (b.stream === true) return res;
      for (const e of await readEvents(res)) {
        if (typeof e.error === "string") return json({ error: e.error }, 502);
        if (e.done) return json({ entry: e.done });
      }
      return json({ error: "Dictionary is unavailable right now" }, 502);
    },
  },
  "/api/v1/alternatives": {
    limiter: "TRANSLATE_LIMITER",
    limiterKey: "alternatives",
    run: (body, req, env, deps) => alternatives(body, env, deps, req.signal),
  },
  "/api/v1/ipa": {
    limiter: "LIVE_LIMITER",
    limiterKey: "ipa",
    run: (b, req, env, deps) => ipa(b, env, deps, req.signal),
  },
  "/api/v1/speak": {
    limiter: "TRANSLATE_LIMITER",
    limiterKey: "speak",
    run: async (b, req, env, deps) => {
      const parsed = parseSpeakRequest(b);
      if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
      return speak(parsed.req, env, deps, req.signal);
    },
  },
};

/** Everything under /api/v1/. Every answer carries the CORS headers. */
export async function handleV1(req: Request, url: URL, env: Env, deps: Deps): Promise<Response> {
  return withCors(await route(req, url, env, deps));
}

async function route(req: Request, url: URL, env: Env, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.method === "GET" && url.pathname === "/api/v1/config") return json(appConfig());
  const r = req.method === "POST" ? ROUTES[url.pathname] : undefined;
  if (!r) return json({ error: "Not found" }, 404);
  const key = callerKey(req, true);
  if (!key) return json(V1_KEY_REQUIRED, 401);
  if (!OWN_KEY_PATTERN.test(key)) return json({ error: "That is not an OpenRouter key" }, 400);
  if (!(req.headers.get("Content-Type") ?? "").startsWith("application/json")) {
    return json({ error: "Content-Type must be application/json" }, 415);
  }
  const limiter = env[r.limiter];
  if (limiter) {
    const { success } = await limiter.limit({ key: await limiterKeyFor(r.limiterKey, key) });
    if (!success) return json({ error: "Too many requests in a minute. Wait a moment." }, 429);
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Body must be JSON" }, 400);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return json({ error: "Body must be a JSON object" }, 400);
  return r.run(body as Record<string, unknown>, req, { ...env, OPENROUTER_API_KEY: key }, deps);
}
