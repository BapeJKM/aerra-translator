import "./term-store.js";

const paths = {
  book: "M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14",
  close: "M6 6l12 12M6 18 18 6",
  edit: "m14 5 5 5M4 20l5-1L21 7l-4-4L5 15z",
  remove: "M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  add: "M12 5v14M5 12h14",
};
const icon = name => '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + paths[name] + '"/></svg>';

export function termManager({button, languages, target, save, selection, extension = false}) {
  const {fold} = globalThis.aerraTerms;
  const dialog = document.createElement("dialog");
  dialog.className = "terms";
  dialog.setAttribute("aria-labelledby","terms-title");
  dialog.innerHTML = `
    <header><h2 id="terms-title">${icon("book")}Glossary</h2>
      <button type="button" aria-label="Close glossary" class="tm-close">${icon("close")}</button></header>
    <div class="tm-tools">
      <select aria-label="Glossary target language"></select>
      <div class="tm-search">${icon("search")}<input type="search" placeholder="Search terms" aria-label="Search terms"></div>
    </div>
    <form>
      <label>Source term<input name="term" required maxlength="100" placeholder="e.g. workspace" autocomplete="off"></label>
      <label>Preferred translation<input name="preferred" required maxlength="100" placeholder="Translation" autocomplete="off"></label>
      <div class="tm-actions">
        <button type="button" class="tm-cancel" hidden>Cancel</button>
        <button type="submit" class="tm-save"></button>
      </div>
    </form>
    <p role="alert" hidden></p>
    <div class="tm-meta"><strong></strong><span></span></div>
    <div class="tm-list"></div>
    <footer></footer>`;
  document.body.append(dialog);
  const q = s => dialog.querySelector(s);
  const language = q("select"), form = q("form"), source = q("[name=term]"), preferred = q("[name=preferred]");
  const search = q("[type=search]"), cancel = q(".tm-cancel"), submit = q(".tm-save"), list = q(".tm-list");
  let rows = [], editing = null, deleting = null, busy = false;
  function error(message = "") {
    q("[role=alert]").textContent = message;
    q("[role=alert]").hidden = !message;
  }
  function status() {
    const state = document.documentElement.dataset.glossarySync;
    q("footer").textContent = extension
      ? "Syncs when you open translate.aerra.io in this Chrome profile."
      : state === "connected" ? "Connected to the Chrome extension in this profile."
      : state === "error" ? "Sync paused. Reload this page to reconnect."
      : "Saved in this browser. Sync works with the Chrome extension.";
  }
  function start(row = null) {
    editing = row;
    deleting = null;
    source.value = row?.term ?? "";
    preferred.value = row?.preferred ?? "";
    submit.innerHTML = row ? "Save" : icon("add") + "Add";
    cancel.hidden = !row;
    error();
  }
  function action(name, label, fn, danger = false) {
    const b = document.createElement("button");
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    if (paths[name]) b.innerHTML = icon(name);
    else b.textContent = name;
    if (danger) b.className = "tm-danger";
    b.onclick = fn;
    return b;
  }
  function render() {
    status();
    const items = rows.filter(r => r.language === language.value);
    const query = fold(search.value.trim());
    const results = items.filter(r => fold(r.term).includes(query) || fold(r.preferred).includes(query))
      .sort((a,b) => a.term.localeCompare(b.term));
    q(".tm-meta strong").textContent = query ? results.length + " of " + items.length : items.length + (items.length === 1 ? " entry" : " entries");
    const unique = new Set(items.map(r => fold(r.term)));
    q(".tm-meta span").textContent = unique.size < items.length ? "Duplicates: keep one translation" : items.length > 100 ? "100 matches per request" : "Up to 100 per language";
    list.replaceChildren();
    if (!results.length) {
      const empty = document.createElement("p");
      empty.textContent = query ? "No matching terms." : "Add a term above to use your preferred wording in translations.";
      list.append(empty);
    }
    for (const row of results) {
      const line = document.createElement("div");
      line.className = "tm-line";
      if (editing?.id === row.id) line.classList.add("tm-active");
      for (const value of [row.term,row.preferred]) {
        const cell = document.createElement("span");
        cell.dir = "auto";
        cell.textContent = value;
        line.append(cell);
      }
      const buttons = document.createElement("div");
      if (deleting === row.id) {
        buttons.append(action("Cancel","Cancel deletion",()=>{ deleting = null; render(); }),
          action("Delete","Confirm deletion",()=>commit({original:row, remove:true}),true));
      } else {
        buttons.append(action("edit","Edit " + row.term,()=>{
          start(row); render(); source.focus(); source.select();
        }),action("remove","Delete " + row.term,()=>{ deleting = row.id; render(); }));
      }
      line.append(buttons);
      list.append(line);
    }
  }
  async function commit(change) {
    if (busy) return;
    busy = true;
    try {
      rows = await save(change);
      if (!change.remove || editing?.id === change.original?.id) start();
      deleting = null;
      search.value = "";
      render();
      if (!change.remove && matchMedia("(pointer:fine)").matches) source.focus();
    } catch (e) { error(e.message); }
    finally { busy = false; }
  }
  form.onsubmit = e => {
    e.preventDefault();
    commit({original:editing, language:language.value, term:source.value.trim(), preferred:preferred.value.trim()});
  };
  cancel.onclick = () => { start(); render(); };
  search.oninput = () => { deleting = null; render(); };
  language.onchange = () => { start(); search.value = ""; render(); list.scrollTop = 0; };
  q(".tm-close").onclick = () => dialog.close();
  button.innerHTML = icon("book") + "<span>Glossary</span>";
  button.onclick = () => {
    const available = [...new Set([...languages(), ...rows.map(r=>r.language).filter(Boolean)])];
    language.replaceChildren(...available.map(name => new Option(name,name)));
    if (available.includes(target())) language.value = target();
    start();
    search.value = "";
    const term = selection?.()?.trim();
    if (term && term.length <= 100 && !/[\r\n]/.test(term)) source.value = term;
    render();
    dialog.showModal();
    list.scrollTop = 0;
    dialog.scrollTop = 0;
    if (source.value) preferred.focus();
  };
  window.addEventListener("aerra-terms-status",status);
  return incoming => { rows = incoming; if (dialog.open) render(); };
}
