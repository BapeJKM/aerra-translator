/**
 * Posts one translation request and reads its NDJSON answer, calling onEvent for each event while
 * keepGoing() is true. An HTTP error becomes one { error } event. Throws only on network failure
 * or abort.
 */
export async function postTranslate(fetchFn, payload, signal, onEvent, keepGoing = () => true) {
  const res = await fetchFn("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload.glossary?.length > 100 ? { ...payload, glossary: payload.glossary.slice(0, 100) } : payload),
    signal,
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && body.error) message = body.error;
    } catch {
      /* keep status message */
    }
    onEvent({ error: message });
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (keepGoing()) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue; // skip a damaged line, keep the rest of the translation
      }
      onEvent(event);
    }
  }
}

// Runs one translation request at a time. A new run aborts the previous one, and events from an
// older run are dropped, so a slow old answer can never overwrite a newer one.
export function createRunner(fetchFn, onEvent) {
  let current = null; // { id, controller, key }
  let nextId = 0;
  let lastDoneKey = null; // payload of the last run that finished cleanly

  function cancel() {
    if (current) current.controller.abort();
    current = null;
  }

  function run(payload, { force = false } = {}) {
    const key = JSON.stringify(payload);
    // Same text and settings as the finished translation on screen, or as the one still streaming:
    // nothing to pay for again.
    if (!force && ((key === lastDoneKey && !current) || current?.key === key)) return false;
    execute(payload, key);
    return true;
  }

  async function execute(payload, key) {
    cancel();
    lastDoneKey = null;
    const id = ++nextId;
    const controller = new AbortController();
    current = { id, controller, key };
    const live = () => current && current.id === id;
    const emit = (e) => {
      if (!live()) return;
      if ("done" in e) lastDoneKey = key;
      onEvent(e);
    };

    try {
      await postTranslate(fetchFn, payload, controller.signal, emit, live);
    } catch (e) {
      if (controller.signal.aborted) return;
      emit({ error: "Network error, check your connection" });
    } finally {
      if (live()) current = null;
    }
  }

  return { run, cancel };
}
