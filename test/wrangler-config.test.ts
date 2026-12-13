import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const config = JSON.parse(
  readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""),
);

describe("wrangler.jsonc", () => {
  it("lets a client disconnect abort the upstream OpenRouter call", () => {
    // request.signal is on by default from 2026-11-17; older dates need the explicit flag.
    const byDate = config.compatibility_date >= "2026-11-17";
    expect(byDate || (config.compatibility_flags ?? []).includes("enable_request_signal")).toBe(true);
  });

  it("rate-limits dictionary and speech with the TRANSLATE_LIMITER binding", () => {
    const rl = config.ratelimits.find((r: any) => r.name === "TRANSLATE_LIMITER");
    expect(rl.simple).toEqual({ limit: 30, period: 60 });
  });

  it("rate-limits translations with their own LIVE_LIMITER binding in a separate namespace", () => {
    const rl = config.ratelimits.find((r: any) => r.name === "LIVE_LIMITER");
    expect(rl.simple).toEqual({ limit: 300, period: 60 });
    const other = config.ratelimits.find((r: any) => r.name === "TRANSLATE_LIMITER");
    expect(rl.namespace_id).not.toBe(other.namespace_id);
  });

  it("has no public workers.dev URL that would bypass Access", () => {
    expect(config.workers_dev).toBe(false);
  });
});

describe("wrangler.jsonc v2", () => {
  it("has no Cloudflare Access vars: the site is open, every user brings a key", () => {
    expect(config.vars?.ACCESS_AUD).toBeUndefined();
    expect(config.vars?.ACCESS_TEAM_DOMAIN).toBeUndefined();
  });
});
