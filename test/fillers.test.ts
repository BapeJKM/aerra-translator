import { describe, expect, it } from "vitest";
import { isFiller, stripFillers } from "../src/fillers";

describe("stripFillers", () => {
  it("drops Russian hesitation sounds as MAI writes them, with their commas", () => {
    expect(stripFillers("Ам, я думаю, э, что нам, м, надо, блин, завтра, эм, пойти в магазин. Хм, часов в 12, ну или в час."))
      .toBe("Я думаю что нам надо, блин, завтра пойти в магазин. Часов в 12, ну или в час.");
  });

  it("drops them as Nemotron writes them (no commas around some)", () => {
    expect(stripFillers("Эм, я думаю, э, что нам, м, надо, блин, завтра эм пойти в магазин, хм, часов в двенадцать, ну или в час."))
      .toBe("Я думаю что нам надо, блин, завтра пойти в магазин часов в двенадцать, ну или в час.");
  });

  it("drops English hesitations from the fallback model", () => {
    expect(stripFillers("So, um, I think, uh, we should, um, hm, go to the store tomorrow, uh, maybe at noon."))
      .toBe("So I think we should go to the store tomorrow maybe at noon.");
  });

  it("returns an empty string when the phrase was only humming", () => {
    expect(stripFillers("Ммм.")).toBe("");
    expect(stripFillers("Эм... Хм.")).toBe("");
    expect(stripFillers("Um, uh...")).toBe("");
    expect(stripFillers("   ")).toBe("");
  });

  it("keeps the sentence end when the filler closes the sentence", () => {
    expect(stripFillers("Надо подумать, эм.")).toBe("Надо подумать.");
    expect(stripFillers("Ты придёшь, э?")).toBe("Ты придёшь?");
    expect(stripFillers("Готово. Эм")).toBe("Готово.");
  });

  it("treats ellipses and dashes after a filler as part of the hesitation", () => {
    expect(stripFillers("Эм... я не знаю")).toBe("Я не знаю");
    expect(stripFillers("Я, э-э, не знаю")).toBe("Я не знаю");
    expect(stripFillers("Это — м-м — сложно")).toBe("Это сложно");
  });

  it("keeps a filler-shaped unit after a number", () => {
    expect(stripFillers("Длина 5 м, ширина 10 мм.")).toBe("Длина 5 м, ширина 10 мм.");
  });

  it("leaves real words alone", () => {
    const text = "А я её видел, ну и ем сейчас. Ах, это er ist hier. Uh-huh, mm-hmm. Ama, ham, mum, hmmmm-no.";
    expect(stripFillers(text)).toBe(text);
  });

  it("does not touch text without fillers, including line breaks and spacing", () => {
    const text = "Привет!\nКак дела?  Всё хорошо.";
    expect(stripFillers(text)).toBe(text);
  });
});

describe("isFiller", () => {
  it("knows the hesitation forms", () => {
    for (const w of ["э", "ээ", "эм", "Эмм", "ам", "аа", "а-а", "м", "мм", "ммм", "м-м", "хм", "хмм", "э-э-э", "um", "Umm", "uh", "uhm", "erm", "hm", "hmm", "mm", "m-m"]) {
      expect(isFiller(w), w).toBe(true);
    }
  });

  it("does not take real words or a unit after a number", () => {
    for (const w of ["а", "е", "ее", "ем", "ах", "ну", "er", "ah", "m", "uh-huh", "mm-hmm", "мама", "um2"]) {
      expect(isFiller(w), w).toBe(false);
    }
    expect(isFiller("м", "5")).toBe(false);
    expect(isFiller("мм", "10")).toBe(false);
  });
});
