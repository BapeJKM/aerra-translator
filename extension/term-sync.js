// Isolated content script. Never relay arbitrary page messages or account settings.
(() => {
  if (location.origin !== "https://translate.aerra.io" || window !== window.top || chrome.extension.inIncognitoContext) return;
  const {key, previous, readSite, updateSite, merge, clean} = globalThis.aerraTerms;
  let running = false, pending = false;
  function status(value) {
    document.documentElement.dataset.glossarySyncV3 = value;
    window.dispatchEvent(new Event("aerra-terms-status"));
  }
  async function sync() {
    pending = true;
    if (running) return;
    running = true;
    try {
      do {
        pending = false;
        const before = readSite();
        const response = await chrome.runtime.sendMessage({type:"terms-sync-v3", rows:before});
        if (!response?.ok) throw Error("Sync failed");
        await updateSite(current => {
          if (JSON.stringify(current) !== JSON.stringify(before)) pending = true;
          return merge(clean(response.data), current);
        });
      } while (pending);
      status("connected");
    } catch {
      status("error");
    } finally {
      running = false;
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[key]) sync();
  });
  window.addEventListener("storage", event => { if (event.key === key || event.key === previous) sync(); });
  window.addEventListener("aerra-terms-changed", sync);
  window.addEventListener("pageshow", sync);
  window.addEventListener("focus", sync);
  sync();
})();
