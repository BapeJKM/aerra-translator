import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-ignore plain JS module of the extension
import { DEFAULTS, getSettings } from "./settings.js";

afterEach(() => vi.unstubAllGlobals());

describe("extension settings", () => {
  it("shows IPA by default and keeps a saved off", async () => {
    expect(DEFAULTS.ipa).toBe(true);
    vi.stubGlobal("chrome", { storage: { local: { get: async () => ({ ipa: false }) } } });
    expect((await getSettings()).ipa).toBe(false);
  });
});
