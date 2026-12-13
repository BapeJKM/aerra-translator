// The user's own OpenRouter key, sent with every API call. Since v2 (2026-12-13) the server has no
// key of its own: without this key every model route answers 401 key_required (src/index.ts).
//
// Stored encrypted: localStorage holds only AES-GCM ciphertext, and the AES key is a
// non-extractable CryptoKey kept in IndexedDB. A copied browser profile or storage export then
// has no readable key. Scripts running in this page can still use it; that is not the threat here.
export const OWN_KEY_HEADER = "X-OpenRouter-Key";
export const OWN_KEY_STORAGE = "translator.openrouterKey.enc";
/** Plain key saved by the first version (2026-12-10); moved to the encrypted entry on load. */
export const LEGACY_KEY_STORAGE = "translator.openrouterKey";
export const LIMITS_URL = "https://openrouter.ai/settings/keys";
/** The server's 401 text without a key (src/ownKey.ts KEY_REQUIRED); the page shows its key notice instead. */
export const KEY_REQUIRED_TEXT = "Add your own OpenRouter key in Settings.";
/** "1": Live also for models that offer only the Translate button (they cost more per request). */
export const LIVE_ALL_STORAGE = "translator.liveAllModels";

const toB64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** IndexedDB holder for the AES key. A CryptoKey survives structured clone without exposing its bytes. */
export function idbVault(indexedDB) {
  const open = () =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open("translator-secrets", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("keys");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const run = async (mode, fn) => {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const req = fn(db.transaction("keys", mode).objectStore("keys"));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  };
  return {
    get: (name) => run("readonly", (s) => s.get(name)),
    put: (name, value) => run("readwrite", (s) => s.put(value, name)),
  };
}

/** Saves, loads and clears the key. Without IndexedDB or WebCrypto the key lives in memory only. */
export function createKeyStore({ storage, vault, subtle }) {
  let memory = "";
  let aes = null;
  const cipherKey = async () => {
    if (aes) return aes;
    aes = (await vault.get("aes")) ?? null;
    if (!aes) {
      aes = await subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await vault.put("aes", aes);
    }
    return aes;
  };
  const remove = (name) => {
    try {
      storage.removeItem(name);
    } catch {
      /* storage disabled */
    }
  };

  const save = async (key) => {
    memory = key;
    remove(LEGACY_KEY_STORAGE);
    if (!key) {
      remove(OWN_KEY_STORAGE);
      return true;
    }
    try {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await subtle.encrypt({ name: "AES-GCM", iv }, await cipherKey(), new TextEncoder().encode(key));
      storage.setItem(OWN_KEY_STORAGE, JSON.stringify({ iv: toB64(iv), data: toB64(data) }));
      return true;
    } catch {
      remove(OWN_KEY_STORAGE);
      return false; // kept for this page only
    }
  };

  const load = async () => {
    try {
      const legacy = (storage.getItem(LEGACY_KEY_STORAGE) || "").trim();
      if (legacy) {
        await save(legacy);
        return legacy;
      }
      const saved = storage.getItem(OWN_KEY_STORAGE);
      if (!saved) return "";
      const { iv, data } = JSON.parse(saved);
      const plain = await subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, await cipherKey(), fromB64(data));
      memory = new TextDecoder().decode(plain);
    } catch {
      // Unreadable (site data partly cleared, AES key gone): the user pastes the key again.
      memory = "";
    }
    return memory;
  };

  return { load, save };
}

/** Fetch options with the key header added, or the options unchanged when there is no key. */
export function withKey(init, key) {
  if (!key) return init;
  const headers = new Headers(init?.headers);
  headers.set(OWN_KEY_HEADER, key);
  return { ...init, headers };
}

const money = (n) => `$${n.toFixed(2)}`;
const PERIOD = { daily: "a day", weekly: "a week", monthly: "a month" };

/** One line about the key's spend and limit, from /api/key. */
export function usageText(info) {
  if (info?.limit != null) {
    const period = PERIOD[info.reset] ?? "in total";
    const left = info.remaining != null ? `${money(info.remaining)} left of ` : "";
    return `Limit: ${left}${money(info.limit)} ${period}.`;
  }
  const spent = info?.monthly != null ? ` Spent this month: ${money(info.monthly)}.` : "";
  return `No spending limit on this key.${spent}`;
}

/** The link next to the usage line: change a limit the key has, or set one it lacks. */
export function limitLinkText(info) {
  return info?.limit != null ? "Change limit" : "Set a spending limit";
}

