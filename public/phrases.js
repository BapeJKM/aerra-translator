// Cuts live microphone audio into phrases at pauses, so each phrase can be turned into text and
// translated while the speaker goes on. Works on loudness (RMS) in 20 ms frames against a noise floor
// that follows the room between phrases (down at once, up slowly); the browser's own noise suppression
// removes steady hum before this. Leading silence is dropped except a short pre-roll, so the first
// syllable is not clipped. Speech may start the moment recording does.

/**
 * Dictation waits longer than Conversation before it stops (2026-12-11: 4 s cut him off while
 * thinking). Conversation keeps the 4 s default: there a long wait would stall the turn.
 */
export const DICTATION_AUTO_STOP_MS = 8000;

export const PHRASE_DEFAULTS = {
  frameMs: 20,
  /** A pause this long ends a phrase. */
  silenceMs: 600,
  /** Silence this long ends dictation, including before the first phrase. */
  autoStopSilenceMs: 4000,
  /** Shorter bursts (a click, a cough) are thrown away. */
  minSpeechMs: 250,
  /** A phrase is cut here even without a pause, so a long monologue still shows up. */
  maxPhraseMs: 25000,
  /** Audio kept from before the speech started. */
  prerollMs: 200,
  /**
   * Interim text while speaking (2026-12-13): OpenRouter has no streaming speech-to-text, so the open
   * phrase is sent again every this much new audio and its text shown until the phrase ends.
   */
  partialEveryMs: 1200,
  /** No interim request before this much speech: a short burst has nothing worth showing yet. */
  minPartialMs: 700,
  /** Loudness below this is always silence, however quiet the room. */
  minThreshold: 0.012,
  /** Speech must be this many times louder than the noise floor. */
  noiseFactor: 2.5,
};

export function createPhraseCutter(sampleRate, options = {}) {
  const o = { ...PHRASE_DEFAULTS, ...options };
  const frameSize = Math.max(1, Math.round((sampleRate * o.frameMs) / 1000));
  const prerollFrames = Math.round(o.prerollMs / o.frameMs);

  let pending = new Float32Array(0); // samples not yet making a whole frame
  let preroll = []; // last frames before speech
  let phrase = null; // frames of the phrase being spoken, or null
  let speechMs = 0;
  let silenceMs = 0;
  let partialAt = 0; // phrase length in frames at the last interim result
  let idleMs = 0; // measured from recording start or the last confirmed speech
  let noise = o.minThreshold / o.noiseFactor;

  const rms = (f) => {
    let sum = 0;
    for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    return Math.sqrt(sum / f.length);
  };

  function take() {
    const out = phrase;
    phrase = null;
    speechMs = 0;
    silenceMs = 0;
    partialAt = 0;
    preroll = [];
    return out;
  }

  function shouldAutoStop() {
    // Give speech that starts just before the deadline time to pass the minimum duration.
    const confirmingSpeech = phrase && silenceMs === 0;
    return idleMs >= o.autoStopSilenceMs && !confirmingSpeech;
  }

  /** Adds samples; returns the phrases (arrays of Float32Array frames) that finished in them. */
  function push(samples) {
    const done = [];
    const all = new Float32Array(pending.length + samples.length);
    all.set(pending);
    all.set(samples, pending.length);
    let at = 0;
    for (; at + frameSize <= all.length && !shouldAutoStop(); at += frameSize) {
      const frame = all.slice(at, at + frameSize);
      const level = rms(frame);
      const loud = level > Math.max(o.minThreshold, noise * o.noiseFactor);
      idleMs += o.frameMs;
      if (!phrase) {
        if (loud) {
          phrase = [...preroll];
        } else {
          noise = level < noise ? level : noise + (level - noise) * 0.01; // falls at once, rises slowly
          preroll.push(frame);
          if (preroll.length > prerollFrames) preroll.shift();
          continue;
        }
      }
      phrase.push(frame);
      if (loud) {
        speechMs += o.frameMs;
        silenceMs = 0;
        if (speechMs >= o.minSpeechMs) idleMs = 0;
      } else {
        silenceMs += o.frameMs;
      }
      const tooLong = phrase.length * o.frameMs >= o.maxPhraseMs;
      if (silenceMs >= o.silenceMs || tooLong) {
        const enough = speechMs >= o.minSpeechMs;
        const frames = take();
        if (enough) done.push(frames);
      }
    }
    pending = all.slice(at);
    return done;
  }

  /** Recording stopped: the phrase still being spoken, if it has enough speech, else null. */
  function flush() {
    const enough = phrase && speechMs >= o.minSpeechMs;
    const frames = take();
    pending = new Float32Array(0);
    return enough ? frames : null;
  }

  /** The open phrase so far for an interim transcript, when enough new audio came since the last one; else null. */
  function partial() {
    if (!phrase || speechMs < o.minPartialMs) return null;
    if ((phrase.length - partialAt) * o.frameMs < o.partialEveryMs) return null;
    partialAt = phrase.length;
    return phrase.slice();
  }

  return { push, flush, shouldAutoStop, partial };
}
