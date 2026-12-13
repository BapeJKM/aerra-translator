import { describe, expect, it, vi } from "vitest";
import { type Env } from "../src/index";
import { keyedHandle as handle, TEST_KEY } from "./key";
import { MODELS } from "../src/models";

const env: Env = { OPENROUTER_API_KEY: "k" };
const allow = { fetch: vi.fn() };

describe("GET /api/config", () => {
  it("serves Terra as the recommended default and pinned languages first", async () => {
    const res = await handle(new Request("http://localhost/api/config"), env, allow);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.defaultModel).toBe("~openai/gpt-terra-latest");
    expect(body.models.map((m: any) => [m.id, m.label, m.tag])).toEqual([
      ["@preset/gpt-sol-latest", "Sol", "Highest accuracy"],
      ["~openai/gpt-terra-latest", "Terra", "Recommended"],
      ["@preset/gpt-luna", "Luna", "Fast, cheap"],
    ]);
    const pinned = ["Russian", "English (US)", "English (UK)", "Ukrainian", "Bulgarian"];
    expect(body.languages.slice(0, 5)).toEqual(pinned);
    expect(body.pinned).toEqual(pinned);
  });

  it("only Luna offers Live", () => {
    expect(Object.fromEntries(MODELS.map((m) => [m.label, m.live]))).toEqual({ Terra: false, Sol: false, Luna: true });
  });

  it("Luna waits 0.8 s mid-sentence in Live", () => {
    expect(MODELS.find((m) => m.label === "Luna")?.livePauseMs).toBe(800);
  });

  it("every model's recommended effort is one of its efforts", () => {
    for (const m of MODELS) expect(m.efforts).toContain(m.recommended);
  });

  it("fixes one effort level per model, so the effort picker never shows", () => {
    const efforts = Object.fromEntries(MODELS.map((m) => [m.id, m.efforts]));
    expect(efforts).toEqual({
      "~openai/gpt-terra-latest": ["none"],
      "@preset/gpt-sol-latest": ["minimal"],
      "@preset/gpt-luna": ["none"],
    });
  });


  it("returns 404 for unknown /api routes", async () => {
    const res = await handle(new Request("http://localhost/api/nope"), env, allow);
    expect(res.status).toBe(404);
  });
});