/**
 * Wires the settings dialog: shows the saved key with its spend and limit, checks a new key with
 * the server before saving, and marks the gear while a key is in use. Returns the fetch to use for
 * every API call. onKeyRequired runs once after load when no key is saved, and whenever the server
 * answers 401 key_required, so the page can ask for a key.
 */
export function setupOwnKey({ store, storage, fetchFn, button, dialog, form, input, status, usage, remove, cancel, liveAll, onChange, onOpen = () => {}, onSave = () => true, onKeyRequired = () => {} }) {
  let key = "";
  let liveAllOn = false;
  try {
    liveAllOn = storage.getItem(LIVE_ALL_STORAGE) === "1";
  } catch {
    /* storage disabled */
  }
  const ready = store.load().then((k) => {
    key = k;
    render();
    if (!key) onKeyRequired();
  });

  // Every change to the key or the switch ends here, so the page can re-check its Live switch.
  const render = () => {
    button.dataset.own = key ? "true" : "false";
    button.title = key ? "Settings: your OpenRouter key is in use" : "Settings";
    button.setAttribute("aria-label", button.title);
    remove.hidden = !key;
    liveAll.checked = liveAllOn;
    onChange(Boolean(key));
  };
  liveAll.addEventListener("change", () => {
    liveAllOn = liveAll.checked;
    try {
      storage.setItem(LIVE_ALL_STORAGE, liveAllOn ? "1" : "0");
    } catch {
      /* kept for this page only */
    }
    render();
  });
  const say = (text, error = false) => {
    status.textContent = text;
    status.classList.toggle("bad", error);
  };
  /** Checks a key with OpenRouter through the server: { info } or { error }. */
  const check = async (candidate) => {
    try {
      const res = await fetchFn("/api/key", withKey({ method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }, candidate));
      const body = await res.json().catch(() => null);
      return res.ok ? { info: body } : { error: body?.error ?? "Could not check the key. Try again." };
    } catch {
      return { error: "Could not check the key. Try again." };
    }
  };
  const limitLink = usage.parentElement?.querySelector("a");
  const setUsage = (info) => {
    usage.textContent = info ? usageText(info) : "";
    if (limitLink) limitLink.textContent = limitLinkText(info);
  };
  const showUsage = async (candidate) => {
    setUsage(null);
    if (!candidate) return;
    const { info, error } = await check(candidate);
    if (candidate !== key || !dialog.open) return;
    if (info) setUsage(info);
    else say(error, true); // a saved key that stopped working (revoked, deleted)
  };

  const open = async () => {
    await ready;
    input.value = key;
    say(key ? "Your key is in use." : "");
    onOpen();
    dialog.showModal();
    input.focus();
    showUsage(key);
  };
  button.addEventListener("click", open);
  cancel.addEventListener("click", () => dialog.close());
  remove.addEventListener("click", async () => {
    key = "";
    await store.save("");
    render();
    dialog.close();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const next = input.value.trim();
    if (next === key) {
      if (onSave(true)) dialog.close();
      return;
    }
    if (!next) { if (onSave()) remove.click(); return; }
    say("Checking the key…");
    setUsage(null);
    const { info, error } = await check(next);
    if (error) return say(error, true);
    if (!onSave()) return;
    key = next;
    const stored = await store.save(key);
    render();
    if (!stored) {
      say("Key works, but this browser cannot store it safely. It is kept until you close the page.");
    } else {
      say("Key saved.");
    }
    setUsage(info);
  });

  render();
  return {
    fetch: async (url, init) => {
      await ready;
      const res = await fetchFn(url, withKey(init, key));
      if (res.status === 401 || res.status === 402) {
        const body = await res.clone().json().catch(() => null);
        if (body?.code === "key_required") onKeyRequired();
        // A saved key OpenRouter refuses, or an empty balance: the notice says which.
        else if (body?.code === "key_rejected" || body?.code === "balance_empty") onKeyRequired(body.error);
      }
      return res;
    },
    /** Opens Settings with the key field focused (the "Add key" button). */
    open,
    /** Live is open for every model: the switch in Settings is on. */
    liveAll: () => liveAllOn,
    /** The user's own key is saved (it has loaded from storage). */
    hasKey: () => Boolean(key),
    /** Resolves once the saved key has loaded, so a check does not mistake "not loaded yet" for "no key". */
    ready,
  };
}
