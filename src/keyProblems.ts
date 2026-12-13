/**
 * Upstream answers that mean the caller's own key cannot pay: since v2 (2026-12-13) every request
 * runs on the caller's key, so a revoked key or an empty balance is the likely cause of a failure.
 * Every route reports these as such instead of a generic "unavailable" (review, 2026-12-13).
 */
export const KEY_REJECTED = "OpenRouter rejected your key. Check it in Settings.";
export const BALANCE_EMPTY = "OpenRouter balance is empty";

export type KeyProblem = { status: 401 | 402; code: "key_rejected" | "balance_empty"; error: string };

export function keyProblem(status: number): KeyProblem | null {
  if (status === 401) return { status: 401, code: "key_rejected", error: KEY_REJECTED };
  if (status === 402) return { status: 402, code: "balance_empty", error: BALANCE_EMPTY };
  return null;
}

/** Thrown by a model helper so its route answers with the key problem and tries no other model. */
export class KeyProblemError extends Error {
  constructor(readonly problem: KeyProblem) {
    super(problem.error);
  }
}

/** Throws KeyProblemError for 401/402; any other status returns so the caller can fall back. */
export function throwIfKeyProblem(status: number): void {
  const p = keyProblem(status);
  if (p) throw new KeyProblemError(p);
}

export function keyProblemResponse(p: KeyProblem): Response {
  return new Response(JSON.stringify({ error: p.error, code: p.code }), { status: p.status, headers: { "Content-Type": "application/json" } });
}
