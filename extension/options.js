import { createApi, DEFAULT_SERVER } from "./lib/api.js";
import { DEFAULTS, MODEL_ID, getSettings, saveSettings } from "./lib/settings.js";

import { createPicker } from "./lib/picker.js";

const $ = (id) => document.getElementById(id);
/** tone: "bad" in red, "good" in green, none in grey. */
const say = (id, text, tone = "") => {
  $(id).textContent = text;
  $(id).classList.toggle("bad", tone === "bad" || tone === true);
  $(id).classList.toggle("good", tone === "good");
};
let address = "auto";
function showAddress() {
  const raw = $("style").value === "raw";
  $("formality").disabled = raw;
  $("formality").value = raw ? "informal" : address;
  $("address-help").textContent = raw ? "Raw is always informal." : "Auto keeps the original form of address.";
}
$("style").addEventListener("change", showAddress);
$("formality").addEventListener("change", () => { address = $("formality").value; });

const OTHER = "__other__";
const chosenModel = () => ($("model").value === OTHER ? $("custom-model").value.trim() : $("model").value);
const form = () => ({ apiKey: $("key").value.trim(), target: $("target").value, source: $("source").value, style: $("style").value, model: chosenModel(), ipa: $("ipa").checked, server: $("server").value.trim() || DEFAULT_SERVER });

/** The models the server offers (Sol, Terra, Luna), "Default" first and "Other" for any OpenRouter id. */
function fillModels(models, defaultId, saved) {
  const select = $("model");
  const defaultName = models.find((m) => m.id === defaultId)?.label ?? "Terra";
  select.replaceChildren(
    new Option(`Default (${defaultName})`, ""),
    ...models.map((m) => new Option(m.tag ? `${m.label}: ${m.tag}` : m.label, m.id)),
    new Option("Other OpenRouter model…", OTHER),
  );
  const raw = $("style").querySelector('[value="raw"]');
  const syncStyle = () => {
    raw.disabled = models.find(m => m.id === (select.value || defaultId))?.raw === false;
    if (raw.disabled && $("style").value === "raw") $("style").value = "chat";
    showAddress();
  };
  select.addEventListener("change", syncStyle);
  const listed = saved === "" || models.some((m) => m.id === saved);
  select.value = listed ? saved : OTHER;
  syncStyle();
  $("custom-model").value = listed ? "" : saved;
  $("custom-model").hidden = select.value !== OTHER;
}

async function fillLanguages(settings) {
  const select = $("target");
  try {
    const api = createApi({ fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(6000) }), getSettings: async () => settings });
    const { languages, models, defaultModel } = await api.config();
    select.replaceChildren(...languages.map((l) => new Option(l, l)));
    fillModels(models ?? [], defaultModel, settings.model);
  } catch {
    select.replaceChildren(new Option(settings.target, settings.target));
    fillModels(settings.model ? [{ id: settings.model, label: settings.model }] : [], "", settings.model);
    say("status", "Could not load the language list from the server.", true);
  }
  select.value = settings.target;
  const names = new Set(Array.from(select.options, option => option.value));
  if (settings.source !== "auto") names.add(settings.source);
  $("source").replaceChildren(new Option("Auto-detect","auto"), ...Array.from(names, name => new Option(name,name)));
  $("source").value = settings.source;
}

/** A server other than the default needs the user's permission to be called. */
async function allowServer(server) {
  if (server === DEFAULT_SERVER) return true;
  try {
    return await chrome.permissions.request({ origins: [`${new URL(server).origin}/*`] });
  } catch {
    return false;
  }
}

for (const id of ["source","target","model","style","formality"]) {
  createPicker($(id), { className: "picker-field", placement: "viewport",
    search: id === "source" || id === "target", searchLabel: "Search languages" });
}

let initial;
const submit = document.querySelector("button[type=submit]");
function busy(value) {
  $("check").disabled = submit.disabled = $("key").disabled = $("server").disabled = value;
}
async function init() {
  const s = initial = await getSettings();
  $("key").value = s.apiKey;
  $("style").value = s.style;
  $("ipa").checked = s.ipa !== false;
  $("server").value = s.server;
  address = s.formality;
  showAddress();
  await fillLanguages(s);
  busy(false);
}

async function persist(check) {
  if (submit.disabled) return;
  const values = { ...form(), formality: address };
  const id = check ? "key-status" : "status";
  const fail = message => say(id, message, "bad");
  say("status", "");
  say("key-status", "");
  if (check && !values.apiKey) return fail("Paste your key first.");
  if (values.apiKey && !/^sk-or-[A-Za-z0-9_-]{16,200}$/.test(values.apiKey)) return fail("That is not an OpenRouter key.");
  if ($("model").value === OTHER && !MODEL_ID.test(values.model)) return fail("Enter an OpenRouter model id like author/model.");
  if (!URL.canParse(values.server)) return fail("The server address is not a URL.");
  busy(true);
  try {
    if (!(await allowServer(values.server))) return fail("The extension may not call that server.");
    if (check) {
      say(id, "Checking…");
      const api = createApi({
        fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15000) }),
        getSettings: async () => ({ ...DEFAULTS, ...values }),
      });
      try {
        await api.translate("ok", { source: "auto", target: "German" });
      } catch (e) {
        return fail(e.message);
      }
    }
    // Never submit an old copy of the key when only another preference changed.
    const patch = Object.fromEntries(Object.entries(values).filter(([k, v]) => initial[k] !== v));
    await navigator.locks.request("aerra-options", async () => {
      const current = await chrome.storage.local.get({ apiKey: "", server: DEFAULT_SERVER });
      if (current.apiKey !== initial.apiKey || current.server !== initial.server) {
        return fail("Key or server changed in another tab. Reload Options before saving.");
      }
      if ("server" in patch || "apiKey" in patch) {
        patch.server = values.server;
        patch.apiKey = values.apiKey;
      }
      await saveSettings(patch);
      const saved = await chrome.storage.local.get({ apiKey: "", server: DEFAULT_SERVER });
      if (saved.apiKey !== values.apiKey || saved.server !== values.server) return fail("Could not confirm the saved key. Reload Options.");
      initial = values;
      say(id, check ? "Key verified and settings saved." : "Saved.", "good");
    });
  } catch {
    fail("Could not save your settings. Check available storage.");
  } finally {
    busy(false);
  }
}
$("check").addEventListener("click", () => persist(true));
$("form").addEventListener("submit", e => {
  e.preventDefault();
  persist(false);
});
$("form").addEventListener("input", () => {
  say("status", "");
  say("key-status", "");
});

$("model").addEventListener("change", () => {
  $("custom-model").hidden = $("model").value !== OTHER;
  if (!$("custom-model").hidden) $("custom-model").focus();
});

$("shortcuts").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));

init().catch(() => say("status", "Could not load settings. Reload Options.", "bad"));
