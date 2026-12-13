// The caller's own OpenRouter key every model route now needs (src/ownKey.ts).
import { OWN_KEY_HEADER } from "../src/ownKey";

export const TEST_KEY = "sk-or-v1-test000000000000000000000000";

/** The same request with the test key in the page's key header. */
export function keyed(req: Request, key = TEST_KEY): Request {
  const headers = new Headers(req.headers);
  headers.set(OWN_KEY_HEADER, key);
  return new Request(req, { headers });
}

import { handle, type Deps, type Env } from "../src/index";

/** handle() with the test key added, for route tests that are not about the key itself. */
export function keyedHandle(req: Request, env: Env, deps: Deps): Promise<Response> {
  return handle(keyed(req), env, deps);
}
