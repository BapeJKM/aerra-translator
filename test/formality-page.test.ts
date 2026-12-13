import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { FORMALITIES, shownFormality, withFormality } from "../public/formality.js";

const payload = { text: "Hi", source: "auto", target: "German", model: "m", effort: "none" };

describe("withFormality", () => {
  it("adds the form of address to Normal and Chat requests", () => {
    expect(withFormality(payload, "normal", "formal")).toEqual({ ...payload, formality: "formal" });
    expect(withFormality({ ...payload, style: "chat" }, "chat", "informal")).toEqual({ ...payload, style: "chat", formality: "informal" });
  });

  it("leaves Raw and Auto requests exactly as before", () => {
    expect(withFormality({ ...payload, style: "raw" }, "raw", "formal")).toEqual({ ...payload, style: "raw" });
    expect(withFormality(payload, "normal", "auto")).toEqual(payload);
  });

  it("lists the choices in menu order", () => {
    expect(FORMALITIES).toEqual(["auto", "informal", "formal"]);
  });
});

describe("shownFormality", () => {
  it("shows Informal under Raw, whatever is saved, and the saved choice otherwise", () => {
    expect(shownFormality("raw", "formal")).toBe("informal");
    expect(shownFormality("raw", "auto")).toBe("informal");
    expect(shownFormality("chat", "formal")).toBe("formal");
    expect(shownFormality("normal", "auto")).toBe("auto");
  });
});
