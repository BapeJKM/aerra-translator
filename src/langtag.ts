import { LANGUAGES } from "./languages";

/**
 * The prompt asks the model to start with "@@lang: <language>@@" naming the language the source
 * text is written in. This parser strips that line from the stream and keeps the language, so the
 * page can suggest the right source language. Answers without the tag pass through untouched.
 */
const PREFIX = "@@lang:";
const MAX_TAG = 60;
// Plain "English" stays variant-free: the page matches it to whichever English variant is on screen.
const ALIASES: Record<string, string> = { chinese: "Chinese (Simplified)", mandarin: "Chinese (Simplified)", english: "English" };

export function normalizeLanguage(name: string): string | undefined {
  const key = name.trim().toLowerCase();
  return LANGUAGES.find((l) => l.toLowerCase() === key) ?? ALIASES[key];
}

export class LangTagParser {
  detected: string | undefined;
  private state: "start" | "afterTag" | "pass" = "start";
  private buffer = "";

  push(chunk: string): string {
    if (this.state === "pass") return chunk;
    if (this.state === "afterTag") return this.skipTagNewline(chunk);
    this.buffer += chunk;
    const head = this.buffer.trimStart();

    if (head.length < PREFIX.length && PREFIX.startsWith(head)) return ""; // could still become a tag
    if (!head.startsWith(PREFIX)) return this.flush();

    const close = head.indexOf("@@", PREFIX.length);
    if (close === -1) return head.length > MAX_TAG ? this.flush() : "";
    this.detected = normalizeLanguage(head.slice(PREFIX.length, close));
    this.buffer = "";
    this.state = "afterTag";
    return this.skipTagNewline(head.slice(close + 2));
  }

  end(): string {
    return this.state === "start" ? this.flush() : "";
  }

  /** Drops the line break and any blank lines after the tag, even across later chunks. */
  private skipTagNewline(chunk: string): string {
    if (/^\s*$/.test(chunk)) return "";
    this.state = "pass";
    return chunk.replace(/^(?:[ \t]*\r?\n)+/, "");
  }

  private flush(): string {
    const out = this.buffer;
    this.buffer = "";
    this.state = "pass";
    return out;
  }
}
