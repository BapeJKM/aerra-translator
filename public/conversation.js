// Conversation mode: two people, two languages, one phone. Each side has its own mic button, so the
// language is known before speech recognition (short phrases like "ok" or "да" fool auto-detect).
// A turn: tap, speak, tap again (or pause long enough) -> text -> translation -> shown and spoken.

/**
 * Joins the text of a turn's phrases in the order they were spoken, skipping empty ones.
 * Phrases are transcribed in parallel, so their answers can arrive in any order.
 */
export function joinPhrases(answers) {
  return [...answers.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, text]) => text.trim())
    .filter(Boolean)
    .join(" ");
}

/**
 * deps: { recorder, transcribe(wav, language) -> text, translate(text, from, to) -> text,
 *         speak(text, language), stopSpeech(), languages() -> { a, b }, onTurn(turn), onState(side, state, note, showWave) }
 * A turn passed to onTurn: { id, side, original, translation, from, to } and later the same id with
 * translation filled in, or error set.
 */
export function createConversation(deps) {
  let active = null; // { side, session, sent, answers, pending, stopped }
  let session = 0;
  let turnSeq = 0;
  let maxTimer = null;
  const MAX_TURN_MS = 60000;

  const state = (side, value, note = "", showWave = false) => deps.onState(side, value, note, showWave);

  function showCaptureStatus(turn) {
    const note = turn.pending ? "Recognizing speech…" : "Listening… tap again when done";
    state(turn.side, turn.stopped ? "busy" : "listening", note, true);
  }

  async function press(side) {
    if (active && active.side === side) return finish();
    if (active) return; // the other side is still talking or being translated
    deps.stopSpeech();
    const mine = ++session;
    const turn = { side, session: mine, sent: 0, answers: new Map(), pending: 0, stopped: false };
    active = turn;
    state(side, "busy", "Opening the microphone…", true);
    try {
      await deps.recorder.start((wav) => sendPhrase(wav, mine), () => finish());
    } catch (e) {
      if (active !== turn || turn.stopped) return;
      active = null;
      const denied = e && (e.name === "NotAllowedError" || e.name === "SecurityError");
      state(side, "idle", denied ? "Microphone access is blocked" : "No microphone found");
      return;
    }
    if (active !== turn || turn.stopped) return;
    showCaptureStatus(turn);
    maxTimer = setTimeout(finish, MAX_TURN_MS);
  }

  function sendPhrase(wav, mine) {
    if (!active || active.session !== mine) return;
    const turn = active;
    const seq = turn.sent++;
    turn.pending++;
    if (!turn.stopped && turn.pending === 1) showCaptureStatus(turn);
    const { a, b } = deps.languages();
    deps
      .transcribe(wav, turn.side === "a" ? a : b)
      .catch(() => "")
      .then((text) => {
        if (turn.session !== session) return;
        turn.answers.set(seq, text || "");
        turn.pending--;
        if (turn.pending > 0) return;
        if (turn.stopped) complete(turn);
        else showCaptureStatus(turn);
      });
  }

  function finish() {
    if (!active || active.stopped) return;
    clearTimeout(maxTimer);
    const turn = active;
    turn.stopped = true;
    const last = deps.recorder.stop();
    if (last) sendPhrase(last, turn.session);
    if (turn.pending === 0) complete(turn);
    else showCaptureStatus(turn);
  }

  async function complete(turn) {
    if (active !== turn) return;
    const original = joinPhrases(turn.answers);
    if (!original) {
      active = null;
      state(turn.side, "idle", "No speech heard");
      return;
    }
    const { a, b } = deps.languages();
    const [from, to] = turn.side === "a" ? [a, b] : [b, a];
    const entry = { id: ++turnSeq, side: turn.side, original, translation: "", from, to };
    deps.onTurn(entry);
    state(turn.side, "busy", "Translating…");
    let translation = "";
    try {
      translation = (await deps.translate(original, from, to)).trim();
    } catch (e) {
      entry.error = e?.message || "Translation failed";
    }
    if (turn.session !== session) return;
    active = null;
    if (!translation && !entry.error) entry.error = "Translation failed";
    entry.translation = translation;
    deps.onTurn(entry);
    state(turn.side, "idle", entry.error ?? "");
    if (translation) deps.speak(translation, to);
  }

  /** Stops whatever is going on (closing the screen). */
  function cancel() {
    clearTimeout(maxTimer);
    if (active) {
      deps.recorder.cancel();
      state(active.side, "idle", "");
    }
    active = null;
    session++;
    deps.stopSpeech();
  }

  return { press, cancel, isBusy: () => active !== null };
}
