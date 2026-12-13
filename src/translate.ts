import type { Deps, Env } from "./index";
import { FALLBACK_MODEL, FALLBACK_MODEL_ID, resolveModel, type ModelEntry, type Effort } from "./models";
import { buildMessages, maxTokensFor, type TranslateRequest } from "./prompt";
import { openRouterStream, UpstreamError } from "./openrouter";
import { OutputGuard, TagStripper } from "./guard";
import { LangTagParser } from "./langtag";

import { BALANCE_EMPTY, KEY_REJECTED } from "./keyProblems";
export { BALANCE_EMPTY, KEY_REJECTED };
export const EMPTY_ANSWER = "The model returned an empty answer. Try a higher effort or another model.";

const EMPTY_STATUS = -1;

/** Fallback only when another model may succeed: network, overload, server or stream errors. */
const shouldFallBack = (status: number, custom = false) =>
  status === 0 || status === 429 || status >= 500 ||
  // An advanced-mode model OpenRouter no longer lists answers 400 ("not a valid model ID") or 404.
  (custom && (status === 400 || status === 404));

/** Generic text for the browser; raw upstream messages stay out of the page. */
function errorText(status: number): string {
  if (status === 402) return BALANCE_EMPTY;
  if (status === 401) return KEY_REJECTED;
  if (status === EMPTY_STATUS) return EMPTY_ANSWER;
  if (status === 429) return "The model is busy. Try again in a moment.";
  return "The model is unavailable right now. Try again or pick another model.";
}

type Event = { model: string } | { detected: string } | { t: string } | { done: true } | { error: string };

type Attempt =
  | { ok: true; model: ModelEntry; first: string; rest: AsyncGenerator<string> }
  | { ok: false; status: number; message: string };

/** One model call, read up to the first text so an early failure can still fall back. */
async function attempt(req: TranslateRequest, model: ModelEntry, effort: Effort, env: Env, deps: Deps, signal: AbortSignal): Promise<Attempt> {
  const res = await openRouterStream(
    deps.fetch, env, model.id, effort,
    buildMessages({ ...req, model: model.id, effort }), maxTokensFor(req.text.length, effort), signal,
    { omitReasoning: model.custom === true },
  );
  if (!res.ok) return res;
  try {
    const first = await res.chunks.next();
    if (first.done) return { ok: false, status: EMPTY_STATUS, message: "empty answer" };
    return { ok: true, model, first: first.value, rest: res.chunks };
  } catch (e) {
    if (e instanceof UpstreamError) return { ok: false, status: 502, message: e.message };
    throw e;
  }
}

export async function translate(req: TranslateRequest, env: Env, deps: Deps, signal: AbortSignal): Promise<Response> {
  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const send = (e: Event) => writer.write(encoder.encode(JSON.stringify(e) + "\n"));

  const run = async () => {
    try {
      const primary = resolveModel(req.model)!;
      let result = await attempt(req, primary, req.effort, env, deps, signal);
      if (!result.ok && shouldFallBack(result.status, primary.custom) && primary.id !== FALLBACK_MODEL_ID) {
        const fallback = FALLBACK_MODEL;
        result = await attempt(req, fallback, fallback.recommended, env, deps, signal);
      }
      if (!result.ok) {
        await send({ error: errorText(result.status) });
        return;
      }

      await send({ model: result.model.label });
      const tag = new LangTagParser();
      const guard = new OutputGuard(req.text);
      const tags = new TagStripper(req.text);
      let detectedSent = false;
      const emit = async (text: string) => {
        if (!detectedSent && tag.detected) {
          detectedSent = true;
          await send({ detected: tag.detected });
        }
        text = tags.push(text);
        if (text) await send({ t: text });
      };
      const finish = async () => {
        await emit(guard.push(tag.end()));
        await emit(guard.end());
      };
      try {
        await emit(guard.push(tag.push(result.first)));
        for await (const chunk of result.rest) await emit(guard.push(tag.push(chunk)));
        await finish();
        await send({ done: true });
      } catch (e) {
        if (!(e instanceof UpstreamError)) throw e;
        await finish();
        await send({ error: "Translation stopped halfway. Try again." });
      }
    } catch (e) {
      if (!signal.aborted) await send({ error: "Translation failed" }).catch(() => {});
    } finally {
      await writer.close().catch(() => {});
    }
  };
  run();

  return new Response(readable, {
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" },
  });
}
