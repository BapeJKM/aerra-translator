import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { modelOptions, requestModel, speechExtras, sttQuery } from "../public/advanced.js";

const base = { advanced: false, customText: "", customStt: "", customTts: "", customTtsVoice: "", customTtsFormat: "", model: "~openai/gpt-terra-latest", effort: { "~openai/gpt-terra-latest": "none" } };

describe("requestModel", () => {
  it("uses the main picker's model while advanced mode is off", () => {
    expect(requestModel({ ...base, customText: "acme/x" })).toEqual({ model: "~openai/gpt-terra-latest", effort: "none" });
  });
  it("uses the custom translation model with advanced mode on", () => {
    expect(requestModel({ ...base, advanced: true, customText: "acme/x" })).toEqual({ model: "acme/x", effort: "none" });
  });
  it("falls back to the main model when advanced mode has no custom choice", () => {
    expect(requestModel({ ...base, advanced: true })).toEqual({ model: "~openai/gpt-terra-latest", effort: "none" });
  });
});

describe("speech and dictation extras", () => {
  it("adds nothing while advanced mode is off", () => {
    expect(speechExtras({ ...base, customTts: "g/tts" })).toEqual({});
    expect(sttQuery({ ...base, customStt: "openai/whisper-1" })).toBe("");
  });
  it("sends the custom speech model, voice and format", () => {
    expect(speechExtras({ ...base, advanced: true, customTts: "g/tts", customTtsVoice: "Kore", customTtsFormat: "wav" })).toEqual({ model: "g/tts", modelVoice: "Kore", format: "wav" });
    expect(speechExtras({ ...base, advanced: true, customTts: "g/tts" })).toEqual({ model: "g/tts" });
  });
  it("adds the dictation model as a query parameter", () => {
    expect(sttQuery({ ...base, advanced: true, customStt: "openai/whisper-1" })).toBe("model=openai%2Fwhisper-1");
  });
});

describe("modelOptions", () => {
  it("starts with Default and tags free models", () => {
    const list = [{ id: "a/b", name: "A B" }, { id: "c/d:free", name: "C D", free: true }];
    expect(modelOptions(list, "Terra")).toEqual([
      { value: "", label: "Default", hint: "Terra" },
      { value: "a/b", label: "A B", hint: "" },
      { value: "c/d:free", label: "C D", hint: "Free" },
    ]);
  });
});
