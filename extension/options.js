import { createApi, DEFAULT_SERVER } from "./lib/api.js";
import { DEFAULTS, MODEL_ID, getSettings, saveSettings } from "./lib/settings.js";

const $ = (id) => document.getElementById(id);
/** tone: "bad" in red, "good" in green, none in grey. */
const say = (id, text, tone = "") => {
  $(id).textContent = text;
  $(id).classList.toggle("bad", tone === "bad" || tone === true);
  $(id).classList.toggle("good", tone === "good");
};
import { glossaryEditor } from "./lib/glossary.js";

const editor = glossaryEditor($("glossary-language"), $("glossary-terms"));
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
const form = () => ({ apiKey: $("key").value.trim(), target: $("target").value, style: $("style").value, model: chosenModel(), ipa: $("ipa").checked, server: $("server").value.trim() || DEFAULT_SERVER });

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

async function init() {
  const s = await getSettings();
  $("key").value = s.apiKey;
  $("style").value = s.style;
  $("ipa").checked = s.ipa !== false;
  $("server").value = s.server;
  address = s.formality;
  showAddress();
  await fillLanguages(s);
  editor.load(s.glossary, Array.from($("target").options, option => option.value), s.target);
  $("target").addEventListener("change", () => {
    $("glossary-language").value = $("target").value;
    $("glossary-language").dispatchEvent(new Event("change"));
  });
  document.querySelector("button[type=submit]").disabled = false;
}

$("check").addEventListener("click", async () => {
  const settings = { ...DEFAULTS, ...form() };
  if (!settings.apiKey) return say("key-status", "Paste your key first.", true);
  if (!(await allowServer(settings.server))) return say("key-status", "The extension may not call that server.", true);
  say("key-status", "Checking…");
  try {
    // Checks the key and the chosen model in one small request.
    await createApi({ fetch: (...a) => fetch(...a), getSettings: async () => settings }).translate("ok", { target: "German" });
    say("key-status", "Key works.", "good");
  } catch (e) {
    say("key-status", e.message, true);
  }
});

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const glossary = editor.read();
  if (!glossary) return;
  const values = { ...form(), formality: address, glossary };
  if (values.apiKey && !/^sk-or-[A-Za-z0-9_-]{16,200}$/.test(values.apiKey)) return say("status", "That is not an OpenRouter key.", true);
  if ($("model").value === OTHER && !MODEL_ID.test(values.model)) return say("status", "Enter an OpenRouter model id like author/model.", true);
  try {
    new URL(values.server);
  } catch {
    return say("status", "The server address is not a URL.", true);
  }
  if (!(await allowServer(values.server))) return say("status", "The extension may not call that server.", true);
  try {
    await saveSettings(values);
  } catch {
    return say("status", "Could not save your settings. Check available storage.", true);
  }
  say("status", "Saved.", "good");
});

$("model").addEventListener("change", () => {
  $("custom-model").hidden = $("model").value !== OTHER;
  if (!$("custom-model").hidden) $("custom-model").focus();
});

$("shortcuts").addEventListener("click", () => chrome.tabs.create({ url: "chrome://extensions/shortcuts" }));

init();
