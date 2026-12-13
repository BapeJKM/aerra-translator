function textElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function preview(text) {
  const compact = text.trim().replace(/\s+/g, " ");
  const excerpt = compact.match(/^.{0,64}/u)[0];
  return excerpt.length < compact.length ? `${excerpt}…` : excerpt;
}

function renderEntry(entry, restore) {
  const { original, translated, source, target } = entry;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "translation-history-entry";
  button.title = "Open in translator";
  button.append(
    textElement("span", "translation-history-pair", `${source} → ${target}`),
    textElement("span", "translation-history-preview", preview(original)),
    textElement("span", "translation-history-preview translation-history-result", preview(translated)),
  );
  button.addEventListener("click", () => restore(entry));
  return button;
}

/** beforeOpen runs as the dialog opens (auto-cleanup drops old entries first). */
export function bindTranslationHistory(archive, restoreTranslation, { beforeOpen = () => {} } = {}) {
  const dialog = document.querySelector("#translation-history");
  const search = document.querySelector("#translation-history-search");
  const list = document.querySelector("#translation-history-list");
  const clear = document.querySelector("#translation-history-clear");
  const confirm = document.querySelector("#translation-history-confirm");
  const confirmClear = document.querySelector("#translation-history-confirm-clear");
  const cancel = document.querySelector("#translation-history-cancel-clear");
  const clearError = document.querySelector("#translation-history-clear-error");
  const restoreError = document.querySelector("#translation-history-restore-error");

  function restore(entry) {
    if (restoreTranslation(entry)) dialog.close();
    else restoreError.hidden = false;
  }

  function showConfirmation(show) {
    clear.hidden = show;
    confirm.hidden = !show;
    clearError.hidden = true;
  }

  function render() {
    const all = archive.search();
    const query = search.value.trim();
    const entries = query ? archive.search(query) : all;
    clear.disabled = all.length === 0;
    restoreError.hidden = true;
    if (entries.length) list.replaceChildren(...entries.map((entry) => renderEntry(entry, restore)));
    else {
      const message = query ? "No matching translations." : "Finished translations will appear here.";
      list.replaceChildren(textElement("p", "translation-history-empty", message));
    }
    list.scrollTop = 0;
  }

  for (const button of document.querySelectorAll("[data-open-translation-history]")) {
    button.addEventListener("click", () => {
      beforeOpen();
      search.value = "";
      showConfirmation(false);
      render();
      dialog.showModal();
    });
  }
  search.addEventListener("input", render);
  document.querySelector("#translation-history-close").addEventListener("click", () => dialog.close());
  clear.addEventListener("click", () => {
    showConfirmation(true);
    cancel.focus();
  });
  cancel.addEventListener("click", () => {
    showConfirmation(false);
    clear.focus();
  });
  confirmClear.addEventListener("click", () => {
    if (!archive.clear()) {
      clearError.hidden = false;
      return;
    }
    search.value = "";
    showConfirmation(false);
    render();
    search.focus();
  });

  return () => {
    if (dialog.open && !list.contains(document.activeElement)) render();
  };
}
