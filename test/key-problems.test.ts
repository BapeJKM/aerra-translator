// A revoked key or an empty balance must say so on every route, not "unavailable" (review, 2026-12-13).
import { describe, expect, it, vi } from "vitest";
import { type Env } from "../src/index";
import { keyedHandle as handle } from "./key";
// @ts-ignore plain JS module served to the browser
import { encodeWav } from "../public/wav.js";

const env = {} as Env;
const upstream = (status: number) => vi.fn(async () => new Response(JSON.stringify({ error: { message: "x" } }), { status }));
const jsonPost = (path: string, body: unknown) =>
  new Request(`http://localhost${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const wavPost = () =>
  new Request("http://localhost/api/transcribe", { method: "POST", headers: { "Content-Type": "audio/wav" }, body: encodeWav([new Float32Array(16000).fill(0.1)], 16000, 16000) });

const ROUTES: [string, () => Request][] = [
  ["speak", () => jsonPost("/api/speak", { text: "Hello" })],
  ["transcribe", wavPost],
  ["ipa", () => jsonPost("/api/ipa", { text: "hello", variant: "English (US)" })],
  ["alternatives", () => jsonPost("/api/alternatives", { selection: "Hi", before: "", after: " there", original: "Привет", target: "English (US)" })],
];

describe("key problems on every route", () => {
  for (const [name, req] of ROUTES) {
    it(`${name}: a rejected key answers 401 key_rejected and stops`, async () => {
      const f = upstream(401);
      const res = await handle(req(), env, { fetch: f as any });
      expect(res.status, name).toBe(401);
      expect(await res.json()).toMatchObject({ code: "key_rejected" });
      expect(f, name).toHaveBeenCalledTimes(1);
    });
    it(`${name}: an empty balance answers 402 balance_empty`, async () => {
      const res = await handle(req(), env, { fetch: upstream(402) as any });
      expect(res.status, name).toBe(402);
      expect(await res.json()).toMatchObject({ code: "balance_empty", error: "OpenRouter balance is empty" });
    });
  }

  it("dictionary: reports the rejected key in its stream and tries no second model", async () => {
    const f = upstream(401);
    const res = await handle(jsonPost("/api/dictionary", { term: "bank", source: "auto", target: "Russian" }), env, { fetch: f as any });
    const events = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
    expect(events).toEqual([{ error: expect.stringContaining("rejected your key") }]);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
