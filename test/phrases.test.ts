import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { DICTATION_AUTO_STOP_MS, createPhraseCutter } from "../public/phrases.js";

const RATE = 16000;
const ms = (n: number) => Math.round((RATE * n) / 1000);
const silence = (n: number) => new Float32Array(ms(n)).fill(0.001);
const speech = (n: number) => {
  const a = new Float32Array(ms(n));
  for (let i = 0; i < a.length; i++) a[i] = 0.3 * Math.sin(i / 5);
  return a;
};
const length = (frames: Float32Array[]) => frames.reduce((s, f) => s + f.length, 0);

/** Feeds audio in 128-sample blocks, like an audio worklet does. */
function feed(cutter: any, ...parts: Float32Array[]) {
  const out: Float32Array[][] = [];
  for (const p of parts) for (let i = 0; i < p.length; i += 128) out.push(...cutter.push(p.slice(i, i + 128)));
  return out;
}

describe("createPhraseCutter", () => {
  it("cuts a phrase at a pause and keeps a short pre-roll before it", () => {
    const c = createPhraseCutter(RATE);
    const got = feed(c, silence(1000), speech(1200), silence(700));
    expect(got).toHaveLength(1);
    // pre-roll (200 ms) + speech (1200 ms) + the pause that ended it (600 ms)
    expect(length(got[0])).toBeGreaterThanOrEqual(ms(1900));
    expect(length(got[0])).toBeLessThanOrEqual(ms(2100));
  });

  it("keeps short gaps between words inside one phrase", () => {
    const c = createPhraseCutter(RATE);
    const got = feed(c, speech(500), silence(250), speech(500), silence(250), speech(500), silence(700));
    expect(got).toHaveLength(1);
  });

  it("splits two phrases with a long pause between them", () => {
    const c = createPhraseCutter(RATE);
    expect(feed(c, speech(800), silence(900), speech(800), silence(900))).toHaveLength(2);
  });

  it("sends a phrase after 600 ms and stops after four seconds from the last speech", () => {
    const c = createPhraseCutter(RATE);
    expect(feed(c, speech(800), silence(580))).toHaveLength(0);
    expect(feed(c, silence(20))).toHaveLength(1);
    expect(feed(c, silence(3380))).toHaveLength(0);
    expect(c.shouldAutoStop()).toBe(false);
    expect(feed(c, silence(20), speech(800))).toHaveLength(0);
    expect(c.shouldAutoStop()).toBe(true);
    expect(c.flush()).toBeNull();
  });

  it("starts the four-second pause again when the speaker resumes", () => {
    const c = createPhraseCutter(RATE);
    expect(feed(c, speech(800), silence(3900), speech(800), silence(600))).toHaveLength(2);
    expect(c.shouldAutoStop()).toBe(false);
    feed(c, silence(3400));
    expect(c.shouldAutoStop()).toBe(true);
  });

  it("does not restart the auto-stop timer for a brief noise just before the deadline", () => {
    const c = createPhraseCutter(RATE);
    expect(feed(c, speech(800), silence(3900), speech(100))).toHaveLength(1);
    expect(feed(c, silence(20))).toHaveLength(0);
    expect(c.shouldAutoStop()).toBe(true);
    expect(c.flush()).toBeNull();
  });

  it("drops a click or cough shorter than the minimum speech", () => {
    const c = createPhraseCutter(RATE);
    expect(feed(c, silence(500), speech(100), silence(800))).toHaveLength(0);
  });

  it("stops after four seconds before the first word without sending silence", () => {
    const c = createPhraseCutter(RATE);
    expect(feed(c, silence(3980))).toHaveLength(0);
    expect(c.shouldAutoStop()).toBe(false);
    expect(feed(c, silence(20))).toHaveLength(0);
    expect(c.shouldAutoStop()).toBe(true);
    expect(c.flush()).toBeNull();
  });

  it("keeps the first words when speech begins just before the initial timeout", () => {
    const c = createPhraseCutter(RATE);
    expect(feed(c, silence(3900), speech(800), silence(600))).toHaveLength(1);
    expect(c.shouldAutoStop()).toBe(false);
  });

  it("cuts a long monologue without pauses at the maximum length", () => {
    const c = createPhraseCutter(RATE, { maxPhraseMs: 3000 });
    expect(feed(c, speech(7000)).length).toBe(2);
  });

  it("flush returns the phrase still being spoken when recording stops", () => {
    const c = createPhraseCutter(RATE);
    expect(feed(c, speech(900))).toHaveLength(0);
    const last = c.flush();
    expect(last && length(last)).toBeGreaterThan(ms(800));
    expect(c.flush()).toBeNull();
  });

  it("learns a louder room between phrases: background just above the floor stops counting as speech", () => {
    const c = createPhraseCutter(RATE, { autoStopSilenceMs: 12000 });
    const room = new Float32Array(ms(4000)).fill(0.02);
    // The room starts quiet, then gets louder bit by bit (a fan speeding up): never a phrase.
    const quiet = new Float32Array(ms(500)).fill(0.004);
    const rising = new Float32Array(ms(4000));
    for (let i = 0; i < rising.length; i++) rising[i] = 0.004 + (0.016 * i) / rising.length;
    expect(feed(c, quiet, rising, room)).toHaveLength(0);
    expect(feed(c, speech(800), room.slice(0, ms(800)))).toHaveLength(1);
  });
});

describe("dictation pause", () => {
  it("gives dictation eight seconds of silence before it stops", () => {
    expect(DICTATION_AUTO_STOP_MS).toBe(8000);
    const c = createPhraseCutter(RATE, { autoStopSilenceMs: DICTATION_AUTO_STOP_MS });
    feed(c, speech(800), silence(7000));
    expect(c.shouldAutoStop()).toBe(false);
    feed(c, silence(1000));
    expect(c.shouldAutoStop()).toBe(true);
  });
});

describe("interim audio of the phrase being spoken", () => {
  it("gives nothing before 0.7 s of speech", () => {
    const c = createPhraseCutter(RATE);
    feed(c, speech(500));
    expect(c.partial()).toBeNull();
  });

  it("gives the open phrase every 1.2 s of new audio, then nothing until the next 1.2 s", () => {
    const c = createPhraseCutter(RATE);
    feed(c, speech(1300));
    const first = c.partial();
    expect(first).not.toBeNull();
    expect(length(first)).toBeGreaterThanOrEqual(ms(1200));
    feed(c, speech(600));
    expect(c.partial()).toBeNull();
    feed(c, speech(700));
    expect(length(c.partial())).toBeGreaterThan(length(first));
  });

  it("gives nothing once the phrase has ended", () => {
    const c = createPhraseCutter(RATE);
    feed(c, speech(1300), silence(700));
    expect(c.partial()).toBeNull();
  });
});
