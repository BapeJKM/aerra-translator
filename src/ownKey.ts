// Not in index.ts: the Worker entry module may export only handlers.

/**
 * The page sends the user's own OpenRouter key in this header. Since v2 (2026-12-13) the site is
 * open and every model call runs on the caller's key; the server has no key of its own.
 */
export const OWN_KEY_HEADER = "X-OpenRouter-Key";
/** OpenRouter keys look like sk-or-v1-<64 hex>; the check only refuses obvious junk. */
export const OWN_KEY_PATTERN = /^sk-or-[A-Za-z0-9_-]{16,200}$/;
export const KEY_INFO_URL = "https://openrouter.ai/api/v1/key";
/** Body of the 401 every model route answers when no key arrives; the page opens Settings on it. */
export const KEY_REQUIRED = { error: "Add your own OpenRouter key in Settings.", code: "key_required" } as const;

/**
 * The caller's key, or null when none was sent. The site sends it in OWN_KEY_HEADER; the public API
 * (v1 = true) takes `Authorization: Bearer <key>`.
 */
export function callerKey(req: Request, v1: boolean): string | null {
  if (v1) {
    const auth = req.headers.get("Authorization") ?? "";
    const match = auth.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() || null : null;
  }
  return req.headers.get(OWN_KEY_HEADER)?.trim() || null;
}

/** Rate-limit bucket for one key on one route: a hash prefix, so the key itself is never a limiter key. */
export async function limiterKeyFor(route: string, key: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  const hex = [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${route}:${hex}`;
}
