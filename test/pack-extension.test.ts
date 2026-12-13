import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
// @ts-ignore plain JS build script
import { storeFiles } from "../scripts/pack_extension.mjs";

describe("store zip contents", () => {
  const files: string[] = storeFiles(fileURLToPath(new URL("../extension/", import.meta.url)));
  it("has the manifest at the root and everything it references", () => {
    expect(files).toContain("manifest.json");
    for (const f of ["background.js", "content.js", "offscreen.html", "offscreen.js", "options.html", "popup.html", "panel.css", "lib/api.js", "lib/speech.js", "icons/icon-128.png"]) expect(files).toContain(f);
  });
  it("leaves out tests, the dev page and the README", () => {
    expect(files.some((f) => f.endsWith(".test.ts"))).toBe(false);
    expect(files).not.toContain("dev-panel.html");
    expect(files).not.toContain("README.md");
  });
});
