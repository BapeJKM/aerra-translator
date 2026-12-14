import type { Env } from "./index";
import { PRESET_ROUTES, TERRA_MODEL_ID, type Effort } from "./models";

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export const TEMPERATURE = 0; // a translation has one right answer: no creative sampling

export class UpstreamError extends Error {}

export type StreamResult =
  | { ok: true; chunks: AsyncGenerator<string> }
  | { ok: false; status: number; message: string };

type Message = { role: "system" | "user"; content: string };

export function reasoningParam(effort: Effort) {
  return effort === "none" ? { enabled: false } : { effort };
}

/** Starts a streaming chat completion; yields content deltas, throws UpstreamError on a stream error. */
export async function openRouterStream(
  fetchFn: typeof fetch,
  auth: Pick<Env, "OPENROUTER_API_KEY">,
  model: string,
  effort: Effort,
  messages: Message[],
  maxTokens: number,
  signal?: AbortSignal,
  /** omitReasoning: an advanced-mode model of unknown kind gets no reasoning field (its own default). */
  { omitReasoning = false }: { omitReasoning?: boolean } = {},
): Promise<StreamResult> {
  // Keep Terra on the endpoint and request format used in the translation benchmarks.
  const terra = model === TERRA_MODEL_ID;
  // Presets live in the maintainer's OpenRouter account and every call runs on the caller's key: send what the preset holds.
  const route = PRESET_ROUTES[model];
  const provider = terra ? { order: ["amazon-bedrock/us-east-1"], allow_fallbacks: true } : route?.provider;
  let res: Response;
  try {
    res = await fetchFn(OPENROUTER_URL, {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${auth.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "X-Title": "translate.aerra.io",
      },
      body: JSON.stringify({
        model: route?.model ?? model,
        messages,
        stream: true,
        temperature: TEMPERATURE,
        max_tokens: maxTokens,
        ...(omitReasoning ? {} : { reasoning: terra ? { effort } : reasoningParam(effort) }),
        ...(provider ? { provider } : {}),
      }),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    return { ok: false, status: 0, message: "Network error reaching OpenRouter" };
  }
  if (!res.ok || !res.body) {
    let message = `OpenRouter returned ${res.status}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body.error?.message) message = body.error.message;
    } catch {
      /* keep the status message */
    }
    return { ok: false, status: res.status, message };
  }
  return { ok: true, chunks: parseSse(res.body) };
}

async function* parseSse(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue; // SSE comments such as ": OPENROUTER PROCESSING"
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          finished = true;
          return;
        }
        let event: any;
        try {
          event = JSON.parse(data);
        } catch {
          continue;
        }
        if (event.error) throw new UpstreamError(event.error.message ?? "OpenRouter stream error");
        const choice = event.choices?.[0];
        if (choice?.finish_reason === "error") throw new UpstreamError("Model stopped with an error");
        const content = choice?.delta?.content;
        if (content) yield content;
      }
    }
  } finally {
    // Stopped early (client gone, error): close the upstream stream so the model stops generating.
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
