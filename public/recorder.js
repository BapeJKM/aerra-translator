// Microphone recorder for voice input. Captures raw samples through an audio worklet, cuts them into
// phrases at pauses (phrases.js) and hands each finished phrase to onPhrase as a 16 kHz mono WAV while
// recording goes on (see wav.js for why WAV).
import { encodeWav } from "./wav.js";
import { createPhraseCutter } from "./phrases.js";

/** options go to the phrase cutter (phrases.js), e.g. { autoStopSilenceMs } for a longer wait. */
export function createRecorder(options = {}) {
  let stream = null;
  let ctx = null;
  let cutter = null;
  let rate = 16000;
  let generation = 0;

  const toWav = (frames) => encodeWav(frames, rate, 16000);

  /**
   * Opens the mic and forwards completed phrases and the end-of-dictation signal. onPartial, when
   * given, gets the phrase still being spoken now and then for an interim transcript. Partials and the
   * finished phrase share one phrase id, so a late interim answer can be told apart.
   */
  async function start(onPhrase, onAutoStop, onPartial) {
    let phraseId = 1;
    const mine = ++generation;
    const captured = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    // The screen can close while the browser is still asking for permission.
    if (mine !== generation) {
      captured.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = captured;
    try {
      ctx = new AudioContext();
      rate = ctx.sampleRate;
      const activeCutter = (cutter = createPhraseCutter(rate, options));
      await ctx.audioWorklet.addModule("/worklets/pcm.js");
      if (mine !== generation) return;
      const source = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, "pcm-capture");
      node.port.onmessage = (e) => {
        if (cutter !== activeCutter) return;
        for (const frames of activeCutter.push(e.data)) onPhrase(toWav(frames), phraseId++);
        const open = onPartial ? activeCutter.partial() : null;
        if (open) onPartial(toWav(open), phraseId);
        if (activeCutter.shouldAutoStop()) onAutoStop();
      };
      // A silent sink keeps the worklet pulled by the audio graph without playing the mic back.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      source.connect(node).connect(mute).connect(ctx.destination);
    } catch (e) {
      if (mine === generation) release();
      throw e;
    }
  }

  function release() {
    generation++;
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
    stream = null;
    ctx = null;
    cutter = null;
  }

  /** Stops; returns the phrase still being spoken as WAV, or null when there was none. */
  function stop() {
    const last = cutter ? cutter.flush() : null;
    release();
    return last ? toWav(last) : null;
  }

  /** Stops and throws away whatever was not sent yet. */
  function cancel() {
    release();
  }

  return { start, stop, cancel };
}
