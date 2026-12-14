// Aerra Translator on any page: a dot next to selected text opens a translation panel (with IPA for
// English, read-aloud and copy, and the dictionary for one word); a shortcut translates the text in
// the focused field and replaces it. Network calls go through the service worker (background.js),
// so the OpenRouter key never enters the page. A classic script: the helpers load as modules.
(() => {
  if (window.__aerraTranslator) return;
  window.__aerraTranslator = true;

  const url = (path) => chrome.runtime.getURL(path);
  const libs = Promise.all([import(url("lib/place.js")), import(url("lib/replace.js"))]).then(([place, replace]) => ({ place, replace }));

  /** One request to the service worker; resolves to its data or throws its error. */
  async function ask(message) {
    const res = await chrome.runtime.sendMessage(message);
    if (!res?.ok) throw Object.assign(new Error(res?.error ?? "Something went wrong"), { code: res?.code ?? "" });
    return res.data;
  }

  // ---- Shadow DOM host: the page's styles never reach the panel and ours never leak out. ----
  const host = document.createElement("aerra-translator");
  host.style.cssText = "all: initial; position: fixed; inset: 0 auto auto 0; z-index: 2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = url("panel.css");
  root.append(style);
  const mount = () => {
    if (!host.isConnected) document.documentElement.append(host);
  };

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });

  // ---- The dot ----
  const dot = el("button", "dot");
  dot.type = "button";
  dot.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 5h12M8 3v2m3 0c-1 6-4 9-9 12m3-9c1 3 3 5 6 7m1 6 5-12 5 12m-8-4h6"/></svg>';
  dot.tabIndex = -1;
  dot.title = "Translate with Aerra";
  dot.setAttribute("aria-label", "Translate with Aerra");
  dot.hidden = true;
  root.append(dot);
  let dotText = "";
  let dotRect = null;
  let hoverTimer = 0;

  // The dot must not take the selection away: no focus on press.
  dot.addEventListener("mousedown", (e) => e.preventDefault());
  dot.addEventListener("click", () => openPanel(dotText, dotRect));
  dot.addEventListener("mouseenter", () => {
    hoverTimer = setTimeout(() => openPanel(dotText, dotRect), 300);
  });
  dot.addEventListener("mouseleave", () => clearTimeout(hoverTimer));

  const inEditable = (node) => {
    const e = node?.nodeType === 1 ? node : node?.parentElement;
    return Boolean(e?.closest?.("input, textarea, [contenteditable=''], [contenteditable='true']"));
  };

  /** The current page selection as { text, rect }, or null. */
  function currentSelection() {
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const text = sel.toString().trim();
    if (!text || text.length > 5000) return null;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (!rect.width && !rect.height) return null;
    return { text, rect, editable: inEditable(sel.anchorNode) };
  }

  async function showDot() {
    const s = currentSelection();
    if (!s || s.editable) return hideDot();
    const { place } = await libs;
    mount();
    dotText = s.text;
    dotRect = s.rect;
    const p = place.dotPosition(s.rect, viewport());
    dot.style.left = `${p.left}px`;
    dot.style.top = `${p.top}px`;
    dot.hidden = false;
  }

  function hideDot() {
    dot.hidden = true;
    clearTimeout(hoverTimer);
  }

  document.addEventListener("mouseup", (e) => {
    if (e.composedPath().includes(host)) return;
    setTimeout(showDot, 0); // the selection settles after mouseup
  });
  document.addEventListener("keyup", (e) => {
    if (e.shiftKey || e.key === "Shift") setTimeout(showDot, 0);
  });
  document.addEventListener("mousedown", (e) => {
    if (e.composedPath().includes(host)) return;
    hideDot();
    closePanel();
  });
  window.addEventListener("scroll", hideDot, { passive: true, capture: true });

  // ---- The panel ----
  const panel = el("div", "panel");
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Aerra translation");
  root.append(panel);
  let request = 0;
  let speakState = "idle"; // idle | loading | playing | paused

  const ICONS = {
    speaker: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="6" width="3.5" height="12" rx="1"/><rect x="13.5" y="6" width="3.5" height="12" rx="1"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7" r="1.4"/><circle cx="15" cy="7" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="17" r="1.4"/><circle cx="15" cy="17" r="1.4"/></svg>',
  };

  /** The panel's top row moves it: drag anywhere on it except its buttons. */
  let moved = false;
  function movePanel(x, y) {
    panel.style.left = Math.max(8, Math.min(x, innerWidth - panel.offsetWidth - 8)) + "px";
    panel.style.top = Math.max(8, Math.min(y, innerHeight - panel.offsetHeight - 8)) + "px";
  }
  window.addEventListener("resize", () => {
    if (!panel.hidden) movePanel(panel.offsetLeft, panel.offsetTop);
  });

  function makeDraggable(handle) {
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      const start = { x: e.clientX, y: e.clientY, left: panel.offsetLeft, top: panel.offsetTop };
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        moved = true;
        movePanel(start.left + ev.clientX - start.x, start.top + ev.clientY - start.y);
      };
      const end = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    });
  }

  function iconButton(icon, label) {
    const b = el("button", "icon");
    b.type = "button";
    b.innerHTML = ICONS[icon];
    b.title = label;
    b.setAttribute("aria-label", label);
    return b;
  }

  function setSpeak(button, state) {
    speakState = state;
    button.dataset.state = state;
    const [icon, title] = { idle: ["speaker", "Listen"], loading: ["stop", "Stop"], playing: ["pause", "Pause"], paused: ["speaker", "Resume"] }[state];
    button.innerHTML = ICONS[icon];
    button.title = title;
    button.setAttribute("aria-label", title);
    // Pause keeps the place; the separate Stop next to it resets the reading to the start.
    const stop = button.nextElementSibling;
    if (stop?.classList.contains("speak-stop")) stop.hidden = state !== "playing" && state !== "paused";
  }

  function place(rect) {
    libs.then(({ place: p }) => {
      if (moved) return movePanel(panel.offsetLeft, panel.offsetTop);
      const size = { width: panel.offsetWidth || 360, height: panel.offsetHeight || 160 };
      const pos = p.panelPosition(rect, size, viewport());
      panel.style.left = `${pos.left}px`;
      panel.style.top = `${pos.top}px`;
    });
  }

  function closePanel() {
    if (panel.hidden) return;
    panel.hidden = true;
    request++;
    if (speakState !== "idle") ask({ type: "audio", action: "stop" }).catch(() => {});
    speakState = "idle";
  }

  /** Error text with a way to fix it; a missing key opens the extension options. */
  function showError(body, error) {
    const box = el("div", "content error", error.message);
    if (error.code === "key_required" || /key/i.test(error.message)) {
      const b = el("button", "link", "Open options");
      b.type = "button";
      b.addEventListener("click", () => ask({ type: "open-options" }).catch(() => {}));
      box.append(" ", b);
    }
    body.replaceChildren(box);
  }

  const isWord = (text) => !/\s/.test(text) && text.length <= 40;
  const englishVariant = (language) => (language === "English (UK)" ? "English (UK)" : "English (US)");

  async function openPanel(text, rect) {
    if (!text) return;
    hideDot();
    mount();
    const mine = ++request;
    speakState = "idle";
    const close = iconButton("close", "Close");
    close.addEventListener("click", closePanel);
    moved = false;
    const head = el("div", "head");
    const grip = el("span", "grip");
    grip.innerHTML = ICONS.grip;
    grip.title = "Drag to move";
    head.append(grip, close);
    makeDraggable(head);
    const body = el("div", "body");
    body.append(el("p", "muted", "Translating…"));
    panel.replaceChildren(head, body);
    panel.hidden = false;
    place(rect);

    let result;
    let settings;
    try {
      if (!chrome.storage?.local) throw new Error("Extension reloaded. Refresh this page and try again.");
      [result, settings] = await Promise.all([ask({ type: "translate", text }), chrome.storage.local.get(["target", "ipa", "speechAuto", "speechRate", "speechVoice"])]);
    } catch (e) {
      if (mine === request) {
        showError(body, /context invalidated/i.test(e.message) ? new Error("Extension reloaded. Refresh this page and try again.") : e);
        place(rect);
      }
      return;
    }
    if (mine !== request) return;
    const target = settings.target || "English (US)";
    const translation = result.translation ?? "";
    const out = el("p", "translation", translation);
    const ipaLine = el("p", "ipa");
    ipaLine.hidden = true;
    const dict = el("div", "dict");
    dict.hidden = true;

    const speak = iconButton("speaker", "Listen");
    setSpeak(speak, "idle");
    speak.addEventListener("click", async () => {
      if (speakState === "playing") {
        setSpeak(speak, "paused");
        return ask({ type: "audio", action: "pause" }).catch(() => {});
      }
      if (speakState === "paused") {
        setSpeak(speak, "playing");
        return ask({ type: "audio", action: "resume" }).catch(() => {});
      }
      if (speakState === "loading") {
        setSpeak(speak, "idle");
        return ask({ type: "audio", action: "stop" }).catch(() => {});
      }
      setSpeak(speak, "loading");
      try {
        const played = await ask({ type: "speak", text: translation, language: target, voice: speech.voice, rate: speech.rate });
        if (speakState === "loading") setSpeak(speak, played === false ? "idle" : "playing");
      } catch (e) {
        setSpeak(speak, "idle");
        note(e.message, true); // a rejected key or an empty balance, said instead of silence
      }
    });
    // Speech options, remembered in the extension's storage: speed, voice, auto-read.
    const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
    const speech = {
      rate: RATES.includes(settings.speechRate) ? settings.speechRate : 1,
      voice: settings.speechVoice === "male" ? "male" : "female",
      auto: settings.speechAuto === true,
    };
    const chip = (cls) => {
      const b = el("button", "chip " + cls);
      b.type = "button";
      return b;
    };
    const rateChip = chip("rate");
    const voiceChip = chip("voice");
    const autoChip = chip("auto");
    const syncChips = () => {
      rateChip.textContent = `${speech.rate}×`;
      rateChip.title = `Speech speed: ${speech.rate}×`;
      voiceChip.textContent = speech.voice === "male" ? "♂" : "♀";
      voiceChip.title = speech.voice === "male" ? "Male voice" : "Female voice";
      autoChip.textContent = "Auto";
      autoChip.title = "Read every translation aloud at once";
      autoChip.setAttribute("aria-pressed", String(speech.auto));
      for (const b of [rateChip, voiceChip, autoChip]) b.setAttribute("aria-label", b.title);
    };
    const saveSpeech = () =>
      chrome.storage?.local?.set({ speechRate: speech.rate, speechVoice: speech.voice, speechAuto: speech.auto }).catch(() => {});
    rateChip.addEventListener("click", () => {
      speech.rate = RATES[(RATES.indexOf(speech.rate) + 1) % RATES.length];
      syncChips();
      saveSpeech();
      if (speakState !== "idle") ask({ type: "audio", action: "rate", rate: speech.rate }).catch(() => {});
    });
    voiceChip.addEventListener("click", () => {
      speech.voice = speech.voice === "male" ? "female" : "male";
      syncChips();
      saveSpeech();
    });
    autoChip.addEventListener("click", () => {
      speech.auto = !speech.auto;
      syncChips();
      saveSpeech();
    });
    syncChips();
    const stopSpeech = iconButton("stop", "Stop, back to the start");
    stopSpeech.classList.add("speak-stop");
    stopSpeech.hidden = true;
    stopSpeech.addEventListener("click", () => {
      setSpeak(speak, "idle");
      ask({ type: "audio", action: "stop" }).catch(() => {});
    });
    let copyTimer;
    const copy = iconButton("copy", "Copy");
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(translation);
        if (mine !== request) return;
        copy.title = "Copied";
        copy.setAttribute("aria-label", copy.title);
        copy.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>';
        clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          copy.title = "Copy";
          copy.setAttribute("aria-label", copy.title);
          copy.innerHTML = ICONS.copy;
        }, 1400);
      } catch {
        if (mine === request) note("Copy failed. Select the translation and copy it manually.", true);
      }
    });
    // Pronunciation for the English side: the translation when the target is
    // English, else the source when it was detected as English. The IPA button turns it off and on,
    // remembered in the extension's settings (like the [ ] switch on the site).
    const ipaFor = target.startsWith("English")
      ? { text: translation, language: englishVariant(target) }
      : result.detected === "English" || result.detected?.startsWith?.("English")
        ? { text, language: "English (US)" }
        : null;
    const ipaUsable = Boolean(ipaFor && ipaFor.text.length <= 600);
    let ipaOn = settings.ipa !== false;
    let ipaText = "";
    const ipaToggle = el("button", "icon ipa-toggle", "IPA");
    ipaToggle.type = "button";
    const syncIpa = () => {
      ipaToggle.setAttribute("aria-pressed", String(ipaOn));
      ipaToggle.title = ipaUsable ? (ipaOn ? "Hide pronunciation (IPA)" : "Show pronunciation (IPA)") : ipaFor ? "Pronunciation is available up to 600 characters" : "Pronunciation is shown when one side is English";
      ipaToggle.setAttribute("aria-label", ipaToggle.title);
      ipaToggle.disabled = !ipaUsable;
      ipaLine.textContent = ipaText ? `[${ipaText}]` : "";
      ipaLine.hidden = !(ipaOn && ipaText);
      place(rect);
    };
    const loadIpa = () =>
      ask({ type: "ipa", text: ipaFor.text, language: ipaFor.language })
        .then((r) => {
          if (mine !== request || !r?.ipa) return;
          ipaText = r.ipa;
          syncIpa();
        })
        .catch(() => {});
    ipaToggle.addEventListener("click", () => {
      ipaOn = !ipaOn;
      chrome.storage?.local?.set({ ipa: ipaOn }).catch(() => {});
      if (ipaOn && !ipaText) loadIpa();
      syncIpa();
    });

    const foot = el("div", "foot");
    const model = el("span", "model", result.model ?? "");
    model.title = model.textContent;
    close.before(model, rateChip, voiceChip);
    foot.append(speak, stopSpeech, autoChip, ipaToggle, copy);
    const content = el("div", "content");
    content.append(out, ipaLine, dict);
    body.replaceChildren(content, foot);
    if (speech.auto && translation) speak.click();
    syncIpa();
    if (ipaUsable && ipaOn) loadIpa();
    if (isWord(text)) {
      ask({ type: "dictionary", term: text })
        .then((r) => {
          const entries = r?.entry?.entries;
          if (mine !== request || !Array.isArray(entries) || !entries.length) return;
          dict.replaceChildren(...entries.slice(0, 4).map((entry) => {
            const row = el("p", "dict-row");
            row.append(el("span", "pos", entry.pos ?? ""), " ", (entry.senses ?? []).map((s) => (s.translations ?? []).join(", ")).filter(Boolean).join("; "));
            return row;
          }));
          dict.hidden = false;
          place(rect);
        })
        .catch(() => {});
    }
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closePanel();
  });

  // ---- A short note at the bottom right (field replace results). ----
  const toast = el("div", "toast");
  toast.hidden = true;
  toast.setAttribute("role", "status");
  root.append(toast);
  let toastTimer = 0;
  function note(text, bad = false) {
    mount();
    toast.textContent = text;
    toast.classList.toggle("bad", bad);
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast.hidden = true), bad ? 4000 : 2000);
  }

  /** The focused element, looking inside open shadow roots (web components). */
  function focused() {
    let a = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return a;
  }

  async function replaceField() {
    const field = focused();
    const { replace } = await libs;
    const snap = replace.snapshotField(field, document);
    if (!snap) return note("Click into a field with text first.", true);
    note("Translating…");
    try {
      const { translation } = await ask({ type: "translate", text: snap.text });
      if (!replace.replaceInField(field, snap, translation, document)) return note("The text changed while translating. Try again.", true);
      note("Translated");
    } catch (e) {
      note(e.message, true);
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message?.type === "show-panel") {
      const s = currentSelection();
      const text = message.text?.trim() || s?.text;
      const rect = s?.rect ?? { left: 24, top: 24, right: 24, bottom: 24, width: 0, height: 0 };
      if (text) openPanel(text, rect);
      else note("Select some text first.", true);
    } else if (message?.type === "replace-field") {
      replaceField();
    } else if (message?.type === "audio-state") {
      const b = panel.querySelector(".foot .icon"); // the speaker is the first button
      if (b) setSpeak(b, message.state);
    }
    reply(true);
    return false;
  });
})();
