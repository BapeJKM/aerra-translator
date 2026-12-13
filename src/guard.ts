/**
 * Removes one pair of wrapper quotes or <text> tags that a model sometimes puts around the whole
 * answer. Plain answers stream through untouched. An answer that starts with an opener is held
 * until the end, because only the end shows whether the opener wraps everything.
 */
const WRAPPERS: [string, string][] = [
  ['"', '"'],
  ["«", "»"],
  ["“", "”"],
  ["<text>", "</text>"],
];

const QUOTE_CHARS = ['"', "«", "»", "“", "”", "„"];

type Mode = "undecided" | "plain" | "held";

export class OutputGuard {
  private mode: Mode = "undecided";
  private buffer = "";
  private readonly sourceStart: string;
  private readonly sourceQuoted: boolean;

  constructor(sourceText: string) {
    this.sourceStart = sourceText.trimStart();
    // A quoted source legitimately gives a quoted answer, even with another quote style.
    this.sourceQuoted = QUOTE_CHARS.some((q) => this.sourceStart.startsWith(q));
  }

  push(chunk: string): string {
    if (this.mode === "plain") return chunk;
    this.buffer += chunk;
    if (this.mode === "held") return "";

    const head = this.buffer.trimStart();
    if (!head) return "";
    const candidates = WRAPPERS.filter(([open]) => open.startsWith(head.slice(0, open.length)));
    const opener = candidates.find(([open]) => head.startsWith(open));
    const sourceHasOpener = opener && (opener[0] === "<text>" ? this.sourceStart.startsWith("<text>") : this.sourceQuoted);
    if (opener && !sourceHasOpener) {
      this.mode = "held";
      return "";
    }
    // Still a possible prefix of "<text>": wait for more characters.
    if (!opener && candidates.some(([open]) => open.length > head.length)) return "";

    this.mode = "plain";
    const out = this.buffer;
    this.buffer = "";
    return out;
  }

  end(): string {
    const text = this.buffer;
    this.buffer = "";
    if (this.mode !== "held") return text;
    const trimmed = text.trim();
    for (const [open, close] of WRAPPERS) {
      if (trimmed.length >= open.length + close.length && trimmed.startsWith(open) && trimmed.endsWith(close)) {
        const inner = trimmed.slice(open.length, trimmed.length - close.length);
        // The opener or closer inside means the quotes belong to parts, not to the whole answer.
        if (inner.includes(open) || inner.includes(close)) return text;
        return inner.trim();
      }
    }
    return text;
  }
}

/** Invisible word joiner the prompt puts after "</" in a prompt tag inside the user's text (prompt.ts). */
export const TAG_BREAK = "\u2060";

// The prompt's own tags. A model sometimes echoes one (DeepSeek ends with "</text>"); it is never
// part of a translation unless the source itself has it.
const PROMPT_TAG = /<\/?\s*(?:text|before|before_translation|after)\s*>/gi;
// The tail of the stream that may still grow into such a tag.
const TAG_START = /<\/?\s*[a-z_]*\s*$/i;

// A blank line: a line break, spaces, another line break.
const BLANK_LINE = /\n[^\S\n]*\n/;
// A run of line breaks with blank lines between them, collapsed to one line break.
const BLANK_RUN = /\n(?:[^\S\n]*\n)+/g;

/**
 * Cleans the answer as it streams: removes echoed prompt tags and the trailing whitespace, and keeps
 * the source's line structure. A source with no blank line gets none back: a model sometimes turns a
 * single line break into a paragraph break (Luna on long texts). Whitespace is held until the next
 * text arrives, so a whole run of line breaks is seen at once, even across chunks.
 */
export class TagStripper {
  private held = "";
  private readonly keep: Set<string>;
  private readonly noBlankLines: boolean;
  private readonly dropTagBreaks: boolean;

  constructor(sourceText: string) {
    this.keep = new Set((sourceText.match(PROMPT_TAG) ?? []).map((t) => t.toLowerCase()));
    this.noBlankLines = !BLANK_LINE.test(sourceText);
    this.dropTagBreaks = !sourceText.includes(TAG_BREAK);
  }

  push(chunk: string): string {
    const text = this.held + chunk;
    const tail = text.match(TAG_START);
    const cut = tail && tail[0].length <= 24 ? tail.index! : text.length;
    const done = this.strip(text.slice(0, cut));
    // Trailing whitespace waits too: at the very end it goes (the page sends the text trimmed).
    const body = done.trimEnd();
    this.held = done.slice(body.length) + text.slice(cut);
    return body;
  }

  end(): string {
    const out = this.strip(this.held).trimEnd();
    this.held = "";
    return out;
  }

  private strip(s: string): string {
    let out = s.replace(PROMPT_TAG, (t) => (this.keep.has(t.toLowerCase()) ? t : ""));
    // After the tag check: a "</text>" the user typed comes back whole once its joiner goes.
    if (this.dropTagBreaks) out = out.split(TAG_BREAK).join("");
    return this.noBlankLines ? out.replace(BLANK_RUN, "\n") : out; // a "\r" before the run stays, so "\r\n" lines stay "\r\n"
  }
}
