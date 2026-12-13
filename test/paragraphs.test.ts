import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createParagraphBuffer } from "../public/paragraphs.js";

describe("createParagraphBuffer", () => {
  it("holds a paragraph until a blank line ends it, sentences and single line breaks included", () => {
    const b = createParagraphBuffer();
    expect(b.push("Первое предложение. Второе предложение.\nЕщё строка")).toBe("");
    expect(b.push(".\n\nВторой абз")).toBe("Первое предложение. Второе предложение.\nЕщё строка.\n\n");
    expect(b.end()).toBe("Второй абз");
  });

  it("lets out several finished paragraphs at once", () => {
    const b = createParagraphBuffer();
    expect(b.push("Один.\n\nДва.\n \nТри")).toBe("Один.\n\nДва.\n \n");
    expect(b.end()).toBe("Три");
  });

  it("shows a short one-paragraph answer only when it ends", () => {
    const b = createParagraphBuffer();
    expect(b.push("Привет! Как дела? ")).toBe("");
    expect(b.end()).toBe("Привет! Как дела? ");
  });

  it("does not hold a very long paragraph forever: past the limit it lets out up to the last sentence or line", () => {
    const b = createParagraphBuffer(40);
    expect(b.push("Это первое предложение длинного абзаца. И вот второе")).toBe("Это первое предложение длинного абзаца. ");
    expect(b.end()).toBe("И вот второе");
  });

  it("returns everything in order across many small chunks", () => {
    const text = "Абзац один. Ещё фраза.\n\nАбзац два:\n- пункт\n- пункт\n\n\nКонец";
    const b = createParagraphBuffer();
    let shown = "";
    for (const ch of text) shown += b.push(ch);
    shown += b.end();
    expect(shown).toBe(text);
  });
});
