import { termManager } from "./lib/terms.js";
import { createApi } from "./lib/api.js";
import { getSettings, saveSettings } from "./lib/settings.js";

import { createPicker } from "./lib/picker.js";

const $ = (id) => document.getElementById(id);
const api = createApi({ fetch: (...a) => fetch(...a), getSettings });

let detected, requestId = 0;
function invalidate() {
  detected = undefined;
  requestId++;
  $("out").textContent = "";
  $("copy").hidden = true;
}
for (const id of ["source","target"]) {
  createPicker($(id), { className: "picker-field", placement: "viewport",
    search: id === "source" || id === "target", searchLabel: "Search languages" });
}

async function init() {
  const s = await getSettings();
  try {
    const { languages } = await api.config(AbortSignal.timeout(4500));
    $("target").replaceChildren(...languages.map((l) => new Option(l, l)));
  } catch {
    $("target").replaceChildren(new Option(s.target, s.target));
  }
  $("target").value = s.target;
  const names = new Set(Array.from($("target").options, option => option.value));
  if (s.source !== "auto") names.add(s.source);
  $("source").replaceChildren(new Option("Auto-detect","auto"), ...Array.from(names, name => new Option(name,name)));
  $("source").value = s.source;
  const button = $("open-glossary");
  const terms = globalThis.aerraTerms;
  const refresh = termManager({
    button, extension: true, languages: () => Array.from($("target").options, option => option.value),
    from: () => $("source").value === "auto" ? (detected === "English" ? "English (US)" : detected) : $("source").value,
    target: () => $("target").value, selection: () => $("text").value.slice($("text").selectionStart, $("text").selectionEnd),
    save: async change => {
      const response = await chrome.runtime.sendMessage({type:"terms-edit", change});
      if (!response?.ok) throw Error(response?.error ?? "Could not save your glossary.");
      return response.data;
    },
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[terms.key]) terms.readChrome().then(refresh);
  });
  refresh(await terms.readChrome());
  button.disabled = false;
  if (!s.apiKey) {
    $("out").textContent = "Add your OpenRouter key in Options to start.";
    $("out").classList.add("bad");
  }
  $("text").focus();
}

async function translate() {
  const id = ++requestId;
  const text = $("text").value.trim();
  if (!text) return;
  $("out").classList.remove("bad");
  $("out").textContent = "Translating…";
  $("copy").hidden = true;
  try {
    const result = await api.translate(text, { source: $("source").value, target: $("target").value });
    if (id !== requestId) return;
    const { translation } = result;
    detected = result.detected;
    $("out").textContent = translation;
    $("copy").hidden = false;
  } catch (e) {
    if (id !== requestId) return;
    $("out").textContent = e.message;
    $("out").classList.add("bad");
  }
}

$("go").addEventListener("click", translate);
$("text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) translate();
});
$("source").addEventListener("change", () => saveSettings({ source: $("source").value }));
$("text").addEventListener("input", invalidate);
for (const field of ["source", "target"]) $(field).addEventListener("change", invalidate);
$("target").addEventListener("change", () => saveSettings({ target: $("target").value }));
$("copy").addEventListener("click", () => navigator.clipboard.writeText($("out").textContent));
$("options").addEventListener("click", () => chrome.runtime.openOptionsPage());

init();
