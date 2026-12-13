// Makes the locked-voice reference clips for every language in LANGUAGES that has none yet:
// 1. translates the English clip line into the missing languages (Sol, one call) and adds them to
//    src/voiceClipTexts.ts;
// 2. asks Fish Audio for each voice in each language, with the voice persona plus "native <language>
//    speaker", and saves public/voices/<voice>-<code>.mp3. Existing clips are never overwritten.
//
// Usage:
//   npx esbuild scripts/make_voice_clips.ts --bundle --platform=node --format=esm --outfile=scripts/out/make_voice_clips.mjs
//   node scripts/out/make_voice_clips.mjs
// Costs: one Sol call (about a cent); Fish S3 Pro is on the free tier, which rate-limits per minute,
// so the script waits on 429. Safe to re-run: it resumes where it stopped.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LANGUAGES } from "../src/languages";
import { CLIP_TEXTS } from "../src/voiceClipTexts";
import { VOICES, clipCode, personaFor } from "../src/voices";
import { TTS_MODEL } from "../src/speak";
import { DEFAULT_MODEL_ID } from "../src/models";

// The bundle runs from scripts/out/, two levels below the project root.
const root = new URL("../../", import.meta.url);
const key = readFileSync(new URL(".dev.vars", root), "utf8").match(/^OPENROUTER_API_KEY=(.+)$/m)?.[1]?.trim();
if (!key) throw new Error("OPENROUTER_API_KEY missing in .dev.vars");
const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
const BASE_LINE = CLIP_TEXTS["English (US)"];
// Real speech for a sentence this long is tens of kilobytes; less means a failed generation.
const MIN_CLIP_BYTES = 20000;

const texts: Record<string, string> = { ...CLIP_TEXTS };
const missing = LANGUAGES.filter((l) => !texts[l]);
if (missing.length) {
  console.log(`Translating the clip line into ${missing.length} languages...`);
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: DEFAULT_MODEL_ID,
      temperature: 0.3,
      max_tokens: 6000,
      messages: [
        {
          role: "system",
          content:
            "Translate the English line into each listed language, the way a native speaker would naturally say it in casual speech, in that language's usual script. " +
            'Answer with JSON only: {"<language name exactly as listed>": "<translation>", ...}.',
        },
        { role: "user", content: `Line: ${BASE_LINE}\nLanguages: ${missing.join("; ")}` },
      ],
    }),
  });
  const content: string = ((await res.json()) as any).choices?.[0]?.message?.content ?? "";
  const got = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1));
  for (const l of missing) {
    if (typeof got[l] !== "string" || !got[l].trim()) throw new Error(`No translation for ${l}`);
    texts[l] = got[l].trim();
  }
  const lines = LANGUAGES.map((l) => `  ${JSON.stringify(l)}: ${JSON.stringify(texts[l])},`);
  const file = new URL("src/voiceClipTexts.ts", root);
  const head = readFileSync(file, "utf8").split("export const CLIP_TEXTS")[0];
  writeFileSync(file, `${head}export const CLIP_TEXTS: Record<string, string> = {\n${lines.join("\n")}\n};\n`);
  console.log("Wrote src/voiceClipTexts.ts");
}

let made = 0;
for (const language of LANGUAGES) {
  for (const voice of VOICES) {
    const out = new URL(`public/voices/${voice.id}-${clipCode(language)}.mp3`, root);
    if (existsSync(out)) continue;
    let audio: Buffer | null = null;
    for (let attempt = 1; attempt <= 6 && !audio; attempt++) {
      const res = await fetch("https://openrouter.ai/api/v1/audio/speech", {
        method: "POST",
        headers,
        body: JSON.stringify({ model: TTS_MODEL, input: texts[language], response_format: "mp3", instructions: personaFor(voice, language) }),
      });
      const buf = res.ok ? Buffer.from(await res.arrayBuffer()) : null;
      if (buf && buf.length >= MIN_CLIP_BYTES) audio = buf;
      else {
        console.log(`  retry ${language} ${voice.id}: ${res.status} ${buf?.length ?? 0} bytes`);
        // The free tier limits requests per minute: wait longer on each 429.
        await new Promise((r) => setTimeout(r, res.status === 429 ? 20000 * attempt : 2000));
      }
    }
    if (!audio) throw new Error(`Could not make the ${voice.id} clip for ${language}`);
    writeFileSync(out, audio);
    made++;
    console.log(`${voice.id}-${clipCode(language)}.mp3 ${audio.length} bytes`);
  }
}
console.log(`Done: ${made} new clips.`);
