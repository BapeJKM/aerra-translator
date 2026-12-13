import { termManager } from "./lib/terms.js";
import { createApi } from "./lib/api.js";
import { getSettings, saveSettings } from "./lib/settings.js";

const $ = (id) => document.getElementById(id);
const api = createApi({ fetch: (...a) => fetch(...a), getSettings });

async function init() {
  const s = await getSettings();
  try {
    const { languages } = await api.config(AbortSignal.timeout(4500));
    $("target").replaceChildren(...languages.map((l) => new Option(l, l)));
  } catch {
    $("target").replaceChildren(new Option(s.target, s.target));
  }
  $("target").value = s.target;
  const button = $("open-glossary");
  const terms = globalThis.aerraTerms;
  const refresh = termManager({
    button, extension: true, languages: () => Array.from($("target").options, option => option.value),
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
  const text = $("text").value.trim();
  if (!text) return;
  $("out").classList.remove("bad");
  $("out").textContent = "Translating…";
  $("copy").hidden = true;
  try {
    const { translation } = await api.translate(text, { target: $("target").value });
    $("out").textContent = translation;
    $("copy").hidden = false;
  } catch (e) {
    $("out").textContent = e.message;
    $("out").classList.add("bad");
  }
}

$("go").addEventListener("click", translate);
$("text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) translate();
});
$("target").addEventListener("change", () => saveSettings({ target: $("target").value }));
$("copy").addEventListener("click", () => navigator.clipboard.writeText($("out").textContent));
$("options").addEventListener("click", () => chrome.runtime.openOptionsPage());

init();
