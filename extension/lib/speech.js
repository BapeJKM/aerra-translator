// Read-aloud for the panel, run by the service worker. Audio plays in an offscreen page (page CSPs
// often block extension audio). State lives in chrome.storage.session, not in worker memory: Chrome
// stops an idle service worker and closes an audio page that has been paused for a while.
//   - stop during loading cancels the play that would follow (a request number);
//   - resume after the offscreen page closed recreates it and plays from the paused time;
//   - the end of playback reaches the tab even after the worker restarted.

export function createSpeechControl({ fetchAudio, offscreen, session, notifyTab }) {
  let seq = 0;
  const send = (message) => offscreen.send({ target: "offscreen", ...message });
  const ensure = async () => {
    if (!(await offscreen.has())) await offscreen.create();
  };

  /** Plays text for a tab; false when a stop or a newer speak came first. opts: { voice, rate }. */
  async function speak(text, language, tab, opts = {}) {
    const rate = opts.rate || 1;
    const id = ++seq;
    const before = await session.get();
    if (before?.tab != null && before.tab !== tab) notifyTab(before.tab, "idle");
    if (await offscreen.has()) await send({ action: "stop" });
    const data = await fetchAudio(text, language, opts.voice);
    if (id !== seq) return false;
    await ensure();
    if (id !== seq) return false;
    await send({ action: "play", data, at: 0, rate });
    await session.set({ tab, data, at: 0, rate });
    return true;
  }

  async function pause() {
    const state = await session.get();
    if (!state || !(await offscreen.has())) return;
    const at = await send({ action: "pause" });
    await session.set({ ...state, at: typeof at === "number" ? at : state.at });
  }

  /** Continues from where it paused; false (and the tab told) when there is nothing to resume. */
  async function resume(tab) {
    const state = await session.get();
    if (!state?.data) {
      if (tab != null) notifyTab(tab, "idle");
      return false;
    }
    if (await offscreen.has()) {
      await send({ action: "resume" });
      return true;
    }
    await ensure();
    await send({ action: "play", data: state.data, at: state.at ?? 0, rate: state.rate ?? 1 });
    return true;
  }

  /** A new speed applies to what is playing now and to a later resume. */
  async function setRate(rate) {
    const state = await session.get();
    if (state) await session.set({ ...state, rate });
    if (await offscreen.has()) await send({ action: "rate", rate });
  }

  async function stop() {
    seq++;
    if (await offscreen.has()) await send({ action: "stop" });
    await session.set(null);
  }

  /** The offscreen page reports the end of playback. */
  async function ended() {
    const state = await session.get();
    if (state?.tab != null) notifyTab(state.tab, "idle");
    await session.set(null);
  }

  return { speak, pause, resume, stop, ended, setRate };
}
